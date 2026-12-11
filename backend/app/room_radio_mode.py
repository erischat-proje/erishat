"""Radio room mode under canonical room transaction locking."""

from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import delete

from .room_radio_activation import activation_epoch

from .room_radio_models import (
    RoomRadioMode,
    RoomRadioDJ,
)

from .room_radio_access import require_live_member


def radio_mode_requested(db, room_id):
    epoch = activation_epoch()

    if not epoch:
        return False

    row = db.get(
        RoomRadioMode,
        room_id,
        populate_existing=True,
    )

    return bool(
        row
        and row.active
        and row.session_id
        and row.activation_epoch == epoch
    )


def mode_view(db, room, user):
    epoch = activation_epoch()

    if not epoch:
        return {
            "available": False,
            "room_id": room.id,
        }

    require_live_member(db, room, user)

    from .room_camera_models import RoomCameraSettings
    from .room_cinema_mode import cinema_mode_requested
    from .room_stage_mode import stage_mode_requested

    row = db.get(
        RoomRadioMode,
        room.id,
        populate_existing=True,
    )

    camera = db.get(
        RoomCameraSettings,
        room.id,
        populate_existing=True,
    )

    current = bool(
        row
        and row.activation_epoch == epoch
    )

    return {
        "available": True,
        "room_id": room.id,
        "activation_epoch": epoch,
        "active": bool(
            current
            and row.active
            and row.session_id
        ),
        "session_id": (
            row.session_id if current else None
        ),
        "revision": (
            row.revision if current else 0
        ),
        "camera_active": bool(
            camera and camera.enabled
        ),
        "cinema_active": cinema_mode_requested(
            db, room.id
        ),
        "stage_active": stage_mode_requested(
            db, room.id
        ),
        "can_manage": room.owner_id == user.id,
    }


def clear_session(db, room_id):

    from .room_radio_playback_models import RoomRadioPlayback

    db.execute(
        delete(RoomRadioPlayback).where(
            RoomRadioPlayback.room_id == room_id
        )
    )


    from .room_radio_queue_models import RoomRadioRequest

    db.execute(
        delete(RoomRadioRequest).where(
            RoomRadioRequest.room_id == room_id
        )
    )

    grant = db.get(
        RoomRadioDJ,
        room_id,
        populate_existing=True,
    )

    if grant is not None:
        db.delete(grant)
        db.flush()


def validate_transition(
    state,
    active,
    expected_epoch,
    expected_revision,
):
    if not state["available"]:
        raise HTTPException(
            503, "radio_disabled"
        )

    if type(active) is not bool:
        raise HTTPException(
            422, "radio_invalid_mode"
        )

    if not state["can_manage"]:
        raise HTTPException(
            403, "radio_owner_required"
        )

    if state["activation_epoch"] != expected_epoch:
        raise HTTPException(
            409, "radio_stale_activation"
        )

    if (
        type(expected_revision) is not int
        or state["revision"] != expected_revision
    ):
        raise HTTPException(
            409, "radio_stale_revision"
        )

    if active and any((
        state["camera_active"],
        state["cinema_active"],
        state["stage_active"],
    )):
        raise HTTPException(
            409, "radio_mode_conflict"
        )


def set_mode(
    db, room, user, active,
    expected_epoch, expected_revision,
):
    # Caller must hold the canonical room lock.

    state = mode_view(db, room, user)

    validate_transition(
        state,
        active,
        expected_epoch,
        expected_revision,
    )

    if active == state["active"]:
        return state

    clear_session(db, room.id)

    row = db.get(
        RoomRadioMode,
        room.id,
        populate_existing=True,
    )

    if row is None:
        row = RoomRadioMode(room_id=room.id)
        db.add(row)

    row.activation_epoch = expected_epoch
    row.active = active
    row.revision = expected_revision + 1

    row.session_id = (
        uuid4().hex if active else None
    )

    db.flush()

    return mode_view(db, room, user)


def close_empty_room_mode(
    db, room_id, remaining
):
    # Caller must hold the canonical room lock.

    if remaining != 0:
        return False

    if not radio_mode_requested(
        db, room_id
    ):
        return False

    row = db.get(
        RoomRadioMode,
        room_id,
        populate_existing=True,
    )

    clear_session(db, room_id)

    row.active = False
    row.session_id = None
    row.revision += 1

    db.flush()

    return True
