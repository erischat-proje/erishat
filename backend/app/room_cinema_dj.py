"""Membership-scoped Cinema controller authorization."""

from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import select

from .models import User
from .room_models import RoomMember, RoomModerator
from .room_cinema_models import RoomCinemaDJ
from .room_cinema_api import require_room
from .room_cinema_revocation import revision_snapshot

from .room_cinema_activation import (
    activation_epoch,
    enabled,
)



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


def banned_since_grant(db, grant):
    """Retained bans issued after a DJ grant invalidate it."""

    from .admin_models import UserBan, RoomAdminBan
    from .room_ban_models import RoomUserBan
    from .room_models import RoomBan
    from .ban_workflow_models import UserBrowserDevice

    uid = grant.user_id
    rid = grant.room_id
    granted_at = grant.granted_at

    device_hashes = select(
        UserBrowserDevice.device_hash
    ).where(
        UserBrowserDevice.user_id == uid
    )

    device_owners = select(
        UserBrowserDevice.user_id
    ).where(
        UserBrowserDevice.device_hash.in_(
            device_hashes
        )
    )

    checks = (
        select(UserBan.id).where(
            (
                (UserBan.user_id == uid)
                | (
                    UserBan.user_id.in_(device_owners)
                    & (UserBan.ban_type == "device")
                )
            ),
            UserBan.created_at >= granted_at,
        ),
        select(RoomUserBan.id).where(
            RoomUserBan.room_id == rid,
            RoomUserBan.user_id == uid,
            RoomUserBan.created_at >= granted_at,
        ),
        select(RoomAdminBan.id).where(
            RoomAdminBan.room_id == rid,
            RoomAdminBan.created_at >= granted_at,
        ),
        select(RoomBan.id).where(
            RoomBan.room_id == rid,
            RoomBan.user_id == uid,
            RoomBan.created_at >= granted_at,
        ),
    )

    return any(
        db.scalar(query.limit(1)) is not None
        for query in checks
    )


def current_dj(db, room):
    epoch = activation_epoch()

    if not enabled() or epoch is None:
        return None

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
        or grant.activation_epoch != epoch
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

    # Expired or lifted bans must not restore
    # a previously granted controller permission.
    if banned_since_grant(db, grant):
        return None

    if grant.revocation_snapshot != revision_snapshot(
        db, room.id, grant.user_id
    ):
        return None

    return grant.user_id


def shared_mode_enabled():
    from .room_cinema_mode import mode_enabled
    return mode_enabled()


def moderator_membership(db, room_id, user_id):
    return db.scalar(
        select(RoomModerator).where(
            RoomModerator.room_id == room_id,
            RoomModerator.user_id == user_id,
        ).execution_options(
            populate_existing=True
        )
    )


def role_view(db, room, user):
    dj_id = current_dj(db, room)
    owner = user.id == room.owner_id

    if shared_mode_enabled():
        moderator = moderator_membership(
            db, room.id, user.id
        ) is not None

        if dj_id is not None and moderator_membership(
            db, room.id, dj_id
        ) is None:
            dj_id = None

        return {
            "owner_id": room.owner_id,
            "dj_user_id": dj_id,
            "is_owner": owner,
            "is_moderator": moderator,
            "is_dj": user.id == dj_id,
            "can_control": owner or moderator,
            "can_assign_dj": owner,
        }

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

    if shared_mode_enabled():
        if moderator_membership(
            db, room.id, user.id
        ) is not None:
            return room

    elif current_dj(db, room) == user.id:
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

    epoch = activation_epoch()

    if epoch is None:
        raise HTTPException(
            503,
            "cinema_activation_not_configured",
        )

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

    # Capture revisions before validating the target.
    # A later committed revocation invalidates the grant.
    revisions = revision_snapshot(
        db, room.id, target_id
    )

    require_room(db, room.id, target)

    if shared_mode_enabled() and moderator_membership(
        db, room.id, target.id
    ) is None:
        raise HTTPException(
            403, "cinema_moderator_required"
        )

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

    grant.activation_epoch = epoch
    grant.revocation_snapshot = revisions
    grant.user_id = target_id
    grant.member_id = member.id
    grant.member_joined_at = member.joined_at
    grant.granted_by = actor.id
    grant.granted_at = datetime.now(timezone.utc)

    db.flush()

    return role_view(db, room, actor)
