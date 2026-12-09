"""Permanent DJ revocation on a broken live presence."""

from datetime import timezone, timedelta

from sqlalchemy import delete, select

from .room_models import Room, RoomLivePresence
from .room_cinema_models import RoomCinemaDJ
from .seat_workflow import lock_room


PRESENCE_GRACE_SECONDS = 48


def utc_time(value):
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)

    return value.astimezone(timezone.utc)


def presence_expired(row, now):
    if row is None:
        return True

    cutoff = utc_time(now) - timedelta(
        seconds=PRESENCE_GRACE_SECONDS
    )

    return utc_time(row.last_seen_at) < cutoff


def revoke_dj(db, room_id, user_id):
    """Remove only the specified room/account grant."""

    result = db.execute(
        delete(RoomCinemaDJ).where(
            RoomCinemaDJ.room_id == room_id,
            RoomCinemaDJ.user_id == user_id,
        )
    )

    return bool(result.rowcount)


def prepare_presence_touch(db, room_id, user_id, now):
    """Revoke a stale DJ before presence becomes fresh."""

    row = db.get(
        RoomLivePresence,
        (room_id, user_id),
    )

    # Normal heartbeat: no extra room lock.
    if not presence_expired(row, now):
        return row

    room = db.get(Room, room_id)

    if room is None:
        return row

    room = lock_room(db, room)

    if room is None:
        return row

    # Re-read after taking the canonical room lock.
    row = db.scalar(
        select(RoomLivePresence)
        .where(
            RoomLivePresence.room_id == room_id,
            RoomLivePresence.user_id == user_id,
        )
        .execution_options(populate_existing=True)
    )

    if presence_expired(row, now):
        revoke_dj(db, room_id, user_id)

    return row


def presence_for_touch(db, room_id, user_id, now):
    """Preserve original RTC path when Cinema is off."""

    from .room_cinema_activation import enabled

    if not enabled():
        return db.get(
            RoomLivePresence,
            (room_id, user_id),
        )

    return prepare_presence_touch(
        db, room_id, user_id, now
    )
