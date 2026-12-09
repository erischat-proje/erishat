"""Membership-scoped Cinema controller authorization."""

from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import select

from .models import User
from .room_models import RoomMember
from .room_cinema_models import RoomCinemaDJ
from .room_cinema_api import require_room


def utc_time(value):
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)

    return value.astimezone(timezone.utc)


def current_member(db, room_id, user_id):
    return db.scalar(
        select(RoomMember).where(
            RoomMember.room_id == room_id,
            RoomMember.user_id == user_id,
            RoomMember.ghost.is_(False),
        ).execution_options(
            populate_existing=True
        )
    )


def current_dj(db, room):
    grant = db.get(
        RoomCinemaDJ,
        room.id,
        populate_existing=True,
    )

    if grant is None:
        return None

    if (
        grant.granted_by != room.owner_id
        or grant.user_id == room.owner_id
    ):
        return None

    member = db.scalar(
        select(RoomMember).where(
            RoomMember.id == grant.member_id,
            RoomMember.room_id == room.id,
            RoomMember.user_id == grant.user_id,
            RoomMember.ghost.is_(False),
        ).execution_options(
            populate_existing=True
        )
    )

    if member is None:
        return None

    # Compare normalized timestamps instead of
    # database-specific timestamp representations.
    if utc_time(member.joined_at) != utc_time(
        grant.member_joined_at
    ):
        return None

    target = db.get(
        User,
        grant.user_id,
        populate_existing=True,
    )

    if target is None or not target.is_active:
        return None

    try:
        require_room(db, room.id, target)

    except HTTPException as exc:
        if exc.status_code in (403, 404, 409, 410):
            return None
        raise

    return grant.user_id


def role_view(db, room, user):
    dj_id = current_dj(db, room)
    owner = user.id == room.owner_id

    return {
        "owner_id": room.owner_id,
        "dj_user_id": dj_id,
        "is_owner": owner,
        "is_dj": user.id == dj_id,
        "can_control": owner or user.id == dj_id,
        "can_assign_dj": owner,
    }


def require_controller(db, identifier, user):
    room = require_room(
        db, identifier, user, lock=True
    )

    if user.id == room.owner_id:
        return room

    if current_dj(db, room) == user.id:
        return room

    raise HTTPException(
        403,
        "cinema_controller_required",
    )


def set_dj(db, identifier, actor, target_id):
    room = require_room(
        db, identifier, actor, lock=True
    )

    if actor.id != room.owner_id:
        raise HTTPException(
            403, "cinema_owner_required"
        )

    grant = db.get(
        RoomCinemaDJ,
        room.id,
        populate_existing=True,
    )

    if target_id is None:
        if grant is not None:
            db.delete(grant)
            db.flush()

        return role_view(db, room, actor)

    if (
        not isinstance(target_id, str)
        or not target_id
        or len(target_id) > 64
    ):
        raise HTTPException(
            422, "cinema_invalid_dj_target"
        )

    if target_id == actor.id:
        raise HTTPException(
            409,
            "cinema_owner_already_controller",
        )

    target = db.get(
        User,
        target_id,
        populate_existing=True,
    )

    if target is None:
        raise HTTPException(
            403,
            "cinema_dj_target_unavailable",
        )

    require_room(db, room.id, target)

    member = current_member(
        db, room.id, target_id
    )

    if member is None:
        raise HTTPException(
            403,
            "cinema_dj_target_unavailable",
        )

    if grant is None:
        grant = RoomCinemaDJ(room_id=room.id)
        db.add(grant)

    grant.user_id = target_id
    grant.member_id = member.id
    grant.member_joined_at = member.joined_at
    grant.granted_by = actor.id
    grant.granted_at = datetime.now(timezone.utc)

    db.flush()

    return role_view(db, room, actor)
