"""Stage membership and room authorization."""

from datetime import datetime, timedelta, timezone
from fastapi import HTTPException
from sqlalchemy import select

from .room_models import RoomMember, RoomLivePresence
from .room_stage_mode import activation_epoch


def require_live_member(db, room, user):
    from .room_routes import require_sfu_member

    require_sfu_member(db, room, user)

    cutoff = datetime.now(timezone.utc) - timedelta(
        seconds=48
    )

    member = db.scalar(
        select(RoomMember)
        .join(
            RoomLivePresence,
            (RoomMember.room_id == RoomLivePresence.room_id)
            & (RoomMember.user_id == RoomLivePresence.user_id)
        )
        .where(
            RoomMember.room_id == room.id,
            RoomMember.user_id == user.id,
            RoomMember.ghost.is_(False),
            RoomLivePresence.last_seen_at >= cutoff
        )
        .execution_options(populate_existing=True)
    )

    if not room.is_active or member is None:
        raise HTTPException(
            403, "stage_live_member_required"
        )

    return member


def require_room(db, identifier, user, *, lock=False):
    from .room_routes import lookup_room_or_404
    from .seat_workflow import lock_room
    from . import couple_gifts

    if not activation_epoch():
        raise HTTPException(404, "stage_disabled")

    room = lookup_room_or_404(db, identifier)

    if lock:
        room = lock_room(db, room)

    if room is None:
        raise HTTPException(404, "room_not_found")

    if (
        room.id.startswith("couple_")
        or couple_gifts.room_house(db, room.id)
    ):
        raise HTTPException(409, "stage_room_unsupported")

    require_live_member(db, room, user)

    return room
