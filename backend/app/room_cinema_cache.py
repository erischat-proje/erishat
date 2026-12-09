"""Atomic distributed quota and search-cache coordination."""

import hashlib
import json
import time

from datetime import datetime, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from .db import SessionLocal
from .room_cinema_core import (
    normalize_query,
    search_parameters,
)
from .room_cinema_models import (
    RoomCinemaSearchCache,
    RoomCinemaYouTubeQuota,
)
from .room_cinema_youtube import (
    CinemaYouTubeError,
    YouTubeClient,
)


from .room_cinema_quota_policy import load_daily_limits

DAILY_LIMITS = load_daily_limits()

CACHE_TTL = 300
LEASE_TTL = 60


def quota_day(timestamp):
    return datetime.fromtimestamp(
        timestamp,
        timezone.utc,
    ).astimezone(
        ZoneInfo("America/Los_Angeles")
    ).date()


def insert_for(db, model):
    dialect = db.get_bind().dialect.name

    if dialect == "postgresql":
        return pg_insert(model)

    if dialect == "sqlite":
        return sqlite_insert(model)

    raise CinemaYouTubeError(
        "cinema_database_unsupported"
    )


def cache_key(query, category, language):
    search_parameters(
        query,
        category,
        language,
    )

    raw = json.dumps(
        [
            "cinema-search-v1",
            normalize_query(query),
            category,
            language,
        ],
        ensure_ascii=False,
        separators=(",", ":"),
    )

    return hashlib.sha256(
        raw.encode("utf-8")
    ).hexdigest()


class CinemaSearchStore:

    def __init__(
        self,
        session_factory=SessionLocal,
        *,
        clock=time.time,
        client_factory=YouTubeClient,
    ):
        self.sessions = session_factory
        self.clock = clock
        self.client_factory = client_factory

    def reserve_quota(self, endpoint):
        limit = DAILY_LIMITS.get(endpoint)

        if limit is None:
            return False

        day = quota_day(self.clock())

        model = RoomCinemaYouTubeQuota

        with self.sessions() as db:
            stmt = insert_for(
                db, model
            ).values(
                day=day,
                endpoint=endpoint,
                used=1,
            )

            stmt = stmt.on_conflict_do_update(
                index_elements=[
                    model.day,
                    model.endpoint,
                ],
                set_={
                    "used": model.used + 1,
                },
                where=model.used < limit,
            ).returning(model.used)

            reserved = (
                db.execute(stmt).scalar_one_or_none()
                is not None
            )

            db.commit()

            return reserved

    def lookup(self, key):
        now = int(self.clock())

        model = RoomCinemaSearchCache

        with self.sessions() as db:
            row = db.scalar(
                select(model).where(
                    model.key == key,
                    model.expires_at > now,
                )
            )

            if row is None:
                return None

            if not isinstance(row.payload, list):
                return None

            return row.payload

    def claim(self, key):
        now = int(self.clock())
        token = uuid4().hex

        model = RoomCinemaSearchCache

        with self.sessions() as db:
            stmt = insert_for(
                db, model
            ).values(
                key=key,
                payload=None,
                expires_at=0,
                lease_token=token,
                lease_until=now + LEASE_TTL,
            )

            stmt = stmt.on_conflict_do_update(
                index_elements=[model.key],
                set_={
                    "payload": None,
                    "expires_at": 0,
                    "lease_token": token,
                    "lease_until": now + LEASE_TTL,
                },
                where=(
                    (model.expires_at <= now)
                    & (model.lease_until <= now)
                ),
            ).returning(model.lease_token)

            result = (
                db.execute(stmt).scalar_one_or_none()
            )

            db.commit()

            return result

    def publish(self, key, token, results):
        if not isinstance(results, list):
            raise CinemaYouTubeError(
                "cinema_invalid_cache_payload"
            )

        if len(results) > 20:
            raise CinemaYouTubeError(
                "cinema_invalid_cache_payload"
            )

        now = int(self.clock())
        model = RoomCinemaSearchCache

        with self.sessions() as db:
            result = db.execute(
                update(model).where(
                    model.key == key,
                    model.lease_token == token,
                    model.lease_until > now,
                ).values(
                    payload=results,
                    expires_at=now + CACHE_TTL,
                    lease_token=None,
                    lease_until=0,
                )
            )

            db.commit()

            return result.rowcount == 1

    def release(self, key, token):
        model = RoomCinemaSearchCache

        with self.sessions() as db:
            db.execute(
                update(model).where(
                    model.key == key,
                    model.lease_token == token,
                ).values(
                    lease_token=None,
                    lease_until=0,
                )
            )

            db.commit()

    def search(
        self,
        query,
        category="all",
        language="tr",
    ):
        key = cache_key(
            query,
            category,
            language,
        )

        cached = self.lookup(key)

        if cached is not None:
            return cached

        token = self.claim(key)

        if token is None:
            cached = self.lookup(key)

            if cached is not None:
                return cached

            raise CinemaYouTubeError(
                "cinema_search_in_progress"
            )

        try:
            client = self.client_factory(
                self.reserve_quota
            )

            results = client.search(
                query,
                category,
                language,
            )

            if not self.publish(
                key,
                token,
                results,
            ):
                raise CinemaYouTubeError(
                    "cinema_search_lease_expired"
                )

            return results

        finally:
            self.release(key, token)

    def purge_expired(self, limit=100):
        if (
            type(limit) is not int
            or not 1 <= limit <= 1000
        ):
            raise ValueError(
                "cinema_invalid_cleanup_limit"
            )

        now = int(self.clock())
        model = RoomCinemaSearchCache

        with self.sessions() as db:
            keys = db.scalars(
                select(model.key)
                .where(
                    model.expires_at <= now,
                    model.lease_until <= now,
                )
                .order_by(model.expires_at)
                .limit(limit)
            ).all()

            if not keys:
                return 0

            result = db.execute(
                delete(model).where(
                    model.key.in_(keys),
                    model.expires_at <= now,
                    model.lease_until <= now,
                )
            )

            db.commit()

            return result.rowcount
