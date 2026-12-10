"""Server-authorized camera publishing."""

from sqlalchemy import select

from .room_camera_models import RoomCameraSlot
from .room_camera_sessions import (
    require_mode,
    require_host,
    CameraSessionError
)
from .room_sfu import load_cluster, route_room
from . import room_sfu_control as control
from .room_camera_media import set_media


def change_camera(db, room, user, enabled, *, on_attempt=None):
    if type(enabled) is not bool:
        raise CameraSessionError(
            "invalid_camera_permission"
        )

    require_mode(db, room)
    require_host(db, room)

    slot = db.scalar(
        select(RoomCameraSlot)
        .where(
            RoomCameraSlot.room_id == room.id,
            RoomCameraSlot.user_id == user.id
        )
        .with_for_update()
    )

    if slot is None:
        raise PermissionError(
            "camera_slot_required"
        )


    # CAMERA_V14G3_AUTHORIZATION
    from .models import User
    from .room_camera_api import (
        require_live_member, require_pair
    )
    from .room_camera_flags import enabled as feature_enabled
    import os

    if not feature_enabled(db):
        raise PermissionError("camera_disabled")

    if os.getenv("ROOM_CAMERA_MEDIA_ENABLED") != "true":
        raise PermissionError("camera_media_disabled")

    from .room_camera_intents import pending_intent

    if pending_intent(db, room.id, user.id):
        raise CameraSessionError("camera_recovery_pending")

    if enabled:
        if user.id == room.owner_id:
            require_live_member(
                db, room,
                db.get(User, user.id, populate_existing=True)
            )
        else:
            require_pair(
                db, room, room.owner_id, user.id
            )

    node = route_room(room.id, load_cluster())

    current = control.get_participant(
        node, room.id, user.id
    )

    if current.get("identity") != str(user.id):
        raise control.SFUControlError(
            "Participant identity mismatch"
        )

    permission = current.get("permission")

    if not isinstance(permission, dict):
        raise control.SFUControlError(
            "Missing participant permission"
        )

    sources = permission.get(
        "canPublishSources",
        permission.get("can_publish_sources", [])
    )

    publishing = permission.get(
        "canPublish",
        permission.get("can_publish")
    )

    if (
        type(publishing) is not bool
        or not isinstance(sources, list)
        or any(
            x not in ("CAMERA", "MICROPHONE")
            for x in sources
        )
        or (publishing and not sources)
    ):
        raise control.SFUControlError(
            "Invalid publishing sources"
        )

    from .room_models import RoomSeat

    seat = db.scalar(
        select(RoomSeat).where(
            RoomSeat.room_id == room.id,
            RoomSeat.user_id == user.id
        )
    )

    microphone = bool(
        publishing
        and "MICROPHONE" in sources
        and seat
        and not seat.locked
        and not seat.muted
    )

    from .room_camera_microphone import (
        camera_mic_mode,
        camera_mic_entitled
    )

    if camera_mic_mode(db, room):
        microphone = bool(
            publishing
            and "MICROPHONE" in sources
            and camera_mic_entitled(
                db, room, user.id
            )
        )

    if on_attempt is not None:
        on_attempt(node)

    result = set_media(
        node, room.id, user.id,
        microphone=microphone,
        camera=enabled
    )

    slot.camera_enabled = enabled
    db.flush()

    return {
        **result,
        "slot_number": slot.slot_number
    }


# CAMERA_V116B2

def change_camera_microphone(
    db, room, user, node, enabled
):
    from .room_camera_microphone import (
        camera_mic_entitled
    )
    from .room_camera_reconcile import (
        camera_entitled,
        source_name
    )
    from .room_sfu_policy import MicrophoneDenied

    if type(enabled) is not bool:
        raise MicrophoneDenied()

    if enabled and not camera_mic_entitled(
        db, room, user.id
    ):
        raise MicrophoneDenied()

    current = control.get_participant(
        node, room.id, user.id
    )

    if current.get("identity") != str(user.id):
        raise control.SFUControlError(
            "Participant identity mismatch"
        )

    permission = current.get("permission")

    if not isinstance(permission, dict):
        raise control.SFUControlError(
            "Missing participant permission"
        )

    publishing = permission.get(
        "canPublish",
        permission.get("can_publish")
    )

    sources = permission.get(
        "canPublishSources",
        permission.get("can_publish_sources", [])
    )

    if (
        type(publishing) is not bool
        or not isinstance(sources, list)
    ):
        raise control.SFUControlError(
            "Invalid participant permission"
        )

    names = [source_name(value) for value in sources]

    if (
        None in names
        or len(names) != len(set(names))
        or (publishing and not names)
    ):
        raise control.SFUControlError(
            "Invalid publishing sources"
        )

    # Preserve a camera permission only if
    # already granted and still authorized.

    camera = bool(
        publishing
        and "CAMERA" in names
        and camera_entitled(db, room, user.id)
    )

    set_media(
        node, room.id, user.id,
        microphone=enabled,
        camera=camera
    )

    return {
        "can_publish": enabled,
        "can_subscribe": True,
        "camera_allowed": camera
    }


