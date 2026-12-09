"""Independent camera and microphone permissions."""

from .room_camera_policy import allowed_sources


def media_permission(*, microphone=False, camera=False):
    sources = allowed_sources(
        microphone=microphone,
        camera=camera
    )

    return {
        "canSubscribe": True,
        "canPublish": bool(sources),
        "canPublishData": False,
        "canPublishSources": list(sources),
        "canUpdateMetadata": False,
        "hidden": False
    }


def permission_confirmed(
    permission, *, microphone=False, camera=False
):
    if not isinstance(permission, dict):
        return False

    expected = media_permission(
        microphone=microphone,
        camera=camera
    )

    def read(camel, snake):
        return permission.get(
            camel, permission.get(snake)
        )

    sources = read(
        "canPublishSources",
        "can_publish_sources"
    )

    if not isinstance(sources, list):
        return False

    if not all(isinstance(x, str) for x in sources):
        return False

    return (
        read("canPublish", "can_publish")
        is expected["canPublish"]
        and read("canSubscribe", "can_subscribe")
        is True
        and read("canPublishData", "can_publish_data")
        is False
        and sorted(sources)
        == sorted(expected["canPublishSources"])
    )


def set_media(
    node, room_id, user_id,
    *, microphone=False, camera=False
):
    from . import room_sfu_control as control

    permission = media_permission(
        microphone=microphone,
        camera=camera
    )

    identity = control.valid_identity(user_id)

    result = control.rpc(
        node,
        room_id,
        "UpdateParticipant",
        {
            "identity": identity,
            "permission": permission
        }
    )

    if result.get("identity") != identity:
        raise control.SFUControlError(
            "Media participant identity mismatch"
        )

    if not permission_confirmed(
        result.get("permission"),
        microphone=microphone,
        camera=camera
    ):
        raise control.SFUControlError(
            "Media permission not confirmed"
        )

    return {
        "microphone_allowed": microphone,
        "camera_allowed": camera,
        "can_subscribe": True
    }
