"""Recover expired and inactive room battles."""

import asyncio
import logging

from sqlalchemy import select, and_, or_
from sqlalchemy.orm import aliased

from .room_models import Room
from .room_versus_models import RoomVersusBattle
from .room_versus_policy import VersusError
from . import room_versus_service as v

log = logging.getLogger(__name__)


def recover_once(factory, limit=100, changed=None):
    at = v.now()

    left = aliased(Room)
    right = aliased(Room)

    battle = RoomVersusBattle

    with factory() as db:
        ids = list(db.scalars(
            select(battle.id)
            .join(left, left.id == battle.left_room_id)
            .join(right, right.id == battle.right_room_id)
            .where(
                battle.status.in_(("pending", "running")),
                or_(
                    and_(
                        battle.status == "pending",
                        battle.invite_expires_at <= at,
                    ),
                    and_(
                        battle.status == "running",
                        battle.ends_at <= at,
                    ),
                    left.is_active.is_(False),
                    right.is_active.is_(False),
                ),
            )
            .order_by(battle.created_at, battle.id)
            .limit(limit)
        ))

    processed = 0

    for bid in ids:
        try:
            with factory.begin() as db:
                row = v.settle(
                    db, bid, skip_locked=True
                )

                terminal = row.status not in (
                    "pending", "running"
                )

                room_ids = (
                    row.left_room_id,
                    row.right_room_id,
                )

            if terminal:
                processed += 1

                if changed is not None:
                    changed.update(room_ids)

        except VersusError as exc:
            if str(exc) not in (
                "room_lock_unavailable",
                "battle_not_found",
            ):
                log.exception("Versus recovery rejected")

        except Exception:
            log.exception("Versus recovery failed")

    return processed


async def recovery_loop():
    from .db import SessionLocal

    while True:
        try:
            from .room_versus_events import notify_rooms

            changed = set()

            await asyncio.to_thread(
                recover_once, SessionLocal,
                changed=changed,
            )

            if changed:
                await notify_rooms(*changed)

        except Exception:
            log.exception("Versus recovery scan failed")

        await asyncio.sleep(2)
