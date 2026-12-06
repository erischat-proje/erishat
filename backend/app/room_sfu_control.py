"""Restricted server-to-server LiveKit control."""

import hashlib
import hmac
import json
import os
import re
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


def valid_media_name(name):
    return (
        isinstance(name, str)
        and re.fullmatch(
            r"lidya-room-[a-f0-9]{64}", name
        ) is not None
    )


def admin_token(
    node, room_id, now=None, *,
    list_rooms=False, media_name=None
):

    now = int(time.time() if now is None else now)

    claims = {
        "iss": node.key,
        "sub": "lidya-voice-control",
        "nbf": now - 5,
        "exp": now + 30,
        "video": {
            "room": (
                media_name
                if media_name is not None
                else room_name(room_id)
            ),
            "roomAdmin": True,
            "roomJoin": False,
            "canPublish": False,
            "canSubscribe": False,
            "canPublishData": False
        }
    }

    if list_rooms:
        claims["video"].pop("room")
        claims["video"]["roomAdmin"] = False
        claims["video"]["roomList"] = True

    elif media_name is not None:
        if not valid_media_name(media_name):
            raise ValueError("Invalid media room")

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


def rpc(
    node, room_id, method, payload, *,
    media_name=None
):

    if method not in {
        "GetParticipant",
        "ListParticipants",
        "UpdateParticipant",
        "RemoveParticipant",
        "ListRooms"
    }:
        raise ValueError("Unsupported operation")

    body = dict(payload)

    if method == "ListRooms":

        if room_id is not None or media_name is not None or body:
            raise ValueError("Invalid discovery scope")

        token = admin_token(
            node, None, list_rooms=True
        )

    elif media_name is not None:

        if (
            room_id is not None
            or not valid_media_name(media_name)
            or method not in {
                "ListParticipants",
                "RemoveParticipant"
            }
        ):
            raise ValueError("Invalid cleanup scope")

        body["room"] = media_name

        token = admin_token(
            node, None,
            media_name=media_name
        )

    else:

        body["room"] = room_name(room_id)
        token = admin_token(node, room_id)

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
                "Bearer " + token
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

    return parse_participants(result)


def parse_participants(result):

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



def list_active_rooms(node):

    result = rpc(node, None, "ListRooms", {})

    rooms = result.get("rooms", [])

    if not isinstance(rooms, list):
        raise SFUControlError("Invalid room discovery")

    names = []

    for room in rooms:

        if not isinstance(room, dict):
            raise SFUControlError("Invalid room entry")

        name = room.get("name")

        if not valid_media_name(name):
            raise SFUControlError("Unknown room identity")

        names.append(name)

    return tuple(dict.fromkeys(names))


def remove_unknown_room_participants(node, media_name):

    result = {
        "checked": 0,
        "removed": 0,
        "revoked": 0,
        "errors": 0
    }

    try:
        participants = parse_participants(
            rpc(
                node, None, "ListParticipants", {},
                media_name=media_name
            )
        )

    except SFUParticipantMissing:
        return result

    for participant in participants:

        result["checked"] += 1

        try:
            rpc(
                node, None, "RemoveParticipant",
                {
                    "identity": valid_identity(
                        participant["identity"]
                    )
                },
                media_name=media_name
            )

            result["removed"] += 1

        except SFUParticipantMissing:
            pass

        except Exception:
            result["errors"] += 1

    return result