def change_microphone(
    db, room, user, node, enabled,
    *, seated, muted
):
    import os

    from .room_camera_flags import enabled as camera_enabled
    from .room_sfu_policy import (
        request_microphone,
        microphone_allowed,
        MicrophoneDenied
    )

    from .room_camera_microphone import camera_mic_mode

    if camera_mic_mode(db, room):
        return change_camera_microphone(
            db, room, user, node, enabled
        )

    from .room_stage_microphone import restrict_seat

    seated = restrict_seat(
        db, room, user.id, seated
    )

    def legacy():
        return request_microphone(
            node, room.id, user.id, enabled,
            eligible=True,
            seated=seated,
            muted=muted
        )

    if not camera_enabled(db):
        return legacy()

    if os.getenv("ROOM_CAMERA_MEDIA_ENABLED") != "true":
        return legacy()

    if type(enabled) is not bool:
        raise MicrophoneDenied()

    from .room_camera_intents import pending_intent

    if pending_intent(db, room.id, user.id):
        if enabled:
            raise MicrophoneDenied()

        return legacy()

    if enabled and not microphone_allowed(
        eligible=True,
        seated=seated,
        muted=muted
    ):
        raise MicrophoneDenied()

    from .room_camera_models import RoomCameraSettings

    config = db.get(RoomCameraSettings, room.id)

    if not config or not config.enabled:
        return legacy()

    slot = db.scalar(
        select(RoomCameraSlot).where(
            RoomCameraSlot.room_id == room.id,
            RoomCameraSlot.user_id == user.id,
            RoomCameraSlot.camera_enabled.is_(True)
        )
    )

    if slot is None:
        return legacy()

    from .room_camera_reconcile import camera_entitled

    if not camera_entitled(db, room, user.id):
        return legacy()

    current = control.get_participant(
        node, room.id, user.id
    )

    if current.get("identity") != str(user.id):
        raise control.SFUControlError(
            "Participant identity mismatch"
        )

    permission = current.get("permission")

    if not isinstance(permission, dict):
        raise control.SFUControlError(
            "Missing participant permission"
        )

    sources = permission.get(
        "canPublishSources",
        permission.get("can_publish_sources", [])
    )

    publishing = permission.get(
        "canPublish",
        permission.get("can_publish")
    )

    if not isinstance(sources, list):
        raise control.SFUControlError(
            "Invalid publishing sources"
        )

    if publishing is not True or "CAMERA" not in sources:
        return legacy()

    set_media(
        node, room.id, user.id,
        microphone=enabled,
        camera=True
    )

    return {
        "can_publish": enabled,
        "can_subscribe": True,
        "camera_allowed": True
    }


def revoke_camera(db, room, node, slot):
    import time

    from fastapi import HTTPException
    from .room_models import RoomSeat
    from .models import User
    from .room_routes import require_sfu_member
    from .room_camera_media import permission_confirmed

    uid = slot.user_id

    try:
        current = control.get_participant(
            node, room.id, uid
        )

        if current.get("identity") != str(uid):
            raise control.SFUControlError(
                "Participant identity mismatch"
            )

        permission = current.get("permission")

        if not isinstance(permission, dict):
            raise control.SFUControlError(
                "Missing participant permission"
            )

        sources = permission.get(
            "canPublishSources",
            permission.get("can_publish_sources", [])
        )

        if not isinstance(sources, list):
            raise control.SFUControlError(
                "Invalid publishing sources"
            )

        eligible = True

        try:
            require_sfu_member(
                db, room, db.get(User, uid)
            )
        except HTTPException as exc:
            if exc.status_code != 403:
                raise
            eligible = False

        seat = db.scalar(
            select(RoomSeat).where(
                RoomSeat.room_id == room.id,
                RoomSeat.user_id == uid
            )
        )

        microphone = bool(
            eligible
            and permission.get(
                "canPublish",
                permission.get("can_publish")
            ) is True
            and "MICROPHONE" in sources
            and seat
            and not seat.locked
            and not seat.muted
        )

        from .room_camera_microphone import (
            camera_mic_mode
        )

        if camera_mic_mode(db, room):
            microphone = False

        set_media(
            node, room.id, uid,
            microphone=microphone,
            camera=False
        )

        for attempt in range(4):
            current = control.get_participant(
                node, room.id, uid
            )

            tracks = current.get("tracks", [])

            if (
                current.get("identity") == str(uid)
                and permission_confirmed(
                    current.get("permission"),
                    microphone=microphone,
                    camera=False
                )
                and isinstance(tracks, list)
                and all(
                    isinstance(track, dict)
                    and microphone
                    and track.get("source") in (
                        "MICROPHONE", 2
                    )
                    for track in tracks
                )
            ):
                slot.camera_enabled = False
                db.flush()
                return "revoked"

            if attempt < 3:
                time.sleep(0.15)

        raise control.SFUControlError(
            "Camera revocation not confirmed"
        )

    except control.SFUParticipantMissing:
        slot.camera_enabled = False
        db.flush()
        return "not_connected"


def execute_publish(db, room, user, enabled):
    import logging

    from .room_camera_api import execute_session
    from .room_camera_intents import (
        begin_intent, finish_intent
    )

    room_id, user_id = str(room.id), str(user.id)
    attempted = []

    def prepare(node):
        attempt_id = begin_intent(
            room_id, user_id, enabled
        )

        attempted.append(attempt_id)

    def action():
        result = change_camera(
            db, room, user, enabled,
            on_attempt=prepare
        )

        if len(attempted) != 1:
            raise CameraSessionError(
                "camera_intent_missing"
            )

        finish_intent(
            db, room_id, user_id,
            attempted[0]
        )

        return result

    try:
        return execute_session(db, action)

    except Exception:
        if attempted:
            logging.warning(
                "CAMERA_DURABLE_RECOVERY_PENDING"
            )

        raise
