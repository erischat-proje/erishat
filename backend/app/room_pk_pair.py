"""Free-side PK invitations. Existing battles and legacy invites stay compatible.
All writes use the same room lock as canonical gift credits and recovery.
"""
from uuid import uuid4
from sqlalchemy import select
from .room_pk_models import RoomPKBattle, RoomPKInvitation
from .room_pk_policy import validate_pair, invite_deadline, battle_window, utc
from . import room_pk_service as pk


def invitation(db, battle_id):
    return db.get(RoomPKInvitation, battle_id, populate_existing=True)


def view(db, row):
    meta = invitation(db, row.id)
    if meta is None:
        # Legacy invitation: left was the sender, right was the only invitee.
        return dict(organizer_id=row.left_id, left_accepted=True,
                    right_accepted=row.status in ('running', 'finished'), pair_invite=False)
    return dict(organizer_id=meta.organizer_id, left_accepted=meta.left_accepted,
                right_accepted=meta.right_accepted, pair_invite=True)


def candidates(db, room_id, organizer):
    count = pk._lock_room(db, room_id)
    if not pk._member(db, room_id, organizer):
        raise pk.PKError('not_room_member')
    return sorted(pk._seated(db, room_id, count))


def invite(db, room_id, organizer, left, right, duration):
    count = pk._lock_room(db, room_id)
    if not pk._member(db, room_id, organizer):
        raise pk.PKError('not_room_member')
    now = pk._now()
    try:
        validate_pair(left, right, pk._seated(db, room_id, count), duration)
    except ValueError as exc:
        raise pk.PKError(str(exc)) from exc
    if pk._open(db, room_id, now):
        raise pk.PKError('room_pk_busy')
    row = RoomPKBattle(id=uuid4().hex, room_id=room_id, left_id=left, right_id=right,
                       duration_seconds=duration, status='pending', created_at=now,
                       invite_expires_at=invite_deadline(now), left_score=0, right_score=0)
    db.add(row)
    db.flush()
    db.add(RoomPKInvitation(battle_id=row.id, organizer_id=organizer,
                            left_accepted=organizer == left, right_accepted=organizer == right))
    db.flush()
    return row


def locked_battle(db, room_id, battle_id):
    return db.scalar(select(RoomPKBattle).where(RoomPKBattle.id == battle_id,
                     RoomPKBattle.room_id == room_id).with_for_update().execution_options(populate_existing=True))


def decide(db, room_id, battle_id, actor, accept, validate=None):
    if type(accept) is not bool:
        raise pk.PKError('invalid_decision')
    count = pk._lock_room(db, room_id)
    row = locked_battle(db, room_id, battle_id)
    if row is None or actor not in (row.left_id, row.right_id):
        raise pk.PKError('invite_not_found')
    meta = invitation(db, row.id)
    if meta is None:
        raise pk.PKError('invite_not_found')
    if row.status != 'pending':
        raise pk.PKError('invite_closed')
    now = pk._now()
    if utc(row.invite_expires_at) <= now:
        row.status = 'expired'
    elif not accept:
        row.status = 'declined'
    elif not {row.left_id, row.right_id}.issubset(pk._seated(db, room_id, count)):
        row.status = 'cancelled'
    else:
        # Recheck presence, bans and blocks before granting either approval.
        if validate is not None:
            validate(row.left_id, row.right_id)
        now = pk._now()
        if utc(row.invite_expires_at) <= now:
            row.status = 'expired'
        else:
            if actor == row.left_id:
                meta.left_accepted = True
            else:
                meta.right_accepted = True
            if meta.left_accepted and meta.right_accepted:
                row.starts_at, row.ends_at = battle_window(now, row.duration_seconds)
                row.status = 'running'
    db.flush()
    return row


def cancel(db, room_id, battle_id, actor):
    pk._lock_room(db, room_id)
    row = locked_battle(db, room_id, battle_id)
    meta = invitation(db, battle_id) if row is not None else None
    if meta is None or meta.organizer_id != actor:
        raise pk.PKError('invite_not_found')
    if row.status != 'pending':
        raise pk.PKError('invite_closed')
    row.status = 'expired' if utc(row.invite_expires_at) <= pk._now() else 'cancelled'
    db.flush()
    return row


def rematch_pair(db, room_id, battle_id, actor):
    count = pk._lock_room(db, room_id)
    row = pk.settle_room(db, room_id)
    if row is None or row.id != battle_id or row.status != 'finished':
        raise pk.PKError('pk_rematch_unavailable')
    info = view(db, row)
    if actor not in (row.left_id, row.right_id, info['organizer_id']) or not pk._member(db, room_id, actor):
        raise pk.PKError('pk_rematch_unavailable')
    if not {row.left_id, row.right_id}.issubset(pk._seated(db, room_id, count)):
        raise pk.PKError('both_must_be_seated')
    return row.left_id, row.right_id


def rematch(db, room_id, battle_id, actor, duration):
    left, right = rematch_pair(db, room_id, battle_id, actor)
    return invite(db, room_id, actor, left, right, duration)
