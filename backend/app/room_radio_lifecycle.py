"""Radio lifecycle using the canonical room lock."""

from datetime import timedelta

from sqlalchemy import delete, select, func

from .room_models import (
    Room, RoomMember, RoomLivePresence
)

from .room_radio_models import RoomRadioDJ
from .room_radio_activation import activation_epoch
from .room_radio_mode import (
    close_empty_room_mode,
    radio_mode_requested,
)

from .room_cinema_lifecycle import (
    presence_expired,
    utc_time,
)

from .seat_workflow import lock_room


def revoke_dj(db, room_id, user_id):
    result = db.execute(
        delete(RoomRadioDJ).where(
            RoomRadioDJ.room_id == room_id,
            RoomRadioDJ.user_id == user_id,
        )
    )

    return bool(result.rowcount)


def prepare_presence_touch(
    db, room_id, user_id, now, row
):
    if not activation_epoch():
        return row

    if not presence_expired(row, now):
        return row

    room = db.get(Room, room_id)

    if room is None:
        return row

    room = lock_room(db, room)

    if room is None:
        return row

    row = db.get(
        RoomLivePresence,
        (room_id, user_id),
        populate_existing=True,
    )

    if not presence_expired(row, now):
        return row

    if not radio_mode_requested(db, room_id):
        return row

    # A fresh heartbeat must never restore
    # an expired DJ authorization.
    revoke_dj(db, room_id, user_id)

    close_if_no_live_members(db, room_id, now)

    return row


def on_departure(
    db, room_id, user_id, remaining
):
    # Caller holds the canonical room lock.
    if not activation_epoch():
        return False

    revoke_dj(db, room_id, user_id)

    return close_empty_room_mode(
        db, room_id, remaining
    )


def after_member_removal(db, room_id, user_id):
    """Called under the canonical room lock."""
    if not activation_epoch():
        return False

    # ORM deletions must be visible before counting.
    db.flush()

    remaining = db.scalar(
        select(func.count(RoomMember.id))
        .where(
            RoomMember.room_id == room_id,
            RoomMember.ghost.is_(False),
        )
    ) or 0

    return on_departure(
        db, room_id, user_id, int(remaining)
    )


def close_if_no_live_members(db, room_id, now):
    """Caller holds the canonical room lock."""

    cutoff = utc_time(now) - timedelta(
        seconds=48
    )

    remaining = db.scalar(
        select(RoomMember.id)
        .join(
            RoomLivePresence,
            (
                RoomMember.room_id
                == RoomLivePresence.room_id
            )
            & (
                RoomMember.user_id
                == RoomLivePresence.user_id
            )
        )
        .where(
            RoomMember.room_id == room_id,
            RoomMember.ghost.is_(False),
            RoomLivePresence.last_seen_at >= cutoff,
        )
        .limit(1)
    )

    # Do not resurrect a session after all
    # live members have expired.
    if remaining is None:
        close_empty_room_mode(
            db, room_id, 0
        )


    return remaining is None


def before_member_join(db, room_id, user_id, now):
    """Never resurrect an abandoned radio session."""

    if not activation_epoch():
        return False

    if not radio_mode_requested(db, room_id):
        return False

    member = db.scalar(
        select(RoomMember.id).where(
            RoomMember.room_id == room_id,
            RoomMember.user_id == user_id,
            RoomMember.ghost.is_(False),
        )
    )

    if member is None:
        revoke_dj(db, room_id, user_id)

    return close_if_no_live_members(
        db, room_id, now
    )
