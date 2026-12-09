"""Transactional, room-scoped Cinema playback storage."""

import time

from sqlalchemy import text

from .room_cinema_activation import (
    activation_epoch,
    enabled,
)

from .room_cinema_api import require_room
from .room_cinema_playback_auth import authorize_playback
from .room_cinema_models import RoomCinemaPlayback

from .room_cinema_playback import (
    PlaybackState,
    initial_state,
    snapshot,
    transition,
)


def require_epoch():
    epoch = activation_epoch()

    if not enabled() or epoch is None:
        raise ValueError(
            "cinema_activation_unavailable"
        )

    return epoch


def server_time(db):
    if db.get_bind().dialect.name == "postgresql":
        return float(db.scalar(text(
            "SELECT EXTRACT(EPOCH FROM clock_timestamp())"
        )))

    return time.time()


def load_state(db, room_id, epoch, now):
    row = db.get(
        RoomCinemaPlayback,
        room_id,
        populate_existing=True,
    )

    if row is None or row.activation_epoch != epoch:
        return row, initial_state(now)

    return row, PlaybackState(
        video_id=row.video_id,
        position=row.position,
        playing=row.playing,
        updated_at=row.updated_at,
        revision=row.revision,
        duration_seconds=row.duration_seconds,
    )


def read_playback(db, identifier, user):
    epoch = require_epoch()

    room = require_room(
        db, identifier, user
    )

    now = server_time(db)

    _, state = load_state(
        db, room.id, epoch, now
    )

    return {
        "room_id": room.id,
        "activation_epoch": epoch,
        **snapshot(state, now),
    }


def apply_playback(
    db,
    identifier,
    user,
    *,
    action,
    expected_epoch,
    expected_revision,
    video_id=None,
    position=None,
    duration_seconds=None,
    expected_controller=None,
):
    """Authorize and mutate inside one transaction.

    The caller owns commit and rollback.
    Production serialization uses the canonical
    PostgreSQL room lock in require_controller.
    """

    epoch = require_epoch()

    if expected_epoch != epoch:
        raise ValueError(
            "cinema_stale_activation"
        )

    room, controller = authorize_playback(
        db, identifier, user
    )

    if (
        expected_controller is not None
        and expected_controller != controller
    ):
        raise ValueError("cinema_stale_controller")

    now = server_time(db)

    row, current = load_state(
        db, room.id, epoch, now
    )

    result = transition(
        current,
        action=action,
        expected_revision=expected_revision,
        server_now=now,
        video_id=video_id,
        position=position,
        duration_seconds=duration_seconds,
    )

    if require_epoch() != epoch:
        raise ValueError(
            "cinema_stale_activation"
        )

    if row is None:
        row = RoomCinemaPlayback(
            room_id=room.id,
        )

        db.add(row)

    row.activation_epoch = epoch
    row.video_id = result.video_id
    row.duration_seconds = result.duration_seconds
    row.position = result.position
    row.playing = result.playing
    row.updated_at = result.updated_at
    row.revision = result.revision

    db.flush()

    return {
        "room_id": room.id,
        "activation_epoch": epoch,
        **snapshot(result, now),
    }
