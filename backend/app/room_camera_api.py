"""Authenticated camera room settings API."""

from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Response
)

from pydantic import BaseModel, ConfigDict, Field, StrictBool
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import User
from .room_models import (
    RoomMember,
    RoomLivePresence
)

from .room_camera_flags import enabled
from . import room_camera_settings as settings
from . import room_camera_sessions as sessions
from .platform_models import UserBlock


class ModeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["voice", "camera"]



class InviteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    user_id: str = Field(min_length=1, max_length=64)


class CameraPublishRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: StrictBool


class DecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    accept: StrictBool


def require_pair(db, room, first_id, second_id):
    if first_id == second_id:
        raise HTTPException(409, "invalid_camera_target")

    for uid in (first_id, second_id):
        target = db.get(
            User, uid,
            populate_existing=True
        )

        if target is None:
            raise HTTPException(
                403, "camera_target_unavailable"
            )

        require_live_member(db, room, target)

    blocked = db.scalar(
        select(UserBlock.id)
        .where(
            (
                (UserBlock.blocker_id == first_id)
                & (UserBlock.blocked_id == second_id)
            )
            |
            (
                (UserBlock.blocker_id == second_id)
                & (UserBlock.blocked_id == first_id)
            )
        )
        .limit(1)
    )

    if blocked is not None:
        raise HTTPException(
            403, "camera_target_unavailable"
        )


def execute_session(db, action):
    try:
        result = action()
        db.commit()
        return result

    except PermissionError as exc:
        db.rollback()
        raise HTTPException(403, str(exc)) from exc

    except sessions.CameraSessionError as exc:
        db.rollback()
        raise HTTPException(409, str(exc)) from exc

    except Exception:
        db.rollback()
        raise


def require_live_member(db, room, user):
    from .room_routes import require_sfu_member

    require_sfu_member(db, room, user)

    cutoff = (
        datetime.now(timezone.utc)
        - timedelta(seconds=48)
    )

    present = db.scalar(
        select(RoomLivePresence.user_id)
        .join(
            RoomMember,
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
            RoomLivePresence.room_id == room.id,
            RoomLivePresence.user_id == user.id,
            RoomLivePresence.last_seen_at >= cutoff,
            RoomMember.ghost.is_(False)
        )
        .limit(1)
    )

    if not room.is_active or present is None:
        raise HTTPException(
            403, "camera_live_member_required"
        )


def require_room(db, identifier, user, *, lock=False):
    from .room_routes import lookup_room_or_404
    from .seat_workflow import lock_room
    from . import couple_gifts

    if not enabled(db):
        raise HTTPException(
            404, "room_camera_disabled"
        )

    room = lookup_room_or_404(
        db, identifier
    )

    if lock:
        room = lock_room(db, room)

    if room is None:
        raise HTTPException(
            404, "room_not_found"
        )

    if (
        room.id.startswith("couple_")
        or couple_gifts.room_house(db, room.id)
    ):
        raise HTTPException(
            409, "camera_room_unsupported"
        )

    require_live_member(db, room, user)

    return room


