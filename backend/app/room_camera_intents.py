"""Durable media operation recovery markers."""

from uuid import uuid4

from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError

from .db import SessionLocal
from .room_camera_models import RoomCameraMediaIntent
from .room_camera_sessions import CameraSessionError


def begin_intent(room_id, user_id, enabled):
    if type(enabled) is not bool:
        raise CameraSessionError("invalid_media_intent")

    attempt_id = uuid4().hex

    try:
        with SessionLocal() as session:
            session.add(
                RoomCameraMediaIntent(
                    room_id=str(room_id),
                    user_id=str(user_id),
                    attempt_id=attempt_id,
                    requested_enabled=enabled
                )
            )

            session.commit()

    except IntegrityError:
        raise CameraSessionError(
            "camera_recovery_pending"
        ) from None

    return attempt_id


def finish_intent(db, room_id, user_id, attempt_id):
    result = db.execute(
        delete(RoomCameraMediaIntent).where(
            RoomCameraMediaIntent.room_id == str(room_id),
            RoomCameraMediaIntent.user_id == str(user_id),
            RoomCameraMediaIntent.attempt_id == attempt_id
        )
    )

    if result.rowcount != 1:
        raise CameraSessionError(
            "camera_intent_mismatch"
        )


def pending_intent(db, room_id, user_id):
    return db.get(
        RoomCameraMediaIntent,
        (str(room_id), str(user_id)),
        populate_existing=True
    ) is not None


def recover_intent(db, room_id, user_id, attempt_id):
    from sqlalchemy import select
    from .room_models import Room
    from .room_camera_models import RoomCameraSlot
    from .room_sfu import load_cluster, route_room
    from .room_sfu_policy import disconnect_participant

    room = db.scalar(
        select(Room)
        .where(Room.id == room_id)
        .with_for_update(skip_locked=True)
    )

    if room is None and db.get(Room, room_id) is not None:
        return "busy"

    intent = db.scalar(
        select(RoomCameraMediaIntent)
        .where(
            RoomCameraMediaIntent.room_id == room_id,
            RoomCameraMediaIntent.user_id == user_id,
            RoomCameraMediaIntent.attempt_id == attempt_id
        )
        .with_for_update(skip_locked=True)
    )

    if intent is None:
        return "unchanged"

    node = route_room(room_id, load_cluster())

    result = disconnect_participant(
        node, room_id, user_id
    )

    if result != "disconnected":
        raise CameraSessionError(
            "camera_recovery_unconfirmed"
        )

    slot = db.scalar(
        select(RoomCameraSlot).where(
            RoomCameraSlot.room_id == room_id,
            RoomCameraSlot.user_id == user_id
        )
    )

    if slot is not None:
        slot.camera_enabled = False

    finish_intent(
        db, room_id, user_id, attempt_id
    )

    db.commit()

    return "recovered"


def sweep_intents(cursor=None):
    import logging
    from sqlalchemy import select

    with SessionLocal() as db:
        from sqlalchemy import tuple_

        model = RoomCameraMediaIntent

        query = select(
            model.room_id,
            model.user_id,
            model.attempt_id
        )

        if cursor is not None:
            query = query.where(
                tuple_(model.room_id, model.user_id) > cursor
            )

        rows = db.execute(
            query.order_by(
                model.room_id, model.user_id
            ).limit(4)
        ).all()

    recovered = 0

    for room_id, user_id, attempt_id in rows:
        try:
            with SessionLocal() as db:
                result = recover_intent(
                    db, room_id, user_id, attempt_id
                )

                if result == "recovered":
                    recovered += 1

        except Exception as exc:
            logging.warning(
                "CAMERA_INTENT_RETRY %s",
                type(exc).__name__
            )

    next_cursor = (
        (rows[-1][0], rows[-1][1])
        if len(rows) == 4 else None
    )

    return next_cursor, recovered
