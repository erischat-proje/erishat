"""Room-scoped Cinema mode management."""

import os
from fastapi import HTTPException
from .room_cinema_activation import enabled, activation_epoch
from .room_cinema_models import RoomCinemaMode
from .room_camera_models import RoomCameraSettings


def mode_enabled():
    return (
        enabled()
        and os.getenv(
            "ROOM_CINEMA_ROOM_MODE_ENABLED", ""
        ).strip().lower() == "true"
    )


def cinema_mode_requested(db, room_id):
    if not mode_enabled():
        return False

    epoch = activation_epoch()

    if not epoch:
        return False

    row = db.get(
        RoomCinemaMode,
        room_id,
        populate_existing=True,
    )

    return bool(
        row
        and row.activation_epoch == epoch
        and row.active
    )


def require_epoch():
    epoch = activation_epoch()

    if not mode_enabled() or not epoch:
        raise HTTPException(
            503, "cinema_activation_unavailable"
        )

    return epoch


def can_manage_mode(db, room, user):
    from .room_cinema_dj import moderator_membership

    return (
        room.owner_id == user.id
        or moderator_membership(
            db, room.id, user.id
        ) is not None
    )


def mode_view(db, room, user):
    epoch = require_epoch()

    row = db.get(
        RoomCinemaMode, room.id,
        populate_existing=True
    )

    current = bool(
        row and row.activation_epoch == epoch
    )

    camera = db.get(
        RoomCameraSettings, room.id,
        populate_existing=True
    )

    camera_active = bool(
        camera and camera.enabled
    )

    active = bool(
        current and row.active and not camera_active
    )

    return {
        "available": True,
        "room_id": room.id,
        "active": active,
        "camera_active": camera_active,
        "activation_epoch": epoch,
        "revision": row.revision if current else 0,
        "can_manage": can_manage_mode(db, room, user),
    }


def set_mode(db, room, user, active,
             expected_epoch, expected_revision):

    if not can_manage_mode(db, room, user):
        raise HTTPException(
            403, "cinema_owner_required"
        )

    state = mode_view(db, room, user)

    if state["activation_epoch"] != expected_epoch:
        raise HTTPException(
            409, "cinema_stale_activation"
        )

    if state["revision"] != expected_revision:
        raise HTTPException(
            409, "cinema_stale_revision"
        )

    from .room_radio_mode import radio_mode_requested

    if active and radio_mode_requested(db, room.id):
        raise HTTPException(409, "cinema_radio_conflict")

    from .room_stage_mode import stage_mode_requested

    if active and stage_mode_requested(db, room.id):
        raise HTTPException(409, "cinema_stage_conflict")

    if active and state["camera_active"]:
        raise HTTPException(
            409, "cinema_camera_conflict"
        )

    row = db.get(RoomCinemaMode, room.id)

    if row is None:
        row = RoomCinemaMode(room_id=room.id)
        db.add(row)

    row.activation_epoch = expected_epoch
    row.active = active
    row.revision = expected_revision + 1

    db.flush()

    return mode_view(db, room, user)


def close_empty_room_mode(db, room_id, remaining):
    """Called under the existing room transaction lock."""
    if remaining != 0 or not mode_enabled():
        return False

    epoch = activation_epoch()

    if not epoch:
        return False

    row = db.get(
        RoomCinemaMode,
        room_id,
        populate_existing=True,
    )

    if (
        row is None
        or row.activation_epoch != epoch
        or not row.active
    ):
        return False

    row.active = False
    row.revision += 1

    db.flush()
    return True
