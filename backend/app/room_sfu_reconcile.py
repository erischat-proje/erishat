"""Bounded, revoke-only SFU pilot reconciliation."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
import logging
import os

from .room_sfu import (
    load_cluster, route_room, pilot_allowed,
    cohort_enabled, MAX_COHORT_ROOMS,
    global_requested, global_scope,
    valid_room_identity, room_name
)

from . import room_sfu_control as control
from . import room_sfu_policy as policy

logger = logging.getLogger(__name__)

INTERVAL = 5
MAX_PILOT_ROOMS = 5
LEADER_LOCK = 72406104


def configured_rooms(environ=None):

    env = os.environ if environ is None else environ

    if (
        env.get(
            "LIDYA_VOICE_RECONCILE_ENABLED"
        ) != "true"
        or env.get(
            "LIDYA_VOICE_LIFECYCLE_ENABLED"
        ) != "true"
    ):
        return ()

    rooms = tuple(sorted({
        item.strip()
        for item in env.get(
            "LIDYA_VOICE_PILOT_ROOMS", ""
        ).split(",")
        if item.strip()
    }))

    limit = MAX_PILOT_ROOMS

    if cohort_enabled(env):

        if env.get(
            "LIDYA_VOICE_SFU_SHARDS"
        ) != "abcd":
            return ()

        limit = MAX_COHORT_ROOMS

    if (
        len(rooms) > limit
        or any(len(room) > 128 for room in rooms)
    ):
        return ()

    return rooms


def dynamic_reconciliation(environ=None):

    env = os.environ if environ is None else environ

    return (
        global_scope(env)
        and env.get(
            "LIDYA_VOICE_RECONCILE_ENABLED"
        ) == "true"
        and env.get(
            "LIDYA_VOICE_LIFECYCLE_ENABLED"
        ) == "true"
    )


def reconciliation_enabled(environ=None):

    if global_requested(environ):
        return dynamic_reconciliation(environ)

    return bool(configured_rooms(environ))


def reconciliation_configured(
    room_id, environ=None
):

    if global_requested(environ):
        return (
            dynamic_reconciliation(environ)
            and valid_room_identity(room_id)
        )

    return str(room_id) in configured_rooms(
        environ
    )


def required_action(
    *, eligible, seated, muted,
    participant, mic_enabled=True
):

    if not eligible:
        return "remove"

    if (
        seated
        and not muted
        and mic_enabled
    ):
        return "none"

    permission = participant.get(
        "permission"
    )

    if not isinstance(permission, dict):
        return "revoke"

    publishing = permission.get(
        "canPublish",
        permission.get("can_publish")
    )

    if (
        publishing is not False
        or participant.get("tracks")
    ):
        return "revoke"

    return "none"


def apply_action(
    node, room_id, user_id, action
):

    if action == "remove":

        return policy.disconnect_participant(
            node, room_id, user_id
        )

    if action == "revoke":

        return policy.revoke_microphone(
            node, room_id, user_id
        )

    if action == "none":
        return "unchanged"

    raise ValueError(
        "Unsupported reconciliation action"
    )



def needs_media_check(participant):
    permission = participant.get("permission") or {}

    if not isinstance(permission, dict):
        return True

    sources = permission.get(
        "canPublishSources",
        permission.get("can_publish_sources", [])
    )

    if not isinstance(sources, list):
        return True

    if any(x not in ("MICROPHONE", 2) for x in sources):
        return True

    tracks = participant.get("tracks", [])

    if not isinstance(tracks, list):
        return True

    return any(
        not isinstance(track, dict)
        or track.get("source") not in ("MICROPHONE", 2)
        for track in tracks
    )


def reconcile_participant(
    node, room_id, participant
):

    from fastapi import HTTPException
    from sqlalchemy import select

    from .db import SessionLocal
    from .models import User
    from .room_models import Room, RoomSeat
    from .room_routes import require_sfu_member

    user_id = control.valid_identity(
        participant["identity"]
    )

    with SessionLocal() as db:

        room = db.scalar(
            select(Room).where(
                Room.id == room_id
            ).with_for_update()
        )

        user = db.get(User, user_id)

        eligible = pilot_allowed(
            room_id, user_id
        )

        if eligible:

            try:

                require_sfu_member(
                    db, room, user
                )

            except HTTPException as exc:

                if exc.status_code not in (
                    403, 404, 410
                ):
                    raise

                eligible = False

        seat = None

        if eligible:

            seat = db.scalar(
                select(RoomSeat).where(
                    RoomSeat.room_id == room_id,
                    RoomSeat.user_id == user_id
                ).with_for_update()
            )

        from .room_camera_reconcile import reconcile_media
        from .room_camera_flags import enabled as camera_enabled
        from .room_camera_models import RoomCameraSettings

        from .room_stage_microphone import restrict_seat

        seated = bool(seat and not seat.locked)

        if eligible:
            seated = restrict_seat(
                db, room, user_id, seated
            )

        camera_room = False

        if eligible and camera_enabled(db):
            config = db.get(RoomCameraSettings, room_id)
            camera_room = bool(config and config.enabled)

        if eligible and (
            camera_room or needs_media_check(participant)
        ):
            return reconcile_media(
                db, room, node, user_id,
                seated=seated,
                muted=bool(seat is None or seat.muted),
                mic_enabled=(
                    os.getenv("LIDYA_VOICE_MIC_CONTROL_ENABLED")
                    == "true"
                )
            )

        action = required_action(
            eligible=eligible,
            seated=seated,
            muted=bool(
                seat is None or seat.muted
            ),
            participant=participant,
            mic_enabled=(
                os.getenv(
                    "LIDYA_VOICE_MIC_CONTROL_ENABLED"
                ) == "true"
            )
        )

        return apply_action(
            node, room_id, user_id, action
        )


def cohort_room_snapshot(room_id, participants):

    from .db import SessionLocal
    from .room_models import Room
    from .room_routes import sfu_member_states

    ids = tuple(dict.fromkeys(
        participant["identity"]
        for participant in participants
        if 0 < len(participant["identity"]) <= 128
    ))

    states = {}

    with SessionLocal() as db:

        room = db.get(Room, room_id)

        if room is None:
            return states

        from .room_camera_microphone import (
            camera_mic_mode
        )

        from .room_stage_mode import stage_mode_requested

        if (
            camera_mic_mode(db, room)
            or stage_mode_requested(db, room.id)
        ):
            return states

        for offset in range(0, len(ids), 128):

            states.update(
                sfu_member_states(
                    db, room,
                    ids[offset:offset + 128]
                )
            )

    return states


def scan_room(node, room_id):

    counts = {
        "checked": 0,
        "revoked": 0,
        "removed": 0,
        "errors": 0
    }

    try:

        participants = control.list_participants(
            node, room_id
        )

    except control.SFUParticipantMissing:

        return counts

    snapshot = None

    if participants and cohort_enabled():

        snapshot = cohort_room_snapshot(
            room_id, participants
        )

    for participant in participants:

        counts["checked"] += 1

        try:

            if snapshot is not None:

                uid = control.valid_identity(
                    participant["identity"]
                )

                state = snapshot.get(uid)

                if state is not None:

                    seated, muted = state

                    action = required_action(
                        eligible=pilot_allowed(
                            room_id, uid
                        ),
                        seated=seated,
                        muted=muted,
                        participant=participant,
                        mic_enabled=(
                            os.getenv(
                                "LIDYA_VOICE_MIC_CONTROL_ENABLED"
                            ) == "true"
                        )
                    )

                    if (
                        action == "none"
                        and not needs_media_check(participant)
                    ):
                        continue

            result = reconcile_participant(
                node, room_id, participant
            )

            if result == "disconnected":
                counts["removed"] += 1

            elif result == "revoked":
                counts["revoked"] += 1

        except Exception:

            counts["errors"] += 1

    return counts


def dynamic_jobs(nodes, discovered, room_ids):

    wanted = {
        name
        for names in discovered.values()
        for name in names
    }

    identities = {}

    for rid in room_ids:

        name = room_name(rid)

        if name in wanted:
            identities[name] = rid

    jobs = []

    for shard, names in discovered.items():

        node = nodes[shard]

        for name in names:

            rid = identities.get(name)

            if (
                rid is not None
                and route_room(rid, nodes).shard != shard
            ):
                rid = None

            jobs.append((node, name, rid))

    return jobs


def discover_dynamic_jobs(nodes):

    from sqlalchemy import select
    from .db import SessionLocal
    from .room_models import Room

    discovered = {}
    errors = 0

    def discover(node):
        try:
            return (
                node.shard,
                control.list_active_rooms(node),
                False
            )
        except Exception:
            return node.shard, (), True

    with ThreadPoolExecutor(max_workers=4) as pool:

        for shard, names, failed in pool.map(
            discover, nodes.values()
        ):
            discovered[shard] = names
            errors += int(failed)

    if not any(discovered.values()):
        return [], errors

    # Only resolve existing application room identities.
    # No SFU connections are created for database rooms.

    with SessionLocal() as db:

        room_ids = db.scalars(
            select(Room.id).execution_options(
                yield_per=1000
            )
        )

        jobs = dynamic_jobs(
            nodes, discovered, room_ids
        )

    return jobs, errors


def scan_dynamic_job(job):

    node, media_name, room_id = job

    try:

        if room_id is None:
            return control.remove_unknown_room_participants(
                node, media_name
            )

        return scan_room(node, room_id)

    except Exception:

        return {
            "checked": 0,
            "removed": 0,
            "revoked": 0,
            "errors": 1
        }


def sweep():

    from sqlalchemy import text
    from .db import engine

    rooms = configured_rooms()

    if not reconciliation_enabled():
        return None

    if engine.dialect.name != "postgresql":
        raise RuntimeError(
            "PostgreSQL required"
        )

    counts = {
        "checked": 0,
        "revoked": 0,
        "removed": 0,
        "errors": 0
    }

    with engine.begin() as leader:

        acquired = leader.scalar(
            text(
                "SELECT pg_try_advisory_xact_lock(:id)"
            ),
            {"id": LEADER_LOCK}
        )

        if acquired is not True:
            return None

        nodes = load_cluster()

        def scan(room_id):

            try:

                node = route_room(
                    room_id, nodes
                )

                return scan_room(
                    node, room_id
                )

            except Exception:

                return {
                    "checked": 0,
                    "revoked": 0,
                    "removed": 0,
                    "errors": 1
                }

        if dynamic_reconciliation():

            jobs, errors = discover_dynamic_jobs(nodes)

            counts["errors"] += errors

            with ThreadPoolExecutor(
                max_workers=8
            ) as pool:

                for result in pool.map(
                    scan_dynamic_job, jobs
                ):

                    for key in counts:
                        counts[key] += result[key]

        elif cohort_enabled():

            with ThreadPoolExecutor(
                max_workers=4
            ) as pool:

                for result in pool.map(
                    scan, rooms
                ):

                    for key in counts:
                        counts[key] += result[key]

        else:

            for room_id in rooms:

                result = scan(room_id)

                for key in counts:
                    counts[key] += result[key]

    return counts


async def reconciliation_loop():

    logger.info(
        "VOICE_SFU_RECONCILE_STARTED"
    )

    while True:

        try:

            result = await asyncio.to_thread(
                sweep
            )

            if result is not None:

                logger.info(
                    "VOICE_SFU_RECONCILE %s",
                    result
                )

        except Exception as exc:

            logger.warning(
                "VOICE_SFU_RECONCILE_RETRY %s",
                type(exc).__name__
            )

        await asyncio.sleep(INTERVAL)
