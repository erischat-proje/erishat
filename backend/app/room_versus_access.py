"""Room discovery and access restrictions."""

from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import select, or_, func

from .models import User
from .admin_models import RoomAdminBan
from .platform_models import UserBlock
from .room_models import (
    Room, RoomBan, RoomPassword,
    RoomMember, RoomLivePresence,
)
from .room_ban_rules import require_room_access
from .room_versus_models import RoomVersusReservation
from . import room_versus_service as v


def check_room(db, room, uid):
    from . import couple_gifts

    if not room or not room.is_active:
        raise HTTPException(409,"versus_room_unavailable")

    if couple_gifts.room_house(db,room.id):
        raise HTTPException(409,"versus_room_unavailable")

    require_room_access(db,room.id,uid)

    if db.scalar(select(RoomBan.id).where(
        RoomBan.room_id == room.id,
        RoomBan.user_id == uid,
    ).limit(1)):
        raise HTTPException(403,"versus_room_unavailable")

    if db.scalar(select(RoomAdminBan.id).where(
        RoomAdminBan.room_id == room.id,
        RoomAdminBan.active.is_(True),
        or_(
            RoomAdminBan.expires_at.is_(None),
            RoomAdminBan.expires_at > v.now(),
        ),
    ).limit(1)):
        raise HTTPException(403,"versus_room_unavailable")

    if db.scalar(select(UserBlock.id).where(
        ((UserBlock.blocker_id == room.owner_id)
         & (UserBlock.blocked_id == uid))
        |
        ((UserBlock.blocker_id == uid)
         & (UserBlock.blocked_id == room.owner_id))
    ).limit(1)):
        raise HTTPException(403,"versus_room_unavailable")


def actor_access(db, room, user):
    from .room_rain_live import member as live_member

    if user is None or not user.is_active:
        raise HTTPException(403,"versus_forbidden")

    check_room(db,room,user.id)
    live_member(db,room.id,user)


def public_room(db, room, uid):
    check_room(db,room,uid)

    if room.locked or db.get(RoomPassword,room.id):
        raise HTTPException(409,"versus_private_room")

    if room.seat_count not in (12,16):
        raise HTTPException(409,"versus_room_unavailable")


def actors_blocked(db,left,right):
    return db.scalar(
        select(UserBlock.id).where(
            ((UserBlock.blocker_id == left)
             & (UserBlock.blocked_id == right))
            |
            ((UserBlock.blocker_id == right)
             & (UserBlock.blocked_id == left))
        ).limit(1)
    ) is not None


def available_manager(db, room, exclude=None):
    ids = db.scalars(
        select(RoomLivePresence.user_id)
        .join(
            RoomMember,
            (RoomMember.room_id == RoomLivePresence.room_id)
            & (RoomMember.user_id == RoomLivePresence.user_id),
        )
        .where(
            RoomLivePresence.room_id == room.id,
            RoomMember.ghost.is_(False),
            RoomLivePresence.last_seen_at >=
            v.now()-timedelta(seconds=48),
        )
    ).all()

    for uid in ids:
        if uid == exclude:
            continue

        if exclude and actors_blocked(db,uid,exclude):
            continue

        if not v.can_manage(db,room,uid):
            continue

        try:
            actor_access(db,room,db.get(User,uid))

        except HTTPException:
            continue

        return True

    return False


def candidates(db, room, actor_id, query="", offset=0):
    from .relationship_models import CoupleRoom

    from .room_unicode import room_search_key

    query = query.strip()
    cutoff = v.now() - timedelta(seconds=48)

    live_count = (
        select(func.count(RoomLivePresence.user_id))
        .join(
            RoomMember,
            (RoomMember.room_id == RoomLivePresence.room_id)
            & (RoomMember.user_id == RoomLivePresence.user_id),
        )
        .join(User, User.id == RoomLivePresence.user_id)
        .where(
            RoomLivePresence.room_id == Room.id,
            RoomLivePresence.last_seen_at >= cutoff,
            RoomMember.ghost.is_(False),
            User.is_active.is_(True),
        )
        .correlate(Room)
        .scalar_subquery()
    )

    stmt = select(Room).where(
        Room.id != room.id,
        Room.is_active.is_(True),
        Room.locked.is_(False),
        Room.owner_id != actor_id,
        Room.seat_count.in_((12,16)),
        Room.id.not_in(
            select(RoomVersusReservation.room_id)
        ),
        Room.id.not_in(
            select(RoomPassword.room_id)
        ),
        Room.id.not_in(
            select(CoupleRoom.room_id)
        ),
        ~Room.id.startswith("couple_", autoescape=True),
    )

    if query:
        conditions = [
            Room.name.icontains(query, autoescape=True),
            Room.public_id == query,
        ]

        folded = room_search_key(query)

        if folded:
            conditions.append(
                Room.name_search_key.contains(
                    folded, autoescape=True
                )
            )

        stmt = stmt.where(or_(*conditions))

    rows = list(db.execute(
        stmt.add_columns(live_count.label("live_count"))
        .order_by(
            live_count.desc(),
            Room.created_at.desc(),
            Room.id,
        )
        .offset(offset)
        .limit(80)
    ))

    result = []
    scanned = 0

    for rival, count in rows:
        scanned += 1

        try:
            public_room(db,rival,actor_id)

        except HTTPException:
            continue

        ready = bool(count) and available_manager(
            db, rival, exclude=actor_id
        )

        owner = db.get(User, rival.owner_id)

        result.append({
            "ready": bool(ready),
            "member_count": int(count or 0),
            "owner_avatar": (
                getattr(owner, "avatar_asset", None)
                or getattr(owner, "avatar", None)
            ),
            "room_id":rival.id,
            "public_id":rival.public_id,
            "name":rival.name,
            "seat_count":rival.seat_count,
        })

        if len(result) >= 20:
            break

    more = scanned < len(rows) or len(rows) == 80

    return {
        "rooms":result,
        "next_offset":offset+scanned if more else None,
    }
