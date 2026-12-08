"""Post-commit room state invalidation."""

import logging

log = logging.getLogger(__name__)


async def notify_rooms(*room_ids):
    from .main import _broadcast_room_event

    for room_id in sorted(set(room_ids)):
        if not room_id:
            continue

        try:
            await _broadcast_room_event(
                str(room_id),
                {
                    "type":"room_versus_changed",
                    "room_id":str(room_id),
                },
            )

        except Exception:
            log.exception(
                "Versus notification failed"
            )
