"""Explicit, server-authorized microphone control."""

import os

from .room_sfu import pilot_allowed
from . import room_sfu_control as control


class MicrophoneDenied(PermissionError):
    pass


def control_enabled(room_id, user_id, environ=None):

    env = os.environ if environ is None else environ

    return (
        env.get(
            "LIDYA_VOICE_MIC_CONTROL_ENABLED"
        ) == "true"
        and pilot_allowed(
            room_id, user_id, env
        )
    )


def microphone_allowed(
    *, eligible, seated, muted
):

    return (
        eligible is True
        and seated is True
        and muted is False
    )


def request_microphone(
    node, room_id, user_id, enabled,
    *, eligible, seated, muted
):

    if type(enabled) is not bool:
        raise MicrophoneDenied()

    if eligible is not True:
        raise MicrophoneDenied()

    if enabled and not microphone_allowed(
        eligible=eligible,
        seated=seated,
        muted=muted
    ):
        raise MicrophoneDenied()

    result = control.set_microphone(
        node, room_id, user_id, enabled
    )

    permission = result.get("permission")

    if (
        result.get("identity") != str(user_id)
        or not isinstance(permission, dict)
        or permission.get(
            "canPublish",
            permission.get("can_publish")
        ) is not enabled
    ):
        raise control.SFUControlError(
            "Microphone permission not confirmed"
        )

    return {
        "can_publish": enabled,
        "can_subscribe": True
    }
