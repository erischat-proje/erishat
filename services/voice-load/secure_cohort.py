"""Deterministic staging-only secure load cohort."""

import hashlib
import re
import uuid

SHARDS = "abcd"
ROOM_COUNTS = (13, 12, 12, 13)
MEMBERS_PER_ROOM = 20
MAX_SPEAKERS = 16


def route(room_id):
    return max(
        SHARDS,
        key=lambda shard: hashlib.sha256(
            f"lidya-voice-v1:{room_id}:{shard}".encode()
        ).digest()
    )


def build_cohort(run_id):
    if not re.fullmatch(
        r"[A-Za-z0-9_-]{8,64}", run_id
    ):
        raise ValueError("Invalid run identity")

    namespace = uuid.uuid5(
        uuid.NAMESPACE_URL,
        "lidya-staging-voice:" + run_id
    )

    rooms = []
    candidate = 0

    for shard, count in zip(SHARDS, ROOM_COUNTS):
        for _ in range(count):
            for attempt in range(10000):
                candidate += 1
                room_id = str(uuid.uuid5(
                    namespace, f"room:{candidate}"
                ))

                if route(room_id) == shard:
                    break
            else:
                raise RuntimeError("Routing exhausted")

            members = []

            for index in range(MEMBERS_PER_ROOM):
                members.append({
                    "id": str(uuid.uuid5(
                        namespace,
                        f"{room_id}:member:{index}"
                    )),
                    "index": index,
                    "seat": (
                        index + 1
                        if index < MAX_SPEAKERS
                        else None
                    )
                })

            rooms.append({
                "index": len(rooms),
                "id": room_id,
                "shard": shard,
                "members": members
            })

    return rooms
