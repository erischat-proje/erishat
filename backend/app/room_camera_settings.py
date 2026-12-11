"""Camera room mode management without changing canonical room IDs."""

from datetime import datetime, timezone

from sqlalchemy import select, update

from .room_camera_models import (
    RoomCameraSettings,
    RoomCameraSlot,
    RoomCameraRequest
)

from .room_camera_policy import (
    MAX_CAMERAS,
    MAX_GUESTS,
    can_manage
)


class CameraSettingsError(ValueError):
    pass


def mode_view(db, room, user_id):
    row = db.get(
        RoomCameraSettings,
        room.id
    )

    active = bool(row and row.enabled)

    return {
        "enabled": True,
        "room_id": room.id,
        "mode": "camera" if active else "voice",
        "max_cameras": MAX_CAMERAS,
        "max_guests": MAX_GUESTS,
        "requests_enabled": bool(
            active and row.requests_enabled
        ),
        "can_manage": can_manage(
            room.owner_id,
            user_id
        )
    }


def require_cinema_compatible(db, room, mode):
    if mode != "camera":
        return

    from .room_radio_mode import radio_mode_requested

    if radio_mode_requested(db, room.id):
        raise CameraSettingsError("camera_radio_conflict")

    from .room_stage_mode import stage_mode_requested

    if stage_mode_requested(db, room.id):
        raise CameraSettingsError("camera_stage_conflict")

    from .room_cinema_mode import cinema_mode_requested

    if cinema_mode_requested(db, room.id):
        raise CameraSettingsError(
            "camera_cinema_conflict"
        )


def set_mode(db, room, user_id, mode):
    # Caller must hold the canonical room row lock.
    if not can_manage(room.owner_id, user_id):
        raise PermissionError("camera_owner_required")

    if mode not in ("voice", "camera"):
        raise CameraSettingsError("invalid_camera_mode")

    row = db.get(
        RoomCameraSettings,
        room.id
    )

    require_cinema_compatible(db, room, mode)

    desired = mode == "camera"

    if row is None:
        if not desired:
            return mode_view(db, room, user_id)

        row = RoomCameraSettings(
            room_id=room.id,
            enabled=True,
            requests_enabled=True
        )

        db.add(row)
        db.flush()

    elif row.enabled != desired:

        if not desired:
            occupied = db.scalar(
                select(RoomCameraSlot.slot_number)
                .where(
                    RoomCameraSlot.room_id == room.id
                )
                .limit(1)
            )

            if occupied is not None:
                raise CameraSettingsError(
                    "camera_slots_occupied"
                )

            db.execute(
                update(RoomCameraRequest)
                .where(
                    RoomCameraRequest.room_id == room.id,
                    RoomCameraRequest.status == "pending"
                )
                .values(
                    status="cancelled",
                    decided_at=datetime.now(timezone.utc)
                )
            )

        row.enabled = desired
        db.flush()

    return mode_view(db, room, user_id)
