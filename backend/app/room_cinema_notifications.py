"""Post-commit Cinema socket invalidation."""

import asyncio
import logging

from anyio import from_thread


logger = logging.getLogger(__name__)


def notify_after_commit(callback, room_id):
    if callback is None:
        return

    try:
        from_thread.run(callback, room_id)

    except Exception:
        # Notification failure must never turn a
        # committed command into a failed command.
        logger.exception(
            "Cinema notification delivery failed"
        )


async def notify_subscribers(
    subscribers,
    *,
    is_current,
    authorize,
    send,
):
    """Send hints only, never private playback state."""

    limit = asyncio.Semaphore(8)

    async def deliver(ws, uid):
        async with limit:
            try:
                if not is_current(ws, uid):
                    return

                if not await authorize(ws, uid):
                    return

                if not is_current(ws, uid):
                    return

                await send(ws, {
                    "type": "cinema_changed",
                })

            except Exception:
                # One failed recipient must not
                # interrupt the remaining recipients.
                return

    await asyncio.gather(*(
        deliver(ws, uid)
        for ws, uid in subscribers
    ))
