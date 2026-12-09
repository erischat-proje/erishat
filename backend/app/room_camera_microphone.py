"""Independent camera microphone entitlement."""

import os

from sqlalchemy import select


def feature_requested(environ=None):
    env = os.environ if environ is None else environ

    return all(
        env.get(key) == "true"
        for key in (
            "ROOM_CAMERA_ENABLED",
            "ROOM_CAMERA_MEDIA_ENABLED",
            "ROOM_CAMERA_MIC_ENABLED",
            "LIDYA_VOICE_MIC_CONTROL_ENABLED"
        )
    )


def microphone_allowed(
    *,
    feature,
    camera_room,
    host_valid,
    reserved,
    eligible,
    recovery_pending,
    moderated
):
    return (
        all(value is True for value in (
            feature,
            camera_room,
            host_valid,
            reserved,
            eligible
        ))
        and recovery_pending is False
        and moderated is False
    )


def camera_mic_mode(db, room):
    if not feature_requested():
        return False

    if not room or not room.is_active:
        return False

    from .room_camera_flags import enabled
    from .room_camera_models import RoomCameraSettings

    if not enabled(db):
        return False

    config = db.get(
        RoomCameraSettings,
        room.id,
        populate_existing=True
    )

    return bool(config and config.enabled)


def camera_mic_entitled(db, room, user_id):
    if not camera_mic_mode(db, room):
        return False

    from fastapi import HTTPException
    from .models import User
    from .room_models import RoomSeat
    from .room_camera_models import (
        RoomCameraSlot,
        RoomCameraMicMute
    )
    from .room_camera_api import (
        require_live_member,
        require_pair
    )
    from .room_camera_intents import pending_intent

    if pending_intent(db, room.id, user_id):
        return False

    host = db.get(
        RoomCameraSlot,
        (room.id, 0),
        populate_existing=True
    )

    if host is None or host.user_id != room.owner_id:
        return False

    slot = db.scalar(
        select(RoomCameraSlot)
        .where(
            RoomCameraSlot.room_id == room.id,
            RoomCameraSlot.user_id == user_id
        )
        .execution_options(populate_existing=True)
    )

    if slot is None:
        return False

    if db.get(
        RoomCameraMicMute,
        (room.id, user_id),
        populate_existing=True
    ) is not None:
        return False

    seat = db.scalar(
        select(RoomSeat)
        .where(
            RoomSeat.room_id == room.id,
            RoomSeat.user_id == user_id
        )
        .execution_options(populate_existing=True)
    )

    if seat and (seat.muted or seat.locked):
        return False

    try:
        user = db.get(
            User,
            user_id,
            populate_existing=True
        )

        if user is None:
            return False

        require_live_member(db, room, user)

        if user_id != room.owner_id:
            require_pair(
                db, room,
                room.owner_id, user_id
            )

    except HTTPException as exc:
        if exc.status_code in (403, 404, 410):
            return False
        raise

    return microphone_allowed(
        feature=True,
        camera_room=True,
        host_valid=True,
        reserved=True,
        eligible=True,
        recovery_pending=False,
        moderated=False
    )
