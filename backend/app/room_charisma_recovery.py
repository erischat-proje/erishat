"""Bounded cleanup with the same room lock order as gifts."""

import asyncio
import logging

from sqlalchemy import select, or_

from . import room_charisma_service as ch
from .room_charisma_models import (
    RoomCharismaState,
)

log = logging.getLogger(__name__)


def recover_once(factory, limit=100, changed=None):
    now = ch._now()

    with factory() as db:
        ids = list(db.scalars(
            select(RoomCharismaState.room_id)
            .join(
                ch.rooms,
                ch.rooms.c.id
                == RoomCharismaState.room_id,
            )
            .where(
                or_(
                    RoomCharismaState.ends_at <= now,
                    ch.rooms.c.is_active.is_(False),
                )
            )
            .order_by(
                RoomCharismaState.starts_at,
                RoomCharismaState.room_id,
            )
            .limit(limit)
        ))

    processed = 0

    for room_id in ids:
        try:
            removed = False

            with factory.begin() as db:
                room = db.execute(
                    select(
                        ch.rooms.c.id,
                        ch.rooms.c.is_active,
                    )
                    .where(
                        ch.rooms.c.id == room_id
                    )
                    .with_for_update(
                        skip_locked=True
                    )
                ).one_or_none()

                if room is None:
                    continue

                before = db.get(
                    RoomCharismaState,
                    room_id,
                    populate_existing=True,
                )

                row = ch._active_state(
                    db, room_id, ch._now()
                )

                removed = before is not None and row is None

                if row is not None and not room.is_active:
                    ch._clear(db, row)
                    removed = True

                processed += 1

            if removed and changed is not None:
                changed.append(room_id)

        except Exception:
            log.exception(
                "Charisma recovery failed for room %s",
                room_id,
            )

    return processed


async def recovery_loop():
    from .db import SessionLocal

    while True:
        try:
            from .room_charisma_events import notify

            changed = []

            await asyncio.to_thread(
                recover_once,
                SessionLocal,
                changed=changed,
            )

            for room_id in changed:
                await notify(room_id)
        except Exception:
            log.exception(
                "Charisma recovery scan failed"
            )

        await asyncio.sleep(2)
