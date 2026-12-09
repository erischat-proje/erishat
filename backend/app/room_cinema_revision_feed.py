"""Cross-worker Cinema playback revision synchronization."""

import asyncio
import logging

from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from .db import SessionLocal
from .room_cinema_activation import (
    activation_epoch,
    enabled,
)
from .room_cinema_models import RoomCinemaPlayback


logger = logging.getLogger(__name__)

POLL_INTERVAL = 1.0
ERROR_INTERVAL = 5.0
ROOM_BATCH_SIZE = 256


def read_versions(room_ids, *, sessions=SessionLocal):
    epoch = activation_epoch()

    if not enabled() or epoch is None:
        return {}

    rooms = sorted(set(room_ids))

    if not rooms:
        return {}

    versions = {
        rid: (epoch, 0)
        for rid in rooms
    }

    model = RoomCinemaPlayback

    with sessions() as db:
        for start in range(
            0, len(rooms), ROOM_BATCH_SIZE
        ):
            batch = rooms[
                start:start + ROOM_BATCH_SIZE
            ]

            rows = db.execute(
                select(
                    model.room_id,
                    model.revision,
                ).where(
                    model.room_id.in_(batch),
                    model.activation_epoch == epoch,
                )
            ).all()

            for rid, revision in rows:
                versions[rid] = (
                    epoch, int(revision)
                )

    if not enabled() or activation_epoch() != epoch:
        return {}

    return versions


class CinemaRevisionFeed:

    def __init__(self):
        self.seen = {}

    async def tick(
        self,
        active,
        deliver,
        *,
        reader=read_versions,
    ):
        # Forget disconnected rooms immediately.
        self.seen = {
            rid: value
            for rid, value in self.seen.items()
            if rid in active
        }

        if not active:
            return

        versions = await run_in_threadpool(
            reader, list(active)
        )

        if not versions:
            self.seen.clear()
            return

        for rid, version in versions.items():
            members = frozenset(
                active.get(rid, ())
            )

            if not members:
                continue

            previous = self.seen.get(rid)

            if (
                previous is None
                or previous[0] != version
            ):
                targets = members

            else:
                # A new subscriber must receive
                # a catch-up hint even if the
                # playback revision is unchanged.
                targets = members - previous[1]

            if targets:
                await deliver(rid, targets)

            self.seen[rid] = (
                version, members
            )


async def revision_loop(active_rooms, deliver):
    feed = CinemaRevisionFeed()

    while True:
        delay = POLL_INTERVAL

        try:
            await feed.tick(
                active_rooms(),
                deliver,
            )

        except asyncio.CancelledError:
            raise

        except Exception:
            logger.exception(
                "Cinema revision feed unavailable"
            )
            delay = ERROR_INTERVAL

        await asyncio.sleep(delay)
