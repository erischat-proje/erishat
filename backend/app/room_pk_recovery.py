"""Bounded, restart-safe PK deadline recovery; no wallet changes."""
import asyncio
import logging
import os
from sqlalchemy import select, and_, or_
from . import room_pk_service as pk
from .room_pk_models import RoomPKBattle as B

log = logging.getLogger(__name__)


def enabled():
    return any(os.getenv(key, '').lower() == 'true' for key in
               ('ROOM_PK_ENABLED', 'ROOM_PK_RECOVERY_ENABLED'))


def recover_once(factory, limit=100):
    now = pk._now()
    due = or_(and_(B.status == 'pending', B.invite_expires_at <= now),
              and_(B.status == 'running', B.ends_at <= now))
    with factory() as db:
        ids = list(db.scalars(select(B.room_id).where(due)
                              .order_by(B.created_at, B.id).limit(limit)))
    processed = 0
    for rid in ids:
        try:
            with factory.begin() as db:
                # Same lock order as gifts and invitations; skip busy rooms.
                locked = db.scalar(select(pk.rooms.c.id).where(pk.rooms.c.id == rid)
                                   .with_for_update(skip_locked=True))
                if locked is None:
                    continue
                pk._open(db, rid, pk._now())
                processed += 1
        except Exception:
            log.exception('PK deadline recovery pending for room %s', rid)
    return processed


async def recovery_loop():
    from .db import SessionLocal
    while True:
        try:
            if enabled():
                await asyncio.to_thread(recover_once, SessionLocal)
        except Exception:
            log.exception('PK recovery scan failed')
        await asyncio.sleep(3)
