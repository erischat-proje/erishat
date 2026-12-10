"""Server-clock playback for approved finite audio sources."""

import re
import time

from fastapi import HTTPException

from .room_radio_access import require_live_member

from .room_radio_dj import (
    require_controller,
    require_session,
    role_view,
)

from .room_radio_queue import (
    validate_version,
    require_queue_head,
)

from .room_radio_playback_models import (
    RoomRadioPlayback,
)


MAX_DURATION_MS = 86400000

ACTIONS = (
    "start",
    "pause",
    "resume",
    "seek",
    "stop",
)


def server_now_ms():
    return time.time_ns() // 1000000


def validate_source(
    source_id, duration_ms, kind="finite"
):
    if (
        not isinstance(source_id, str)
        or not re.fullmatch(
            r"[A-Za-z0-9_-]{1,128}",
            source_id,
        )
    ):
        raise HTTPException(
            422, "radio_invalid_source"
        )

    if kind not in ("finite", "live"):
        raise HTTPException(
            422, "radio_invalid_source_kind"
        )

    if kind == "live":
        if duration_ms is not None:
            raise HTTPException(
                422, "radio_invalid_live_duration"
            )
        return

    if (
        type(duration_ms) is not int
        or not 1 <= duration_ms <= MAX_DURATION_MS
    ):
        raise HTTPException(
            422, "radio_invalid_duration"
        )


def effective_position(state, now_ms):
    if state.get("kind") == "live":
        return 0

    position = state["position_ms"]

    if state["state"] == "playing":
        position += max(
            0,
            now_ms - state["anchor_ms"],
        )

    return min(
        state["duration_ms"],
        max(0, position),
    )


def validate_position(value, duration_ms):
    if (
        type(value) is not int
        or not 0 <= value < duration_ms
    ):
        raise HTTPException(
            422, "radio_invalid_position"
        )


def transition(
    state,
    action,
    now_ms,
    *,
    source_id=None,
    duration_ms=None,
    position_ms=None,
    kind="finite",
):
    if action not in ACTIONS:
        raise HTTPException(
            422, "radio_invalid_playback_action"
        )

    if action == "stop":
        return None

    if action == "start":
        validate_source(
            source_id,
            duration_ms,
            kind,
        )

        if kind == "live":
            if position_ms is not None and (
                type(position_ms) is not int
                or position_ms != 0
            ):
                raise HTTPException(
                    422, "radio_live_position_denied"
                )

            return {
                "source_id": source_id,
                "kind": "live",
                "state": "playing",
                "duration_ms": None,
                "position_ms": 0,
                "anchor_ms": now_ms,
            }

        position = (
            0 if position_ms is None
            else position_ms
        )

        validate_position(
            position,
            duration_ms,
        )

        return {
            "source_id": source_id,
            "kind": "finite",
            "state": "playing",
            "duration_ms": duration_ms,
            "position_ms": position,
            "anchor_ms": now_ms,
        }

    if state is None:
        raise HTTPException(
            409, "radio_no_playback"
        )

    if state.get("kind") == "live":
        raise HTTPException(
            409, "radio_live_action_unsupported"
        )

    result = dict(state)

    position = effective_position(
        state, now_ms
    )

    if action == "pause":
        if state["state"] != "playing":
            raise HTTPException(
                409, "radio_invalid_transition"
            )

        result.update(
            state="paused",
            position_ms=position,
            anchor_ms=None,
        )

    elif action == "resume":
        if state["state"] != "paused":
            raise HTTPException(
                409, "radio_invalid_transition"
            )

        if position >= state["duration_ms"]:
            raise HTTPException(
                409, "radio_playback_ended"
            )

        result.update(
            state="playing",
            position_ms=position,
            anchor_ms=now_ms,
        )

    elif action == "seek":
        validate_position(
            position_ms,
            state["duration_ms"],
        )

        result.update(
            position_ms=position_ms,
            anchor_ms=(
                now_ms
                if state["state"] == "playing"
                else None
            ),
        )

    return result


