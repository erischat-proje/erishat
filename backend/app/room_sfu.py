"""Secure server-side SFU routing and admission."""

import base64
import hashlib
import hmac
import json
import os
import time

from dataclasses import dataclass
from urllib.parse import urlsplit

SHARDS = tuple("abcdefgh")
FOUR_SHARDS = tuple("abcd")


def configured_shards(environ=None):

    env = os.environ if environ is None else environ

    value = env.get(
        "LIDYA_VOICE_SFU_SHARDS", "abcdefgh"
    )

    if value == "abcd":
        return FOUR_SHARDS

    if value == "abcdefgh":
        return SHARDS

    raise ValueError("Invalid SFU topology")
TOKEN_TTL = 45
MAX_COHORT_ROOMS = 50


def global_requested(environ=None):
    env = os.environ if environ is None else environ
    return env.get(
        "LIDYA_VOICE_GLOBAL_ENABLED"
    ) == "true"


def global_scope(environ=None):
    env = os.environ if environ is None else environ

    return (
        global_requested(env)
        and env.get("LIDYA_VOICE_COHORT_ENABLED") == "true"
        and env.get("LIDYA_VOICE_SFU_SHARDS") == "abcd"
    )


def valid_room_identity(room_id):
    return (
        isinstance(room_id, str)
        and 0 < len(room_id) <= 128
    )


def cohort_enabled(environ=None):

    env = os.environ if environ is None else environ

    return (
        env.get(
            "LIDYA_VOICE_COHORT_ENABLED"
        ) == "true"
    )



@dataclass(frozen=True)
class SFU:
    shard: str
    url: str
    key: str
    secret: str


def load_cluster(raw=None, *, environ=None):

    env = os.environ if environ is None else environ

    shards = configured_shards(env)

    if raw is None:
        raw = env["LIDYA_VOICE_SFU_CONFIG"]

    data = json.loads(raw)

    if not isinstance(data, dict) or set(data) != set(shards):
        raise ValueError("Invalid SFU cluster")

    nodes = {}

    for shard in shards:

        item = data[shard]

        if not isinstance(item, dict):
            raise ValueError("Invalid SFU node")

        url = item["url"]
        key = item["key"]
        secret = item["secret"]

        parsed = urlsplit(url)

        if (
            parsed.scheme != "wss"
            or not parsed.hostname
            or not parsed.hostname.endswith(".up.railway.app")
            or parsed.netloc != parsed.hostname
            or parsed.path not in ("", "/")
            or parsed.query
            or parsed.fragment
        ):
            raise ValueError("Invalid SFU endpoint")

        if (
            not isinstance(key, str)
            or len(key) < 8
            or not isinstance(secret, str)
            or len(secret) < 32
        ):
            raise ValueError("Invalid SFU credentials")

        nodes[shard] = SFU(shard, url, key, secret)

    if len({
        n.url.rstrip("/") for n in nodes.values()
    }) != len(shards):
        raise ValueError("Duplicate SFU endpoints")

    if len({n.secret for n in nodes.values()}) != len(shards):
        raise ValueError("SFU credentials must be isolated")

    return nodes


def route_room(room_id, nodes):

    if set(nodes) == set(FOUR_SHARDS):
        shards = FOUR_SHARDS

    elif set(nodes) == set(SHARDS):
        shards = SHARDS

    else:
        raise ValueError("Incomplete SFU cluster")

    if any(
        nodes[name].shard != name
        for name in shards
    ):
        raise ValueError("Invalid SFU identity")

    room_id = str(room_id)

    if not room_id or len(room_id) > 128:
        raise ValueError("Invalid room identity")

    shard = max(
        shards,
        key=lambda name: hashlib.sha256(
            f"lidya-voice-v1:{room_id}:{name}".encode()
        ).digest()
    )

    return nodes[shard]


def room_name(room_id):

    return "lidya-room-" + hashlib.sha256(
        str(room_id).encode()
    ).hexdigest()


def encode(value):

    return base64.urlsafe_b64encode(
        value
    ).rstrip(b"=").decode()


def listener_token(node, room_id, user_id, now=None):

    user_id = str(user_id)

    if not user_id or len(user_id) > 128:
        raise ValueError("Invalid participant identity")

    now = int(time.time() if now is None else now)

    header = {
        "alg": "HS256",
        "typ": "JWT"
    }

    claims = {
        "iss": node.key,
        "sub": user_id,
        "lidya_room_id": str(room_id),
        "nbf": now - 5,
        "exp": now + TOKEN_TTL,
        "video": {
            "room": room_name(room_id),
            "roomJoin": True,
            "canSubscribe": True,
            "canPublish": False,
            "canPublishData": False,
            "canUpdateOwnMetadata": False
        }
    }

    body = ".".join(
        encode(json.dumps(
            value, separators=(",", ":")
        ).encode())
        for value in (header, claims)
    )

    signature = hmac.new(
        node.secret.encode(),
        body.encode(),
        hashlib.sha256
    ).digest()

    return body + "." + encode(signature)


def pilot_allowed(room_id, user_id, environ=None):

    env = os.environ if environ is None else environ

    if env.get("LIDYA_VOICE_PILOT_ENABLED") != "true":
        return False

    if global_requested(env):
        return (
            global_scope(env)
            and env.get("LIDYA_VOICE_CLIENT_ENABLED") == "true"
            and valid_room_identity(room_id)
            and isinstance(user_id, (str, int))
            and not isinstance(user_id, bool)
            and 0 < len(str(user_id)) <= 128
        )

    rooms = {
        value.strip()
        for value in env.get(
            "LIDYA_VOICE_PILOT_ROOMS", ""
        ).split(",")
        if value.strip()
    }

    users = {
        value.strip()
        for value in env.get(
            "LIDYA_VOICE_PILOT_USERS", ""
        ).split(",")
        if value.strip()
    }

    if cohort_enabled(env):

        return (
            env.get(
                "LIDYA_VOICE_SFU_SHARDS"
            ) == "abcd"
            and 0 < len(rooms) <= MAX_COHORT_ROOMS
            and all(len(rid) <= 128 for rid in rooms)
            and str(room_id) in rooms
            and isinstance(user_id, (str, int))
            and 0 < len(str(user_id)) <= 128
        )

    return (
        bool(rooms)
        and bool(users)
        and str(room_id) in rooms
        and str(user_id) in users
    )
