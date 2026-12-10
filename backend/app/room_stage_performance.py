"""Stage performance lifecycle under canonical room lock."""

import time

from fastapi import HTTPException
from sqlalchemy import select

from .room_stage_models import RoomStageEntry
from .room_stage_queue import require_session, eligible
from .room_stage_access import require_live_member


def current_performer(db, room, session_id):
    return db.scalar(
        select(RoomStageEntry)
        .where(
            RoomStageEntry.room_id == room.id,
            RoomStageEntry.session_id == session_id,
            RoomStageEntry.status == "performing"
        )
        .execution_options(populate_existing=True)
    )


def performance_view(entry, now=None):
    if entry is None:
        return None

    now = int(time.time()) if now is None else now

    remaining = 0

    if (
        entry.status == "performing"
        and entry.deadline_at is not None
    ):
        remaining = max(
            0, entry.deadline_at - now
        )

    return {
        "entry_id": entry.id,
        "user_id": entry.user_id,
        "status": entry.status,
        "started_at": entry.started_at,
        "deadline_at": entry.deadline_at,
        "ended_at": entry.ended_at,
        "server_time": now,
        "remaining_seconds": remaining
    }


def reconcile(db, room, session_id):
    mode = require_session(db, room, session_id)

    entry = current_performer(
        db, room, session_id
    )

    if entry is None:
        return None

    now = int(time.time())

    if not eligible(db, room, entry):
        entry.status = "cancelled"

    elif (
        entry.deadline_at is None
        or entry.deadline_at <= now
    ):
        entry.status = "completed"

    else:
        return performance_view(entry, now)

    entry.ended_at = (
        min(now, entry.deadline_at)
        if entry.status == "completed"
        and entry.deadline_at is not None
        else now
    )
    mode.revision += 1

    db.flush()

    return performance_view(entry, now)


def start_next(db, room, actor, session_id):
    require_live_member(db, room, actor)

    if actor.id != room.owner_id:
        raise HTTPException(
            403, "stage_owner_required"
        )

    mode = require_session(db, room, session_id)

    reconcile(db, room, session_id)

    if current_performer(db, room, session_id):
        raise HTTPException(
            409, "stage_performance_active"
        )

    rows = db.scalars(
        select(RoomStageEntry)
        .where(
            RoomStageEntry.room_id == room.id,
            RoomStageEntry.session_id == session_id,
            RoomStageEntry.status == "accepted"
        )
        .order_by(
            RoomStageEntry.created_at,
            RoomStageEntry.id
        )
        .limit(50)
    ).all()

    now = int(time.time())

    for entry in rows:

        if not eligible(db, room, entry):
            entry.status = "cancelled"
            entry.ended_at = now
            mode.revision += 1
            continue

        entry.status = "performing"
        entry.started_at = now
        entry.deadline_at = (
            now + mode.duration_seconds
        )
        entry.ended_at = None

        mode.revision += 1

        db.flush()

        return performance_view(entry, now)

    db.flush()

    return None


def finish(db, room, actor,
           session_id, entry_id):

    require_live_member(db, room, actor)

    mode = require_session(db, room, session_id)

    entry = db.get(
        RoomStageEntry,
        entry_id,
        populate_existing=True
    )

    if (
        entry is None
        or entry.room_id != room.id
        or entry.session_id != session_id
    ):
        raise HTTPException(
            404, "stage_entry_not_found"
        )

    if actor.id not in (
        room.owner_id, entry.user_id
    ):
        raise HTTPException(
            403, "stage_access_denied"
        )

    if entry.status == "completed":
        return performance_view(entry)

    if entry.status != "performing":
        raise HTTPException(
            409, "stage_invalid_transition"
        )

    if eligible(db, room, entry):
        entry.status = "completed"
    else:
        entry.status = "cancelled"

    now = int(time.time())

    entry.ended_at = (
        min(now, entry.deadline_at)
        if entry.status == "completed"
        and entry.deadline_at is not None
        else now
    )

    mode.revision += 1

    db.flush()

    return performance_view(entry)


def state_view(db, room, user, session_id):
    require_live_member(db, room, user)
    require_session(db, room, session_id)

    entry = current_performer(
        db, room, session_id
    )

    if entry and not eligible(db, room, entry):
        return None

    return performance_view(entry)
