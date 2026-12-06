"""Explicit, server-authorized microphone control."""

import os
import time

from .room_sfu import (
    pilot_allowed, load_cluster, route_room,
    global_requested, global_scope, valid_room_identity
)
from . import room_sfu_control as control


class MicrophoneDenied(PermissionError):
    pass


def control_enabled(room_id, user_id, environ=None):

    env = os.environ if environ is None else environ

    return (
        env.get(
            "LIDYA_VOICE_MIC_CONTROL_ENABLED"
        ) == "true"
        and lifecycle_enabled(room_id, env)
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


def lifecycle_enabled(room_id, environ=None):

    env = os.environ if environ is None else environ

    if global_requested(env):
        return (
            global_scope(env)
            and valid_room_identity(room_id)
            and env.get(
                "LIDYA_VOICE_LIFECYCLE_ENABLED"
            ) == "true"
        )

    rooms = {
        value.strip()
        for value in env.get(
            "LIDYA_VOICE_PILOT_ROOMS", ""
        ).split(",")
        if value.strip()
    }

    return (
        env.get(
            "LIDYA_VOICE_LIFECYCLE_ENABLED"
        ) == "true"
        and str(room_id) in rooms
    )


def revoke_microphone(
    node, room_id, user_id
):

    try:

        current = control.get_participant(
            node, room_id, user_id
        )

        if current.get("identity") != str(user_id):
            raise control.SFUControlError(
                "Invalid participant identity"
            )

        permission = current.get("permission")

        if not isinstance(permission, dict):
            raise control.SFUControlError(
                "Invalid participant permission"
            )

        if (
            permission.get(
                "canPublish",
                permission.get("can_publish")
            ) is False
            and not current.get("tracks")
        ):
            return "already_revoked"

        request_microphone(
            node, room_id, user_id, False,
            eligible=True,
            seated=False,
            muted=True
        )

        for attempt in range(4):

            current = control.get_participant(
                node, room_id, user_id
            )

            permission = current.get("permission")

            if (
                current.get("identity") == str(user_id)
                and isinstance(permission, dict)
                and permission.get(
                    "canPublish",
                    permission.get("can_publish")
                ) is False
                and not current.get("tracks")
            ):
                return "revoked"

            if attempt < 3:
                time.sleep(0.15)

        raise control.SFUControlError(
            "Microphone revocation not confirmed"
        )

    except control.SFUParticipantMissing:
        return "not_connected"


def revoke_for_room(
    room_id, user_id, environ=None
):

    env = os.environ if environ is None else environ

    if not lifecycle_enabled(room_id, env):
        return "legacy"

    node = route_room(
        room_id, load_cluster(environ=env)
    )

    return revoke_microphone(
        node, room_id, user_id
    )


def disconnect_participant(
    node, room_id, user_id
):

    try:

        current = control.get_participant(
            node, room_id, user_id
        )

        if current.get("identity") != str(user_id):
            raise control.SFUControlError(
                "Invalid participant identity"
            )

        control.remove_participant(
            node, room_id, user_id
        )

        for attempt in range(4):

            current = control.get_participant(
                node, room_id, user_id
            )

            if current.get("identity") != str(user_id):
                raise control.SFUControlError(
                    "Invalid participant identity"
                )

            if attempt < 3:
                time.sleep(0.15)

        raise control.SFUControlError(
            "Participant removal not confirmed"
        )

    except control.SFUParticipantMissing:
        return "disconnected"


def disconnect_for_room(
    room_id, user_id, environ=None
):

    env = os.environ if environ is None else environ

    if not lifecycle_enabled(room_id, env):
        return "legacy"

    node = route_room(
        room_id, load_cluster(environ=env)
    )

    return disconnect_participant(
        node, room_id, user_id
    )