def register_auth(current_user):
    router = APIRouter(
        prefix="/v1/rooms/{room_id}/camera",
        tags=["room-camera"]
    )

    @router.get("")
    def state(
        room_id: str,
        response: Response,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        response.headers["Cache-Control"] = (
            "no-store, private"
        )

        if not enabled(db):
            return {
                "enabled": False,
                "mode": "voice",
                "can_manage": False,
                "max_cameras": 6,
                "max_guests": 5
            }

        room = require_room(
            db, room_id, user
        )

        result = settings.mode_view(
            db, room, user.id
        )

        if result["mode"] == "camera":
            result.update(
                sessions.session_view(db, room, user.id)
            )

            from .room_camera_microphone import (
                camera_mic_mode,
                camera_mic_entitled
            )
            from .room_camera_models import (
                RoomCameraMicMute
            )

            mic_mode = camera_mic_mode(db, room)

            result["camera_mic_enabled"] = mic_mode
            result["camera_mic_allowed"] = (
                mic_mode and camera_mic_entitled(
                    db, room, user.id
                )
            )

            if mic_mode:
                muted_users = set(db.scalars(
                    select(RoomCameraMicMute.user_id)
                    .where(
                        RoomCameraMicMute.room_id
                        == room.id
                    )
                ))

                for slot in result["slots"]:
                    slot["microphone_muted"] = (
                        slot["user_id"] in muted_users
                    )

        return result

    @router.patch("/mode")
    def change_mode(
        room_id: str,
        payload: ModeRequest,
        response: Response,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        response.headers["Cache-Control"] = (
            "no-store, private"
        )

        try:
            room = require_room(
                db, room_id, user, lock=True
            )

            from .room_camera_microphone import (
                feature_requested,
                camera_mic_mode
            )
            from .room_camera_moderation import (
                require_owner,
                prepare_broadcast
            )
            from .room_camera_lifecycle import (
                cleanup_departure
            )
            from .room_routes import (
                require_sfu_reconciliation
            )

            require_owner(room, user.id)

            settings.require_cinema_compatible(
                db, room, payload.mode
            )

            if feature_requested():
                current = settings.mode_view(
                    db, room, user.id
                )["mode"]

                if current != payload.mode:
                    require_sfu_reconciliation(
                        db, room.id
                    )

                    if payload.mode == "camera":
                        prepare_broadcast(db, room)

                    elif camera_mic_mode(db, room):
                        cleanup_departure(
                            db,
                            room,
                            room.owner_id
                        )

            result = settings.set_mode(
                db,
                room,
                user.id,
                payload.mode
            )

            db.commit()

            return result

        except PermissionError as exc:
            db.rollback()

            raise HTTPException(
                403, str(exc)
            ) from exc

        except settings.CameraSettingsError as exc:
            db.rollback()

            raise HTTPException(
                409, str(exc)
            ) from exc

        except Exception as exc:
            db.rollback()

            from .room_sfu_control import SFUControlError

            if isinstance(
                exc, (SFUControlError, ValueError,
                      KeyError, TypeError)
            ):
                raise HTTPException(
                    503, "camera_transition_unavailable"
                ) from None

            raise


    @router.patch("/request-policy")
    def change_request_policy(
        room_id: str,
        payload: CameraPublishRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        room = require_room(
            db, room_id, user, lock=True
        )

        return execute_session(
            db,
            lambda: sessions.set_requests_enabled(
                db, room, user.id, payload.enabled
            )
        )

    @router.post("/host")
    def start_host(
        room_id: str,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        room = require_room(
            db, room_id, user, lock=True
        )

        return execute_session(
            db,
            lambda: sessions.reserve_host(
                db, room, user.id
            )
        )

    @router.post("/invite")
    def invite(
        room_id: str,
        payload: InviteRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        room = require_room(
            db, room_id, user, lock=True
        )

        if room.owner_id != user.id:
            raise HTTPException(
                403, "camera_owner_required"
            )

        require_pair(
            db, room, user.id, payload.user_id
        )

        return execute_session(
            db,
            lambda: sessions.create_request(
                db, room, user.id,
                payload.user_id, "invite"
            )
        )

    @router.post("/join-request")
    def join_request(
        room_id: str,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        room = require_room(
            db, room_id, user, lock=True
        )

        require_pair(
            db, room, user.id, room.owner_id
        )

        return execute_session(
            db,
            lambda: sessions.create_request(
                db, room, user.id,
                room.owner_id, "join"
            )
        )


    @router.post("/requests/{request_id}/decision")
    def decide(
        room_id: str,
        request_id: str,
        payload: DecisionRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        room = require_room(
            db, room_id, user, lock=True
        )

        def action():
            row = sessions.get_request(
                db, room, request_id
            )

            if row.recipient_id != user.id:
                raise PermissionError(
                    "camera_recipient_required"
                )

            if payload.accept:
                require_pair(
                    db, room,
                    row.requester_id,
                    row.recipient_id
                )

            return sessions.decide_request(
                db, room, user.id,
                request_id, payload.accept
            )

        return execute_session(db, action)

    @router.delete("/slots/{target_id}")
    def release(
        room_id: str,
        target_id: str,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        room = require_room(
            db, room_id, user, lock=True
        )

        from .room_camera_publish import revoke_camera
        from .room_sfu import load_cluster, route_room
        from .room_sfu_control import SFUControlError
        import os

        def action():
            sessions.require_mode(db, room)

            if user.id != target_id and user.id != room.owner_id:
                raise PermissionError("camera_remove_forbidden")

            occupied = sessions.slots(db, room)

            selected = next(
                (row for row in occupied if row.user_id == target_id),
                None
            )

            if selected is not None:
                removing = (
                    occupied if selected.slot_number == 0
                    else [selected]
                )

                media_enabled = (
                    os.getenv("ROOM_CAMERA_MEDIA_ENABLED") == "true"
                )

                if media_enabled or any(
                    row.camera_enabled for row in removing
                ):
                    node = route_room(room.id, load_cluster())

                    for row in removing:
                        revoke_camera(db, room, node, row)

            return sessions.release_slot(
                db, room, user.id, target_id
            )

        try:
            return execute_session(db, action)

        except (SFUControlError, ValueError, KeyError, TypeError):
            db.rollback()
            raise HTTPException(
                503, "camera_revocation_unconfirmed"
            ) from None


    @router.patch("/slots/{target_id}/microphone")
    def moderate_microphone(
        room_id: str,
        target_id: str,
        payload: CameraPublishRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        from .room_camera_moderation import (
            set_camera_mute
        )
        from .room_sfu_control import SFUControlError

        room = require_room(
            db, room_id, user, lock=True
        )

        try:
            return execute_session(
                db,
                lambda: set_camera_mute(
                    db,
                    room,
                    user.id,
                    target_id,
                    muted=not payload.enabled
                )
            )

        except (SFUControlError, ValueError,
                KeyError, TypeError):
            db.rollback()

            raise HTTPException(
                503, "camera_moderation_unavailable"
            ) from None


    @router.post("/publish")
    def change_camera(
        room_id: str,
        payload: CameraPublishRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        from .room_camera_publish import execute_publish
        from .room_sfu_control import SFUControlError
        from .room_sfu_policy import control_enabled
        from .room_routes import require_sfu_reconciliation
        import os

        if os.getenv("ROOM_CAMERA_MEDIA_ENABLED") != "true":
            raise HTTPException(
                404, "camera_media_disabled"
            )

        room = require_room(
            db, room_id, user, lock=True
        )

        if not control_enabled(room.id, user.id):
            raise HTTPException(
                503, "camera_sfu_unavailable"
            )

        require_sfu_reconciliation(db, room.id)

        try:
            return execute_publish(
                db, room, user, payload.enabled
            )

        except (SFUControlError, ValueError, KeyError, TypeError):
            db.rollback()
            raise HTTPException(
                503, "camera_media_unavailable"
            ) from None

    return router
