"""Read-only Stage gift statistics from canonical gift events."""

import time
from datetime import datetime, timezone

from sqlalchemy import select, func

from .room_models import RoomGiftEvent


def gift_summary(db, entry, now=None):

    empty = {
        "gift_event_count": 0,
        "gift_quantity": 0,
        "gift_total": 0,
        "gift_sender_count": 0
    }

    if entry.status not in (
        "performing", "completed"
    ):
        return empty

    if (
        entry.started_at is None
        or entry.deadline_at is None
    ):
        return empty

    now = int(time.time()) if now is None else now

    start = entry.started_at
    stop = min(now, entry.deadline_at)

    if entry.ended_at is not None:
        stop = min(stop, entry.ended_at)

    if stop <= start:
        return empty

    start_dt = datetime.fromtimestamp(
        start, timezone.utc
    )

    stop_dt = datetime.fromtimestamp(
        stop, timezone.utc
    )

    count, quantity, total, senders = db.execute(
        select(
            func.count(RoomGiftEvent.id),
            func.coalesce(
                func.sum(RoomGiftEvent.quantity), 0
            ),
            func.coalesce(
                func.sum(RoomGiftEvent.total_price), 0
            ),
            func.count(
                func.distinct(RoomGiftEvent.sender_id)
            )
        ).where(
            RoomGiftEvent.room_id == entry.room_id,
            RoomGiftEvent.recipient_id == entry.user_id,
            RoomGiftEvent.sender_id != entry.user_id,
            RoomGiftEvent.created_at >= start_dt,
            RoomGiftEvent.created_at < stop_dt
        )
    ).one()

    return {
        "gift_event_count": int(count),
        "gift_quantity": int(quantity),
        "gift_total": int(total),
        "gift_sender_count": int(senders)
    }
