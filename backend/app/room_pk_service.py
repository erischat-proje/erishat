"""Room PK V1.2 transaction service; not mounted in production yet.
Caller owns commit/rollback. All writers must lock the room before PK rows.
"""
from datetime import datetime, timezone
from uuid import uuid4
from sqlalchemy import select, func
from .models import User  # register users foreign key metadata
from .room_models import Room, RoomSeat, RoomMember, RoomGiftEvent
from .room_pk_models import RoomPKBattle, RoomPKCredit
from .room_pk_policy import (OPEN_STATES, MAX_SCORE, battle_window, invite_deadline,
                             utc, validate_pair, eligible_event, gift_points, outcome)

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
    if row and row.status == 'running' and utc(row.ends_at) <= now:
        row.result = outcome(row.left_score, row.right_score)
        row.status = 'finished'
        db.flush()
        return None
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


def lock_for_gift(db, room_id):
    """Acquire before user/balance locks in a future gift transaction."""
    _lock_room(db, room_id)


def credit_room_gift(db, room_id, event_id, *, transaction_at=None):
    """Credit a canonical room gift in its originating transaction.

    Internal only: never expose as an endpoint. Caller locks room BEFORE
    wallet locks, sets event.created_at to server UTC after acquiring room
    lock, flushes the successful gift, calls here, then commits once.
    Normal and prepaid gifts use the same RoomGiftEvent identity. No wallet
    mutations here. Couple gifts without a canonical per-recipient event
    require a separate adapter; they are not fabricated or double-counted.
    """
    if type(event_id) is not int or event_id <= 0:
        raise PKError('invalid_gift_event')
    _lock_room(db, room_id)
    now = _now() if transaction_at is None else utc(transaction_at)
    row = _open(db, room_id, now)
    if row is None or row.status != 'running':
        return None
    gifts = RoomGiftEvent.__table__
    event = db.execute(select(gifts.c.sender_id, gifts.c.recipient_id,
                              gifts.c.total_price, gifts.c.created_at).where(
        gifts.c.id == event_id, gifts.c.room_id == room_id)).one_or_none()
    if event is None or event.created_at is None:
        return None
    if utc(event.created_at) > now or not eligible_event(row.starts_at, row.ends_at, event.created_at):
        return None
    if event.recipient_id == row.left_id:
        side = 'left'
    elif event.recipient_id == row.right_id:
        side = 'right'
    else:
        return None
    key = f'room_gift:{event_id}'
    if db.get(RoomPKCredit, key) is not None:
        return None
    points = gift_points(event.total_price)
    field = side + '_score'
    total = getattr(row, field) + points
    if total > MAX_SCORE:
        raise PKError('score_overflow')
    db.add(RoomPKCredit(event_key=key, battle_id=row.id, sender_id=event.sender_id,
                        side=side, points=points, credited_at=now))
    setattr(row, field, total)
    db.flush()
    return row


def settle_room(db, room_id):
    """Idempotent deadline reconciliation; caller commits."""
    _lock_room(db, room_id)
    _open(db, room_id, _now())
    return db.scalar(select(RoomPKBattle).where(RoomPKBattle.room_id == room_id)
                     .order_by(RoomPKBattle.created_at.desc(), RoomPKBattle.id.desc()).limit(1))


def gift_window(db, room_id):
    """Server-only transaction timestamp and eligible battle; room lock retained."""
    _lock_room(db, room_id)
    now = _now()
    row = _open(db, room_id, now)
    if row is None or row.status != 'running' or not eligible_event(row.starts_at, row.ends_at, now):
        return now, None
    return now, row


def result_supporters(db, row):
    """Only settled, canonical credits; exact per-side arithmetic."""
    if row.status != 'finished':
        raise PKError('pk_not_finished')
    groups = db.execute(select(RoomPKCredit.side, RoomPKCredit.sender_id,
        func.sum(RoomPKCredit.points)).where(RoomPKCredit.battle_id == row.id)
        .group_by(RoomPKCredit.side, RoomPKCredit.sender_id)).all()
    sides = {'left': [], 'right': []}
    totals = {}
    for side, uid, points in groups:
        points = int(points)
        sides[side].append((uid, points))
        totals[uid] = totals.get(uid, 0) + points
    def rank(rows):
        return sorted(rows, key=lambda item: (-item[1], item[0]))
    overall = rank(totals.items())
    return {'left': rank(sides['left'])[:3], 'right': rank(sides['right'])[:3],
            'mvp': overall[0] if overall else None}


def rematch_rival(db, room_id, battle_id, actor_id):
    """Only the latest completed battle, same pair, no open battle."""
    count = _lock_room(db, room_id)
    latest = settle_room(db, room_id)
    if latest is None or latest.id != battle_id or latest.status != 'finished':
        raise PKError('pk_rematch_unavailable')
    pair = {latest.left_id, latest.right_id}
    if actor_id not in pair:
        raise PKError('pk_rematch_unavailable')
    if not pair.issubset(_seated(db, room_id, count)):
        raise PKError('both_must_be_seated')
    return latest.right_id if actor_id == latest.left_id else latest.left_id


def rematch(db, room_id, battle_id, actor_id, duration):
    rival_id = rematch_rival(db, room_id, battle_id, actor_id)
    return invite(db, room_id, actor_id, rival_id, duration)
