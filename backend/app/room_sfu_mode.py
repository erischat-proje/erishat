"""Room-wide voice transport selection."""

import os

from .room_sfu import (
    pilot_allowed, global_requested
)
from .room_sfu_reconcile import (
    reconciliation_configured
)

LEGACY = "webrtc"
SFU = "livekit"
CLIENT_PROTOCOL = "sfu-v1"


def voice_provider(room_id, environ=None):

    env = os.environ if environ is None else environ

    if env.get(
        "LIDYA_VOICE_CLIENT_ENABLED"
    ) != "true":
        return LEGACY

    if global_requested(env):
        return SFU

    rooms = {
        item.strip()
        for item in env.get(
            "LIDYA_VOICE_PILOT_ROOMS", ""
        ).split(",")
        if item.strip()
    }

    if str(room_id) in rooms:
        return SFU

    return LEGACY


def client_allowed(
    room_id, user_id, protocol,
    environ=None
):

    env = os.environ if environ is None else environ

    if voice_provider(room_id, env) == LEGACY:
        return True

    return (
        protocol == CLIENT_PROTOCOL
        and pilot_allowed(
            room_id, user_id, env
        )
        and reconciliation_configured(
            room_id, env
        )
    )


def legacy_signaling_allowed(
    room_id, environ=None
):

    return (
        voice_provider(
            room_id, environ
        ) == LEGACY
    )
