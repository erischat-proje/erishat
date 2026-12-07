"""Room PK V1.2 transaction service; not mounted in production yet.
Caller owns commit/rollback. All writers must lock the room before PK rows.
"""
from datetime import datetime, timezone
from uuid import uuid4
from sqlalchemy import select
from .models import User  # register users foreign key metadata
from .room_models import Room, RoomSeat, RoomMember
from .room_pk_models import RoomPKBattle
from .room_pk_policy import OPEN_STATES, battle_window, invite_deadline, utc, validate_pair

rooms = Room.__table__
seats = RoomSeat.__table__
members = RoomMember.__table__


class PKError(ValueError):
    pass


def _lock_room(db, room_id):
    row = db.execute(select(rooms.c.seat_count).where(rooms.c.id == room_id).with_for_update()).one_or_none()
    if row is None:
        raise PKError('room_not_found')
    return row[0]


def _member(db, room_id, user_id):
    return db.scalar(select(members.c.user_id).where(members.c.room_id == room_id, members.c.user_id == user_id, members.c.ghost.is_(False))) is not None


def _seated(db, room_id, seat_count):
    return set(db.scalars(select(seats.c.user_id).join(members, (members.c.room_id == seats.c.room_id) & (members.c.user_id == seats.c.user_id)).where(seats.c.room_id == room_id, seats.c.seat_number.between(1, seat_count), members.c.ghost.is_(False))))


def _now():
    return datetime.now(timezone.utc)


def _open(db, room_id, now):
    row = db.scalar(select(RoomPKBattle).where(RoomPKBattle.room_id == room_id, RoomPKBattle.status.in_(OPEN_STATES)).with_for_update().execution_options(populate_existing=True))
    if row and row.status == 'pending' and utc(row.invite_expires_at) <= now:
        row.status = 'expired'
        db.flush()
        return None
    # Running games are deliberately not finalized here: V1.3 must coordinate
    # gift credit and finalization atomically using the same lock order.
    return row


def candidates(db, room_id, actor_id):
    count = _lock_room(db, room_id)
    if not _member(db, room_id, actor_id):
        raise PKError('not_room_member')
    seated = _seated(db, room_id, count)
    if actor_id not in seated:
        return []
    return sorted(seated - {actor_id})


def invite(db, room_id, actor_id, rival_id, duration):
    count = _lock_room(db, room_id)
    now = _now()
    try:
        validate_pair(actor_id, rival_id, _seated(db, room_id, count), duration)
    except ValueError as exc:
        raise PKError(str(exc)) from exc
    if _open(db, room_id, now):
        raise PKError('room_pk_busy')
    row = RoomPKBattle(id=uuid4().hex, room_id=room_id, left_id=actor_id, right_id=rival_id,
                       duration_seconds=duration, status='pending', created_at=now,
                       invite_expires_at=invite_deadline(now), left_score=0, right_score=0)
    db.add(row)
    db.flush()
    return row


def decide(db, room_id, battle_id, actor_id, accept):
    if type(accept) is not bool:
        raise PKError('invalid_decision')
    count = _lock_room(db, room_id)
    row = db.scalar(select(RoomPKBattle).where(RoomPKBattle.id == battle_id, RoomPKBattle.room_id == room_id).with_for_update().execution_options(populate_existing=True))
    if row is None or row.right_id != actor_id:
        raise PKError('invite_not_found')
    if row.status != 'pending':
        raise PKError('invite_closed')
    now = _now()
    if utc(row.invite_expires_at) <= now:
        row.status = 'expired'
    elif not accept:
        row.status = 'declined'
    elif not {row.left_id, row.right_id}.issubset(_seated(db, room_id, count)):
        row.status = 'cancelled'
    else:
        row.starts_at, row.ends_at = battle_window(now, row.duration_seconds)
        row.status = 'running'
    db.flush()
    return row


def cancel_invite(db, room_id, battle_id, actor_id):
    _lock_room(db, room_id)
    row = db.scalar(select(RoomPKBattle).where(RoomPKBattle.id == battle_id, RoomPKBattle.room_id == room_id).with_for_update().execution_options(populate_existing=True))
    if row is None or row.left_id != actor_id:
        raise PKError('invite_not_found')
    if row.status != 'pending':
        raise PKError('invite_closed')
    row.status = 'expired' if utc(row.invite_expires_at) <= _now() else 'cancelled'
    db.flush()
    return row