def row_state(row):
    if row is None:
        return None

    return {
        "source_id": row.source_id,
        "kind": row.kind,
        "state": row.state,
        "duration_ms": row.duration_ms,
        "position_ms": row.position_ms,
        "anchor_ms": row.anchor_ms,
    }


def current_row(db, mode):
    row = db.get(
        RoomRadioPlayback,
        mode.room_id,
        populate_existing=True,
    )

    if (
        row is None
        or row.session_id != mode.session_id
    ):
        return None

    return row


def playback_view(state, now_ms):
    if state is None:
        return {
            "state": "idle",
            "server_time_ms": now_ms,
        }

    if state.get("kind") == "live":
        return {
            **state,
            "effective_position_ms": 0,
            "server_time_ms": now_ms,
        }

    position = effective_position(
        state, now_ms
    )

    return {
        **state,
        "state": (
            "ended"
            if position >= state["duration_ms"]
            else state["state"]
        ),
        "effective_position_ms": position,
        "server_time_ms": now_ms,
    }


def state_view(db, room, user):
    require_live_member(
        db, room, user
    )

    roles = role_view(
        db, room, user
    )

    mode = require_session(
        db, room,
        roles["session_id"],
    )

    row = current_row(db, mode)

    return {
        **roles,
        "playback": playback_view(
            row_state(row),
            server_now_ms(),
        ),
    }


def change_playback(
    db,
    identifier,
    user,
    session_id,
    expected_revision,
    action,
    *,
    source_id=None,
    position_ms=None,
    resolve_source=None,
    request_id=None,
):
    """Caller commits or rolls back the transaction.

    resolve_source must be a trusted server-side
    approved-catalog resolver, never client metadata.
    """

    room = require_controller(
        db, identifier, user, session_id
    )

    mode = require_session(
        db, room, session_id
    )

    validate_version(
        mode,
        session_id,
        expected_revision,
    )

    row = db.get(
        RoomRadioPlayback,
        room.id,
        populate_existing=True,
    )

    previous = (
        row_state(row)
        if row is not None
        and row.session_id == mode.session_id
        else None
    )

    duration_ms = None
    kind = "finite"

    if action == "start":
        if (
            not isinstance(source_id, str)
            or not re.fullmatch(
                r"[A-Za-z0-9_-]{1,128}",
                source_id,
            )
        ):
            raise HTTPException(
                422, "radio_invalid_source"
            )

        from .room_radio_catalog import (
            CatalogError,
            resolve_finite,
            resolve_live,
        )

        def approved_source(source_id):
            return (
                resolve_finite(source_id)
                or resolve_live(source_id)
            )

        resolver = (
            approved_source
            if resolve_source is None
            else resolve_source
        )

        try:
            source = resolver(source_id)
        except CatalogError:
            raise HTTPException(
                503, "radio_catalog_unavailable"
            )

        if (
            not isinstance(source, dict)
            or source.get("id") != source_id
            or source.get("approved") is not True
        ):
            raise HTTPException(
                404, "radio_source_unavailable"
            )

        duration_ms = source.get(
            "duration_ms"
        )

        kind = source.get("kind", "finite")

    dispatched = None

    if request_id is not None:
        if action != "start":
            raise HTTPException(
                422, "radio_unexpected_request"
            )

        dispatched = require_queue_head(
            db, mode, request_id, kind
        )

    now = server_now_ms()

    result = transition(
        previous,
        action,
        now,
        source_id=source_id,
        duration_ms=duration_ms,
        position_ms=position_ms,
        kind=kind,
    )

    if result is None:
        if row is not None:
            db.delete(row)

    else:
        if row is None:
            row = RoomRadioPlayback(
                room_id=room.id
            )
            db.add(row)

        row.session_id = mode.session_id

        for key, value in result.items():
            setattr(row, key, value)

    if dispatched is not None:
        dispatched.status = "played"
        dispatched.updated_at = now

    mode.revision += 1

    db.flush()

    return {
        "room_id": room.id,
        "session_id": mode.session_id,
        "revision": mode.revision,
        "playback": playback_view(
            result, now
        ),
    }
