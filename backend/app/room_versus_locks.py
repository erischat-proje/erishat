"""Deterministic transaction locking for invitation setup."""

from sqlalchemy import select

from .room_models import Room
from .room_versus_models import RoomVersusReservation
from .room_versus_policy import VersusError, validate_rooms


def lock_rooms(db, left, right, *, require_active=True, skip_locked=False):
    rooms = {}

    for rid in validate_rooms(left, right):
        row = db.execute(
            select(
                Room.id,
                Room.owner_id,
                Room.is_active,
                Room.seat_count,
            )
            .where(Room.id == rid)
            .with_for_update(skip_locked=skip_locked)
        ).one_or_none()

        if row is None:
            if skip_locked:
                raise VersusError("room_lock_unavailable")
            raise VersusError("room_not_found")

        if require_active and not row.is_active:
            raise VersusError("room_inactive")

        if require_active and row.seat_count not in (12, 16):
            raise VersusError("invalid_room_capacity")

        rooms[rid] = row

    return rooms


def require_available(db, room_ids):
    for rid in sorted(set(room_ids)):
        reservation = db.get(
            RoomVersusReservation,
            rid,
            populate_existing=True,
        )

        if reservation is not None:
            raise VersusError("room_versus_busy")
