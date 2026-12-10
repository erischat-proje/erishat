"""Session-scoped DJ permissions under canonical room locking."""

from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import select

from .models import User
from .platform_models import UserBlock

from .room_radio_activation import activation_epoch

from .room_radio_models import (
    RoomRadioMode,
    RoomRadioDJ,
)

from .room_radio_access import (
    require_room,
    require_live_member,
)

from .room_cinema_revocation import revision_snapshot
from .room_cinema_dj import banned_since_grant


def utc(value):
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)

    return value.astimezone(timezone.utc)


def require_session(db, room, session_id=None):
    epoch = activation_epoch()

    if not epoch:
        raise HTTPException(
            404, "radio_disabled"
        )

    mode = db.get(
        RoomRadioMode,
        room.id,
        populate_existing=True,
    )

    if (
        mode is None
        or not mode.active
        or not mode.session_id
        or mode.activation_epoch != epoch
    ):
        raise HTTPException(
            409, "radio_inactive"
        )

    if (
        session_id is not None
        and session_id != mode.session_id
    ):
        raise HTTPException(
            409, "radio_stale_session"
        )

    return mode


def grant_matches(grant, mode, room, member):
    return bool(
        grant
        and member
        and grant.room_id == room.id
        and grant.granted_by == room.owner_id
        and grant.user_id != room.owner_id
        and grant.activation_epoch == mode.activation_epoch
        and grant.session_id == mode.session_id
        and member.room_id == room.id
        and member.user_id == grant.user_id
        and not member.ghost
        and grant.member_id == member.id
        and utc(grant.member_joined_at)
            == utc(member.joined_at)
    )


def require_unblocked(db, first, second):
    blocked = db.scalar(
        select(UserBlock.id).where(
            (
                (UserBlock.blocker_id == first)
                & (UserBlock.blocked_id == second)
            ) | (
                (UserBlock.blocker_id == second)
                & (UserBlock.blocked_id == first)
            )
        ).limit(1)
    )

    if blocked is not None:
        raise HTTPException(
            403, "radio_dj_unavailable"
        )


def current_dj(db, room):
    try:
        mode = require_session(db, room)

        grant = db.get(
            RoomRadioDJ,
            room.id,
            populate_existing=True,
        )

        if grant is None:
            return None

        target = db.get(
            User,
            grant.user_id,
            populate_existing=True,
        )

        member = require_live_member(
            db, room, target
        )

        if not grant_matches(
            grant, mode, room, member
        ):
            return None

        require_unblocked(
            db, room.owner_id, target.id
        )

        if banned_since_grant(db, grant):
            return None

        if grant.revocation_snapshot != revision_snapshot(
            db, room.id, grant.user_id
        ):
            return None

        return grant.user_id

    except HTTPException as exc:
        if exc.status_code in (403, 404, 409, 410):
            return None

        raise


def role_view(db, room, user):
    require_live_member(db, room, user)

    mode = require_session(db, room)
    dj_id = current_dj(db, room)

    owner = room.owner_id == user.id

    return {
        "room_id": room.id,
        "session_id": mode.session_id,
        "revision": mode.revision,
        "owner_id": room.owner_id,
        "dj_user_id": dj_id,
        "is_owner": owner,
        "is_dj": user.id == dj_id,
        "can_control": owner or user.id == dj_id,
        "can_assign_dj": owner,
    }


def require_controller(
    db, identifier, user, session_id
):
    room = require_room(
        db, identifier, user, lock=True
    )

    require_session(
        db, room, session_id
    )

    if (
        user.id == room.owner_id
        or current_dj(db, room) == user.id
    ):
        return room

    raise HTTPException(
        403, "radio_controller_required"
    )


def set_dj(
    db, identifier, actor, session_id,
    expected_revision, target_id
):
    room = require_room(
        db, identifier, actor, lock=True
    )

    if actor.id != room.owner_id:
        raise HTTPException(
            403, "radio_owner_required"
        )

    mode = require_session(
        db, room, session_id
    )

    if (
        type(expected_revision) is not int
        or mode.revision != expected_revision
    ):
        raise HTTPException(
            409, "radio_stale_revision"
        )

    grant = db.get(
        RoomRadioDJ,
        room.id,
        populate_existing=True,
    )

    if target_id is None:
        if grant is not None:
            db.delete(grant)
            mode.revision += 1
            db.flush()

        return role_view(db, room, actor)

    if (
        not isinstance(target_id, str)
        or not target_id.strip()
        or len(target_id) > 64
    ):
        raise HTTPException(
            422, "radio_invalid_dj_target"
        )

    if target_id == room.owner_id:
        raise HTTPException(
            409, "radio_owner_already_controller"
        )

    snapshot = revision_snapshot(
        db, room.id, target_id
    )

    target = db.get(
        User,
        target_id,
        populate_existing=True,
    )

    member = require_live_member(
        db, room, target
    )

    require_unblocked(
        db, room.owner_id, target_id
    )

    if grant is None:
        grant = RoomRadioDJ(room_id=room.id)
        db.add(grant)

    grant.user_id = target_id
    grant.granted_by = actor.id
    grant.activation_epoch = mode.activation_epoch
    grant.session_id = mode.session_id
    grant.member_id = member.id
    grant.member_joined_at = member.joined_at
    grant.revocation_snapshot = snapshot
    grant.granted_at = datetime.now(timezone.utc)

    mode.revision += 1

    db.flush()

    result = role_view(db, room, actor)

    if result["dj_user_id"] != target_id:
        raise HTTPException(
            409, "radio_dj_grant_invalidated"
        )

    return result
