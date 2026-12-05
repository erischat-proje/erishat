"""Restricted server-to-server LiveKit control."""

import hashlib
import hmac
import json
import os
import time

from urllib.request import (
    Request, build_opener, HTTPRedirectHandler
)
from urllib.error import HTTPError, URLError

from .room_sfu import encode, room_name


class SFUControlError(RuntimeError):
    pass


class SFUParticipantMissing(SFUControlError):
    pass


class NoRedirect(HTTPRedirectHandler):

    def redirect_request(self, *args, **kwargs):
        return None


def admin_token(node, room_id, now=None):

    now = int(time.time() if now is None else now)

    claims = {
        "iss": node.key,
        "sub": "lidya-voice-control",
        "nbf": now - 5,
        "exp": now + 30,
        "video": {
            "room": room_name(room_id),
            "roomAdmin": True,
            "roomJoin": False,
            "canPublish": False,
            "canSubscribe": False,
            "canPublishData": False
        }
    }

    body = ".".join(
        encode(json.dumps(
            value, separators=(",", ":")
        ).encode())
        for value in (
            {"alg": "HS256", "typ": "JWT"},
            claims
        )
    )

    signature = hmac.new(
        node.secret.encode(),
        body.encode(),
        hashlib.sha256
    ).digest()

    return body + "." + encode(signature)


def microphone_permission(allowed):

    if type(allowed) is not bool:
        raise ValueError("Invalid microphone permission")

    return {
        "canSubscribe": True,
        "canPublish": allowed,
        "canPublishData": False,
        "canPublishSources": (
            ["MICROPHONE"] if allowed else []
        ),
        "canUpdateMetadata": False,
        "hidden": False
    }


def rpc(node, room_id, method, payload):

    if method not in {
        "GetParticipant",
        "ListParticipants",
        "UpdateParticipant",
        "RemoveParticipant"
    }:
        raise ValueError("Unsupported operation")

    body = dict(payload)
    body["room"] = room_name(room_id)

    url = (
        "https://" + node.url.removeprefix("wss://").rstrip("/")
        + "/twirp/livekit.RoomService/"
        + method
    )

    request = Request(
        url,
        data=json.dumps(body).encode(),
        headers={
            "Content-Type": "application/json",
            "X-Lidya-Voice-Guard": os.getenv(
                "LIDYA_VOICE_INGRESS_SECRET", ""
            ),
            "Authorization": (
                "Bearer " + admin_token(node, room_id)
            )
        },
        method="POST"
    )

    try:

        with build_opener(NoRedirect()).open(
            request, timeout=5
        ) as response:

            raw = response.read(2097153)

            if len(raw) > 2097152:
                raise SFUControlError(
                    "SFU response too large"
                )

            result = json.loads(raw)

            if not isinstance(result, dict):
                raise SFUControlError(
                    "Invalid SFU response"
                )

            return result

    except HTTPError as exc:

        if (
            exc.code == 404
            and method in {
                "GetParticipant",
                "UpdateParticipant",
                "RemoveParticipant",
                "ListParticipants"
            }
        ):
            try:
                error = json.loads(exc.read(8193))
            except (ValueError, OSError):
                error = {}

            if (
                isinstance(error, dict)
                and error.get("code") == "not_found"
            ):
                raise SFUParticipantMissing(
                    "Participant unavailable"
                ) from None

        raise SFUControlError(
            "SFU control unavailable"
        ) from None

    except (
        URLError, TimeoutError, ValueError, OSError
    ):
        raise SFUControlError(
            "SFU control unavailable"
        ) from None


def valid_identity(user_id):

    identity = str(user_id)

    if not identity or len(identity) > 128:
        raise ValueError("Invalid participant identity")

    return identity


def get_participant(node, room_id, user_id):

    return rpc(
        node, room_id, "GetParticipant",
        {"identity": valid_identity(user_id)}
    )


def list_participants(node, room_id):

    result = rpc(
        node, room_id, "ListParticipants", {}
    )

    participants = result.get("participants", [])

    if not isinstance(participants, list):
        raise SFUControlError(
            "Invalid participant list"
        )

    if not all(
        isinstance(item, dict)
        and isinstance(item.get("identity"), str)
        and item["identity"]
        for item in participants
    ):
        raise SFUControlError(
            "Invalid participant list"
        )

    return participants


def set_microphone(node, room_id, user_id, allowed):

    return rpc(
        node, room_id, "UpdateParticipant",
        {
            "identity": valid_identity(user_id),
            "permission": microphone_permission(allowed)
        }
    )


def remove_participant(node, room_id, user_id):

    return rpc(
        node, room_id, "RemoveParticipant",
        {"identity": valid_identity(user_id)}
    )


def required_action(
    *,
    eligible,
    seated,
    muted,
    publishing_allowed
):

    if not eligible:
        return "remove"

    if not seated or muted:

        if publishing_allowed:
            return "revoke"

    # Reconciliation must never open a microphone.
    return "none"
