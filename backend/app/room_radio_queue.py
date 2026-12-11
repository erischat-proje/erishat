"""Free song requests with transactional queue ordering."""

import time
import re
import unicodedata

from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select, func

from .room_radio_access import require_room

from .room_radio_dj import (
    require_session,
    current_dj,
    role_view,
)

from .room_radio_queue_models import RoomRadioRequest


ACTIVE_STATUSES = ("pending", "queued")

MAX_ROOM_ACTIVE = 50
MAX_USER_ACTIVE = 3
MAX_ROOM_TOTAL = 250
MAX_USER_TOTAL = 20


def clean_text(value, required=True):
    if not isinstance(value, str):
        raise HTTPException(
            422, "radio_invalid_song_text"
        )

    value = value.strip()

    if (
        (required and not value)
        or len(value) > 128
        or any(
            unicodedata.category(c) in ("Cc", "Cs")
            for c in value
        )
    ):
        raise HTTPException(
            422, "radio_invalid_song_text"
        )

    return value


def validate_version(
    mode, session_id, expected_revision
):
    if (
        not isinstance(session_id, str)
        or not session_id
        or mode.session_id != session_id
    ):
        raise HTTPException(
            409, "radio_stale_session"
        )

    if (
        type(expected_revision) is not int
        or mode.revision != expected_revision
    ):
        raise HTTPException(
            409, "radio_stale_revision"
        )


def validate_limits(
    room_active,
    user_active,
    room_total,
    user_total,
):
    if (
        room_active >= MAX_ROOM_ACTIVE
        or room_total >= MAX_ROOM_TOTAL
    ):
        raise HTTPException(
            409, "radio_queue_full"
        )

    if (
        user_active >= MAX_USER_ACTIVE
        or user_total >= MAX_USER_TOTAL
    ):
        raise HTTPException(
            429, "radio_request_limit"
        )


def next_status(
    status,
    action,
    is_controller,
    is_requester,
):
    if action not in (
        "approve", "reject", "cancel"
    ):
        raise HTTPException(
            422, "radio_invalid_queue_action"
        )

    if action in ("approve", "reject"):
        if not is_controller:
            raise HTTPException(
                403, "radio_controller_required"
            )

        if status != "pending":
            raise HTTPException(
                409, "radio_invalid_transition"
            )

        return (
            "queued"
            if action == "approve"
            else "rejected"
        )

    if not is_controller:
        if not is_requester or status != "pending":
            raise HTTPException(
                403, "radio_queue_access_denied"
            )

    if status not in ACTIVE_STATUSES:
        raise HTTPException(
            409, "radio_invalid_transition"
        )

    return "cancelled"


def request_view(row, viewer_id):
    return {
        "id": row.id,
        "title": row.title,
        "artist": row.artist,
        "status": row.status,
        "queue_order": row.queue_order,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
        "is_mine": row.user_id == viewer_id,
    }


def request_song(
    db, identifier, user,
    session_id, expected_revision,
    title, artist="",
):
    room = require_room(
        db, identifier, user, lock=True
    )

    mode = require_session(
        db, room, session_id
    )

    validate_version(
        mode, session_id, expected_revision
    )

    title = clean_text(title)
    artist = clean_text(artist, required=False)

    R = RoomRadioRequest

    scope = (
        R.room_id == room.id,
        R.session_id == mode.session_id,
    )

    def count(*filters):
        return int(
            db.scalar(
                select(func.count())
                .select_from(R)
                .where(*scope, *filters)
            ) or 0
        )

    active = R.status.in_(ACTIVE_STATUSES)

    validate_limits(
        room_active=count(active),
        user_active=count(
            active, R.user_id == user.id
        ),
        room_total=count(),
        user_total=count(
            R.user_id == user.id
        ),
    )

    now = int(time.time() * 1000)

    row = R(
        id=uuid4().hex,
        room_id=room.id,
        session_id=mode.session_id,
        user_id=user.id,
        title=title,
        artist=artist,
        status="pending",
        created_at=now,
        updated_at=now,
    )

    db.add(row)
    mode.revision += 1
    db.flush()

    return {
        "revision": mode.revision,
        "session_id": mode.session_id,
        "request": request_view(row, user.id),
    }


def change_request(
    db, identifier, user,
    session_id, expected_revision,
    request_id, action,
):
    room = require_room(
        db, identifier, user, lock=True
    )

    mode = require_session(
        db, room, session_id
    )

    validate_version(
        mode, session_id, expected_revision
    )

    row = db.get(
        RoomRadioRequest,
        request_id,
        populate_existing=True,
    )

    if (
        row is None
        or row.room_id != room.id
        or row.session_id != mode.session_id
    ):
        raise HTTPException(
            404, "radio_request_not_found"
        )

    controller = (
        user.id == room.owner_id
        or current_dj(db, room) == user.id
    )

    status = next_status(
        row.status,
        action,
        controller,
        row.user_id == user.id,
    )

    row.status = status
    mode.revision += 1

    if status == "queued":
        row.queue_order = mode.revision

    row.updated_at = int(time.time() * 1000)

    db.flush()

    return {
        "revision": mode.revision,
        "session_id": mode.session_id,
        "request": request_view(row, user.id),
    }


def validate_queue_dispatch(
    mode, row, request_id, kind
):
    if (
        not isinstance(request_id, str)
        or not re.fullmatch(
            r"[a-f0-9]{32}", request_id
        )
    ):
        raise HTTPException(
            422, "radio_invalid_request_id"
        )

    if kind != "finite":
        raise HTTPException(
            422, "radio_request_requires_music"
        )

    if (
        row is None
        or row.id != request_id
        or row.room_id != mode.room_id
        or row.session_id != mode.session_id
        or row.status != "queued"
    ):
        raise HTTPException(
            409, "radio_queue_head_changed"
        )

    return row


def require_queue_head(
    db, mode, request_id, kind
):
    # Caller holds the canonical room lock.
    R = RoomRadioRequest

    row = db.scalar(
        select(R)
        .where(
            R.room_id == mode.room_id,
            R.session_id == mode.session_id,
            R.status == "queued",
        )
        .order_by(R.queue_order.asc())
        .limit(1)
        .with_for_update()
        .execution_options(
            populate_existing=True
        )
    )

    return validate_queue_dispatch(
        mode, row, request_id, kind
    )


def queue_view(db, room, user):
    roles = role_view(db, room, user)

    R = RoomRadioRequest

    scope = (
        R.room_id == room.id,
        R.session_id == roles["session_id"],
    )

    queued = db.scalars(
        select(R)
        .where(
            *scope,
            R.status == "queued",
        )
        .order_by(R.queue_order.asc())
        .limit(MAX_ROOM_ACTIVE)
    ).all()

    pending_query = select(R).where(
        *scope,
        R.status == "pending",
    )

    if not roles["can_control"]:
        pending_query = pending_query.where(
            R.user_id == user.id
        )

    pending = db.scalars(
        pending_query
        .order_by(R.created_at.asc(), R.id.asc())
        .limit(MAX_ROOM_ACTIVE)
    ).all()

    return {
        **roles,
        "queue": [
            request_view(row, user.id)
            for row in queued
        ],
        "pending": [
            request_view(row, user.id)
            for row in pending
        ],
    }
