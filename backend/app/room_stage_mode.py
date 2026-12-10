"""Stage room mode. Mutations require canonical room lock."""

import os
import re
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import update, delete

from .room_stage_models import (
    RoomStageMode,
    RoomStageEntry,
    RoomStageJudge,
)


def activation_epoch():
    if os.getenv(
        "ROOM_STAGE_ENABLED", ""
    ).strip().lower() != "true":
        return None

    value = os.getenv("ROOM_STAGE_EPOCH", "")

    return value if re.fullmatch(
        r"[A-Za-z0-9_-]{16,64}", value
    ) else None


def stage_mode_requested(db, room_id):
    epoch = activation_epoch()

    if not epoch:
        return False

    row = db.get(
        RoomStageMode,
        room_id,
        populate_existing=True
    )

    return bool(
        row and row.active
        and row.activation_epoch == epoch
    )


def mode_view(db, room, user):
    epoch = activation_epoch()

    if not epoch:
        return {
            "available": False,
            "room_id": room.id
        }

    from .room_camera_models import RoomCameraSettings
    from .room_cinema_mode import cinema_mode_requested

    row = db.get(
        RoomStageMode,
        room.id,
        populate_existing=True
    )

    camera = db.get(
        RoomCameraSettings,
        room.id,
        populate_existing=True
    )

    current = bool(
        row and row.activation_epoch == epoch
    )

    return {
        "available": True,
        "room_id": room.id,
        "active": bool(current and row.active),
        "activation_epoch": epoch,
        "revision": row.revision if current else 0,
        "session_id": row.session_id if current else None,
        "duration_seconds": (
            row.duration_seconds if current else 180
        ),
        "camera_active": bool(camera and camera.enabled),
        "cinema_active": cinema_mode_requested(db, room.id),
        "can_manage": room.owner_id == user.id
    }


def clear_session(db, room_id):
    db.execute(
        update(RoomStageEntry)
        .where(
            RoomStageEntry.room_id == room_id,
            RoomStageEntry.status.in_([
                "pending", "accepted", "performing"
            ])
        )
        .values(status="cancelled")
    )

    db.execute(
        delete(RoomStageJudge)
        .where(RoomStageJudge.room_id == room_id)
    )


def set_mode(db, room, user, active,
             expected_epoch, expected_revision):

    if room.owner_id != user.id:
        raise HTTPException(403, "stage_owner_required")

    state = mode_view(db, room, user)

    if not state["available"]:
        raise HTTPException(503, "stage_disabled")

    if state["activation_epoch"] != expected_epoch:
        raise HTTPException(409, "stage_stale_activation")

    if state["revision"] != expected_revision:
        raise HTTPException(409, "stage_stale_revision")

    from .room_radio_mode import radio_mode_requested

    if active and radio_mode_requested(db, room.id):
        raise HTTPException(409, "stage_radio_conflict")

    if active and (
        state["camera_active"]
        or state["cinema_active"]
    ):
        raise HTTPException(409, "stage_mode_conflict")

    if active:
        from .room_routes import require_sfu_reconciliation
        from .room_sfu_policy import control_enabled

        require_sfu_reconciliation(db, room.id)

        if not control_enabled(room.id, user.id):
            raise HTTPException(
                503, "stage_microphone_unavailable"
            )

    if active == state["active"]:
        return state

    clear_session(db, room.id)

    row = db.get(RoomStageMode, room.id)

    if row is None:
        row = RoomStageMode(room_id=room.id)
        db.add(row)

    row.activation_epoch = expected_epoch
    row.active = active
    row.revision = expected_revision + 1

    if active:
        row.session_id = uuid4().hex
        row.duration_seconds = 180
    else:
        row.session_id = None

    db.flush()

    return mode_view(db, room, user)


def close_empty_room_mode(db, room_id, remaining):
    if remaining != 0:
        return False

    if not stage_mode_requested(db, room_id):
        return False

    row = db.get(RoomStageMode, room_id)

    clear_session(db, room_id)

    row.active = False
    row.session_id = None
    row.revision += 1

    db.flush()
    return True
