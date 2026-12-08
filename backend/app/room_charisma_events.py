"""Post-commit invalidation only.

No user identity, permission list or score is broadcast.
Authenticated clients fetch their own filtered snapshot.
"""

import logging

log = logging.getLogger(__name__)


async def notify(room_id):
    try:
        from .main import _broadcast_room_event

        await _broadcast_room_event(
            str(room_id),
            {
                "type": "room_charisma_changed",
                "room_id": str(room_id),
            },
        )

    except Exception:
        log.exception(
            "Charisma notification failed"
        )
