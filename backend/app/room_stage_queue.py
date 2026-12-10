"""Stage artist queue. Caller holds canonical room lock."""

import time
from uuid import uuid4
from fastapi import HTTPException
from sqlalchemy import select, func

from .models import User
from .room_stage_models import RoomStageEntry, RoomStageMode
from .room_stage_mode import stage_mode_requested
from .room_stage_access import require_live_member
from .room_cinema_revocation import revision_snapshot

MAX_QUEUE = 50


def require_session(db, room, session_id):
    if not stage_mode_requested(db, room.id):
        raise HTTPException(409, "stage_not_active")

    mode = db.get(
        RoomStageMode,
        room.id,
        populate_existing=True
    )

    if mode.session_id != session_id:
        raise HTTPException(409, "stage_stale_session")

    return mode


def entry_view(entry):
    return {
        "id": entry.id,
        "user_id": entry.user_id,
        "status": entry.status,
        "created_at": entry.created_at
    }


def eligible(db, room, entry):
    target = db.get(
        User, entry.user_id,
        populate_existing=True
    )

    if target is None:
        return False

    try:
        member = require_live_member(db, room, target)
    except HTTPException as exc:
        if exc.status_code in (403, 404, 409, 410):
            return False
        raise

    return (
        member.id == entry.member_id
        and member.joined_at == entry.member_joined_at
        and entry.revocation_snapshot == revision_snapshot(
            db, room.id, entry.user_id
        )
    )


def apply(db, room, user, session_id):
    mode = require_session(db, room, session_id)

    snapshot = revision_snapshot(
        db, room.id, user.id
    )

    member = require_live_member(db, room, user)

    existing = db.scalar(
        select(RoomStageEntry).where(
            RoomStageEntry.room_id == room.id,
            RoomStageEntry.session_id == session_id,
            RoomStageEntry.user_id == user.id
        )
    )

    if existing is not None:
        if (
            existing.status in ("pending", "accepted")
            and eligible(db, room, existing)
        ):
            return entry_view(existing)

        raise HTTPException(409, "stage_already_applied")

    total = db.scalar(
        select(func.count(RoomStageEntry.id)).where(
            RoomStageEntry.room_id == room.id,
            RoomStageEntry.session_id == session_id
        )
    ) or 0

    if total >= MAX_QUEUE:
        raise HTTPException(409, "stage_queue_full")

    entry = RoomStageEntry(
        id=uuid4().hex,
        room_id=room.id,
        session_id=session_id,
        user_id=user.id,
        member_id=member.id,
        member_joined_at=member.joined_at,
        revocation_snapshot=snapshot,
        status="pending",
        created_at=int(time.time())
    )

    db.add(entry)
    mode.revision += 1
    db.flush()

    return entry_view(entry)


def decide(db, room, user, session_id, entry_id, accept):
    require_live_member(db, room, user)

    if room.owner_id != user.id:
        raise HTTPException(403, "stage_owner_required")

    mode = require_session(db, room, session_id)

    entry = db.get(
        RoomStageEntry, entry_id,
        populate_existing=True
    )

    if (
        entry is None
        or entry.room_id != room.id
        or entry.session_id != session_id
    ):
        raise HTTPException(404, "stage_entry_not_found")

    desired = "accepted" if accept else "rejected"

    if entry.status == desired:
        if accept and not eligible(db, room, entry):
            raise HTTPException(409, "stage_artist_unavailable")
        return entry_view(entry)

    if entry.status != "pending":
        raise HTTPException(409, "stage_invalid_transition")

    if accept and not eligible(db, room, entry):
        raise HTTPException(409, "stage_artist_unavailable")

    entry.status = desired
    mode.revision += 1

    db.flush()

    return entry_view(entry)


def queue_view(db, room, user, session_id):
    require_session(db, room, session_id)
    require_live_member(db, room, user)

    rows = db.scalars(
        select(RoomStageEntry)
        .where(
            RoomStageEntry.room_id == room.id,
            RoomStageEntry.session_id == session_id
        )
        .order_by(
            RoomStageEntry.created_at,
            RoomStageEntry.id
        )
        .limit(MAX_QUEUE)
    ).all()

    return [
        entry_view(row)
        for row in rows
        if (
            room.owner_id == user.id
            or row.user_id == user.id
            or (
                row.status == "accepted"
                and eligible(db, room, row)
            )
        )
    ]
