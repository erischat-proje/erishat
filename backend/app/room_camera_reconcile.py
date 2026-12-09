"""Revoke-only camera and microphone reconciliation."""

from .room_camera_media import permission_confirmed


def source_name(value):
    if type(value) is int:
        return {1: "CAMERA", 2: "MICROPHONE"}.get(value)

    if isinstance(value, str):
        if value in ("CAMERA", "MICROPHONE"):
            return value

    return None


def reconcile_target(
    participant, *, microphone_allowed, camera_allowed
):
    permission = participant.get("permission")

    if not isinstance(permission, dict):
        return False, False

    publishing = permission.get(
        "canPublish",
        permission.get("can_publish")
    )

    sources = permission.get(
        "canPublishSources",
        permission.get("can_publish_sources", [])
    )

    if type(publishing) is not bool:
        return False, False

    if not isinstance(sources, list):
        return False, False

    names = [source_name(x) for x in sources]

    if None in names or len(set(names)) != len(names):
        return False, False

    microphone = bool(
        publishing
        and microphone_allowed is True
        and "MICROPHONE" in names
    )

    camera = bool(
        publishing
        and camera_allowed is True
        and "CAMERA" in names
    )

    permitted = set()

    if microphone:
        permitted.add("MICROPHONE")

    if camera:
        permitted.add("CAMERA")

    tracks = participant.get("tracks", [])

    clean_tracks = (
        isinstance(tracks, list)
        and all(
            isinstance(track, dict)
            and source_name(track.get("source")) in permitted
            for track in tracks
        )
    )

    if clean_tracks and permission_confirmed(
        permission,
        microphone=microphone,
        camera=camera
    ):
        return None

    return microphone, camera


def camera_entitled(db, room, user_id):
    import os

    from fastapi import HTTPException
    from sqlalchemy import select
    from .models import User
    from .room_camera_flags import enabled
    from .room_camera_models import (
        RoomCameraSettings,
        RoomCameraSlot
    )
    from .room_camera_api import (
        require_live_member,
        require_pair
    )

    if not room or not room.is_active:
        return False

    from .room_camera_intents import pending_intent

    if pending_intent(db, room.id, user_id):
        return False

    if not enabled(db):
        return False

    if os.getenv("ROOM_CAMERA_MEDIA_ENABLED") != "true":
        return False

    config = db.get(
        RoomCameraSettings,
        room.id,
        populate_existing=True
    )

    if not config or not config.enabled:
        return False

    host = db.get(
        RoomCameraSlot,
        (room.id, 0),
        populate_existing=True
    )

    if not host or host.user_id != room.owner_id:
        return False

    slot = db.scalar(
        select(RoomCameraSlot)
        .where(
            RoomCameraSlot.room_id == room.id,
            RoomCameraSlot.user_id == user_id,
            RoomCameraSlot.camera_enabled.is_(True)
        )
        .execution_options(populate_existing=True)
    )

    if slot is None:
        return False

    try:
        if user_id == room.owner_id:
            user = db.get(
                User, user_id,
                populate_existing=True
            )

            require_live_member(db, room, user)

        else:
            require_pair(
                db, room,
                room.owner_id,
                user_id
            )

    except HTTPException as exc:
        if exc.status_code in (403, 404, 410):
            return False

        raise

    return True


def reconcile_media(
    db, room, node, user_id,
    *, seated, muted, mic_enabled
):
    from .room_camera_microphone import (
        camera_mic_mode,
        camera_mic_entitled
    )

    microphone = bool(
        seated and not muted and mic_enabled
    )

    if camera_mic_mode(db, room):
        microphone = bool(
            mic_enabled
            and camera_mic_entitled(
                db, room, user_id
            )
        )

    return reconcile_permissions(
        node, room.id, user_id,
        microphone_allowed=microphone,
        camera_allowed=camera_entitled(
            db, room, user_id
        )
    )


def reconcile_permissions(
    node, room_id, user_id,
    *, microphone_allowed, camera_allowed
):
    from . import room_sfu_control as control
    from .room_camera_media import set_media

    try:
        current = control.get_participant(
            node, room_id, user_id
        )

        if current.get("identity") != str(user_id):
            raise control.SFUControlError(
                "Participant identity mismatch"
            )

        target = reconcile_target(
            current,
            microphone_allowed=microphone_allowed,
            camera_allowed=camera_allowed
        )

        if target is None:
            return "unchanged"

        microphone, camera = target

        set_media(
            node, room_id, user_id,
            microphone=microphone,
            camera=camera
        )

        import time

        for attempt in range(4):
            confirmed = control.get_participant(
                node, room_id, user_id
            )

            if confirmed.get("identity") != str(user_id):
                raise control.SFUControlError(
                    "Participant identity mismatch"
                )

            if reconcile_target(
                confirmed,
                microphone_allowed=microphone,
                camera_allowed=camera
            ) is None:
                return "revoked"

            if attempt < 3:
                time.sleep(0.15)

        raise control.SFUControlError(
            "Media reconciliation unconfirmed"
        )

    except control.SFUParticipantMissing:
        return "not_connected"
