"""Fail-closed validation of SFU connection credentials."""

import base64
import hashlib
import hmac
import json
import os
import time

from .room_sfu import (
    load_cluster, route_room,
    room_name, pilot_allowed,
    global_requested, valid_room_identity
)


class IngressDenied(ValueError):
    pass


def decode(value):

    return base64.b64decode(
        value + "=" * (-len(value) % 4),
        altchars=b"-_",
        validate=True
    )


def guard_authorized(provided, environ=None):

    env = os.environ if environ is None else environ

    secret = env.get(
        "LIDYA_VOICE_INGRESS_SECRET", ""
    )

    return (
        len(secret) >= 32
        and isinstance(provided, str)
        and len(provided) <= 512
        and hmac.compare_digest(
            secret.encode(),
            provided.encode()
        )
    )


def validate_listener_ingress(
    shard, token, environ=None, now=None
):

    env = os.environ if environ is None else environ

    try:

        if env.get("LIDYA_VOICE_PILOT_ENABLED") != "true":
            raise IngressDenied()

        if not isinstance(shard, str):
            raise IngressDenied()

        if not isinstance(token, str) or len(token) > 8192:
            raise IngressDenied()

        nodes = load_cluster(
            env["LIDYA_VOICE_SFU_CONFIG"],
            environ=env
        )

        node = nodes[shard]

        header, payload, signature = token.split(".")

        metadata = json.loads(decode(header))

        if metadata.get("alg") != "HS256":
            raise IngressDenied()

        expected = hmac.new(
            node.secret.encode(),
            f"{header}.{payload}".encode(),
            hashlib.sha256
        ).digest()

        if not hmac.compare_digest(
            expected, decode(signature)
        ):
            raise IngressDenied()

        claims = json.loads(decode(payload))

        if claims.get("iss") != node.key:
            raise IngressDenied()

        current = int(
            time.time() if now is None else now
        )

        exp = claims["exp"]
        nbf = claims["nbf"]

        if (
            type(exp) is not int
            or type(nbf) is not int
            or not nbf <= current < exp
        ):
            raise IngressDenied()

        user_id = claims["sub"]

        if (
            not isinstance(user_id, str)
            or not user_id
            or len(user_id) > 128
        ):
            raise IngressDenied()

        video = claims["video"]

        if not isinstance(video, dict):
            raise IngressDenied()

        # Every new connection starts as a listener.
        # A refreshed publishing token cannot bypass
        # the application's microphone authorization.

        if (
            video.get("roomJoin") is not True
            or video.get("canSubscribe") is not True
            or video.get("canPublish") is not False
            or video.get("canPublishData") is not False
        ):
            raise IngressDenied()

        for flag in (
            "roomAdmin",
            "roomCreate",
            "roomList",
            "roomRecord",
            "ingressAdmin",
            "canUpdateOwnMetadata",
            "hidden"
        ):
            if video.get(flag, False) is not False:
                raise IngressDenied()

        for flag in ("sip", "agent", "inference"):
            if claims.get(flag):
                raise IngressDenied()

        if global_requested(env):

            room_id = claims.get("lidya_room_id")

            if (
                not valid_room_identity(room_id)
                or room_name(room_id) != video.get("room")
            ):
                raise IngressDenied()

        else:

            rooms = {
                value.strip()
                for value in env.get(
                    "LIDYA_VOICE_PILOT_ROOMS", ""
                ).split(",")
                if value.strip()
            }

            matched = [
                rid for rid in rooms
                if room_name(rid) == video.get("room")
            ]

            if len(matched) != 1:
                raise IngressDenied()

            room_id = matched[0]


        if not pilot_allowed(room_id, user_id, env):
            raise IngressDenied()

        if route_room(room_id, nodes).shard != shard:
            raise IngressDenied()

        return room_id, user_id

    except (
        ValueError, KeyError, TypeError,
        AttributeError, OverflowError
    ):
        raise IngressDenied(
            "Connection denied"
        ) from None
