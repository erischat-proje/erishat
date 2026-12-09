"""Camera departure cleanup under canonical room lock."""

from datetime import datetime, timezone
from sqlalchemy import update, or_

from .room_camera_flags import enabled
from .room_camera_models import (
    RoomCameraSettings,
    RoomCameraRequest
)
from .room_camera_sessions import slots
from .room_camera_publish import revoke_camera


def cleanup_departure(db, room, user_id, *, force=False):
    if not room or (not force and not enabled(db)):
        return 0

    config = db.get(RoomCameraSettings, room.id)

    if not config:
        return 0

    host_left = user_id == room.owner_id

    removing = [
        row for row in slots(db, room)
        if host_left or row.user_id == user_id
    ]

    if removing:
        from .room_sfu import load_cluster, route_room

        node = route_room(room.id, load_cluster())

        for row in removing:
            revoke_camera(db, room, node, row)

        for row in removing:
            db.delete(row)

    query = update(RoomCameraRequest).where(
        RoomCameraRequest.room_id == room.id,
        RoomCameraRequest.status == "pending"
    )

    if not host_left:
        query = query.where(
            or_(
                RoomCameraRequest.requester_id == user_id,
                RoomCameraRequest.recipient_id == user_id
            )
        )

    db.execute(
        query.values(
            status="cancelled",
            decided_at=datetime.now(timezone.utc)
        )
        .execution_options(synchronize_session="fetch")
    )

    db.flush()
    return len(removing)


def cleanup_stale_slots(db, room):
    from fastapi import HTTPException
    from .models import User
    from .room_camera_api import (
        require_live_member,
        require_pair
    )

    if not room:
        return 0

    import os

    if (not enabled(db) or
            os.getenv("ROOM_CAMERA_MEDIA_ENABLED") != "true"):
        return cleanup_departure(
            db, room, room.owner_id, force=True
        )

    occupied = slots(db, room)

    if not occupied:
        return 0

    host = next(
        (row for row in occupied if row.slot_number == 0),
        None
    )

    def active(user_id):
        if not room.is_active:
            return False

        user = db.get(
            User, user_id,
            populate_existing=True
        )

        if user is None:
            return False

        try:
            require_live_member(db, room, user)

            if user_id != room.owner_id:
                require_pair(
                    db, room,
                    room.owner_id, user_id
                )

            return True

        except HTTPException as exc:
            if exc.status_code in (403, 404, 410):
                return False

            raise

    if (
        host is None
        or host.user_id != room.owner_id
        or not active(room.owner_id)
    ):
        return cleanup_departure(
            db, room, room.owner_id
        )

    removed = 0

    for row in occupied:
        if row.slot_number == 0:
            continue

        if not active(row.user_id):
            removed += cleanup_departure(
                db, room, row.user_id
            )

    return removed


def sweep_camera_slots(cursor=None):
    import logging

    from sqlalchemy import select
    from .db import SessionLocal
    from .room_models import Room
    from .room_camera_models import RoomCameraSlot

    limit = 4

    counts = {
        "checked": 0,
        "removed": 0,
        "errors": 0
    }

    with SessionLocal() as db:
        query = select(
            RoomCameraSlot.room_id
        ).distinct()

        if cursor is not None:
            query = query.where(
                RoomCameraSlot.room_id > cursor
            )

        ids = list(db.scalars(
            query.order_by(
                RoomCameraSlot.room_id
            ).limit(limit)
        ))

    for room_id in ids:
        try:
            with SessionLocal() as db:
                room = db.scalar(
                    select(Room)
                    .where(Room.id == room_id)
                    .with_for_update(skip_locked=True)
                )

                if room is None:
                    continue

                counts["checked"] += 1

                removed = cleanup_stale_slots(
                    db, room
                )

                db.commit()

                counts["removed"] += removed

        except Exception as exc:
            counts["errors"] += 1

            logging.warning(
                "CAMERA_SLOT_CLEANUP_RETRY %s",
                type(exc).__name__
            )

    next_cursor = (
        ids[-1] if len(ids) == limit else None
    )

    return next_cursor, counts


def leader_sweep(cursor):
    from sqlalchemy import text
    from .db import engine

    with engine.begin() as leader:
        acquired = leader.scalar(
            text(
                "SELECT pg_try_advisory_xact_lock(:id)"
            ),
            {"id": 72406141}
        )

        if acquired is not True:
            return cursor, None

        from .room_camera_intents import sweep_intents

        slot_cursor, intent_cursor = cursor or (None, None)

        next_intent, recovered = sweep_intents(intent_cursor)

        next_cursor, counts = sweep_camera_slots(slot_cursor)

        counts["recovered"] = recovered

        return (next_cursor, next_intent), counts


async def recovery_loop():
    import asyncio
    import logging

    cursor = None

    while True:
        try:
            cursor, counts = await asyncio.to_thread(
                leader_sweep, cursor
            )

            if counts and (
                counts["removed"] or counts["errors"] or counts.get("recovered")
            ):
                logging.info(
                    "CAMERA_RECOVERY %s", counts
                )

        except Exception as exc:
            logging.warning(
                "CAMERA_RECOVERY_RETRY %s",
                type(exc).__name__
            )

        await asyncio.sleep(5)
