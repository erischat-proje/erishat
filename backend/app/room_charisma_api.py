"""Authenticated room charisma management.

No public score mutation or historical ranking API.
"""

from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
)

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import User
from .room_models import (
    RoomModerator,
    RoomSeat,
    RoomMember,
)
from .platform_models import UserBlock
from .room_charisma_models import (
    RoomCharismaModeratorPermission,
)
from .room_charisma_flags import enabled
from .room_charisma_events import notify
from .room_charisma_policy import CharismaError
from . import room_charisma_service as ch


class StartRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    duration_minutes: StrictInt


class StopRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    round_id: str = Field(
        min_length=32, max_length=64
    )


class PermissionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: StrictBool


def room_for(db, identifier, user):
    from .room_routes import (
        lookup_room_or_404,
        couple_gifts,
    )

    from .room_rain_live import (
        member as live_member,
    )

    if not enabled(db):
        raise HTTPException(
            404, "room_charisma_disabled"
        )

    if not user.is_active:
        raise HTTPException(
            403, "charisma_forbidden"
        )

    room = lookup_room_or_404(
        db, identifier
    )

    locked = ch._lock_room(db, room.id)

    if not locked.is_active:
        raise HTTPException(
            409, "room_charisma_inactive"
        )

    from .room_ban_rules import require_room_access

    require_room_access(db, room.id, user.id)
    live_member(db, room.id, user)

    if couple_gifts.room_house(db, room.id):
        raise HTTPException(
            409, "charisma_couple_room_unsupported"
        )

    return room


def visible_scores(db, room_id, user_id, scores):
    """Only visible, occupied seats receive public badges."""

    blocked = select(
        UserBlock.blocked_id
    ).where(
        UserBlock.blocker_id == user_id
    )

    blockers = select(
        UserBlock.blocker_id
    ).where(
        UserBlock.blocked_id == user_id
    )

    seated = set(db.scalars(
        select(RoomSeat.user_id)
        .join(
            RoomMember,
            (RoomMember.room_id == RoomSeat.room_id)
            & (RoomMember.user_id == RoomSeat.user_id)
        )
        .join(User, User.id == RoomSeat.user_id)
        .where(
            RoomSeat.room_id == room_id,
            RoomSeat.user_id.is_not(None),
            RoomMember.ghost.is_(False),
            User.is_active.is_(True),
            RoomSeat.user_id.not_in(blocked),
            RoomSeat.user_id.not_in(blockers),
        )
    ))

    return {
        uid: value
        for uid, value in scores.items()
        if uid in seated
    }


def view(db, room, user):
    data = ch.snapshot(db, room.id)

    data["scores"] = visible_scores(
        db, room.id, user.id,
        data["scores"],
    )

    return {
        **data,
        "enabled": True,
        "room_id": room.id,
        "server_time": ch._now().isoformat(),
        "can_manage": ch.can_manage(
            db, room.id, user.id
        ),
        "can_manage_permissions": (
            room.owner_id == user.id
        ),
    }


def execute(db, action):
    try:
        result = action()
        db.commit()
        return result

    except CharismaError as exc:
        db.rollback()

        status = (
            403 if str(exc) in (
                "charisma_forbidden",
                "owner_required",
            ) else 409
        )

        raise HTTPException(
            status, str(exc)
        ) from exc


def register_auth(current_user):
    router = APIRouter(
        prefix="/v1/rooms",
        tags=["room-charisma"],
    )

    @router.get("/{room_id}/charisma")
    def state(
        room_id: str,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        if not enabled(db):
            return {
                "enabled": False,
                "active": False,
                "scores": {},
                "can_manage": False,
            }

        room = room_for(db, room_id, user)

        return execute(
            db, lambda: view(db, room, user)
        )

    @router.post("/{room_id}/charisma/start")
    def start(
        room_id: str,
        payload: StartRequest,
        background: BackgroundTasks,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        room = room_for(db, room_id, user)

        def action():
            ch.start(
                db, room.id, user.id,
                payload.duration_minutes,
            )

            return view(db, room, user)

        result = execute(db, action)
        background.add_task(notify, room.id)
        return result

    @router.post("/{room_id}/charisma/stop")
    def stop(
        room_id: str,
        payload: StopRequest,
        background: BackgroundTasks,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        room = room_for(db, room_id, user)

        def action():
            ch.stop(
                db, room.id,
                user.id, payload.round_id,
            )

            return view(db, room, user)

        result = execute(db, action)
        background.add_task(notify, room.id)
        return result

    @router.get("/{room_id}/charisma/permissions")
    def permissions(
        room_id: str,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        room = room_for(db, room_id, user)

        if room.owner_id != user.id:
            raise HTTPException(
                403, "owner_required"
            )

        rows = db.execute(
            select(
                RoomModerator.user_id,
                RoomCharismaModeratorPermission.moderator_id,
            )
            .outerjoin(
                RoomCharismaModeratorPermission,
                RoomCharismaModeratorPermission.moderator_id
                == RoomModerator.id,
            )
            .where(
                RoomModerator.room_id == room.id
            )
        ).all()

        result = {
            "permissions": {
                uid: permission_id is not None
                for uid, permission_id in rows
            }
        }

        db.commit()

        return result

    @router.put(
        "/{room_id}/charisma/permissions/{target_id}"
    )
    def set_permission(
        room_id: str,
        target_id: str,
        payload: PermissionRequest,
        background: BackgroundTasks,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        room = room_for(db, room_id, user)

        def action():
            ch.set_moderator_permission(
                db, room.id, user.id,
                target_id, payload.enabled,
            )

            return {
                "user_id": target_id,
                "enabled": payload.enabled,
            }

        result = execute(db, action)
        background.add_task(notify, room.id)
        return result

    return router
