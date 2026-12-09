"""Real database concurrency tests; never contact YouTube."""

import os
import tempfile
import unittest

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event
from unittest.mock import patch
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker
from sqlalchemy.schema import CreateSchema, DropSchema

from app.db import Base
from app import room_cinema_access as access
from app import room_cinema_cache as cache

from app.room_cinema_models import (
    RoomCinemaSearchCache,
    RoomCinemaYouTubeQuota,
)

from app.security_limits import (
    SecurityCounter,
    enforce_limit,
)

from app.room_cinema_youtube import CinemaYouTubeError


NOW = 1700000000

RESULTS = [{
    "video_id": "abcdefghijk",
    "title": "Cinema test video",
    "channel": "Test",
    "duration_seconds": 120,
    "thumbnail": (
        "https://i.ytimg.com/vi/"
        "abcdefghijk/hqdefault.jpg"
    ),
    "source": "youtube",
}]


class FakeClient:

    def __init__(self, reserve, calls):
        self.reserve = reserve
        self.calls = calls

    def search(self, query, category, language):
        for endpoint in ("search", "videos"):
            if not self.reserve(endpoint):
                raise CinemaYouTubeError(
                    "cinema_quota_exhausted"
                )

            self.calls.append(endpoint)

        return RESULTS


class CinemaDatabaseCases:

    def configure_database(self, engine):
        self.engine = engine

        Base.metadata.create_all(
            bind=engine,
            tables=[
                SecurityCounter.__table__,
                RoomCinemaSearchCache.__table__,
                RoomCinemaYouTubeQuota.__table__,
            ],
        )

        self.sessions = sessionmaker(
            bind=engine,
            expire_on_commit=False,
        )

        self.calls = []

        def guard(actor, bucket, limit, seconds):
            return enforce_limit(
                actor,
                bucket,
                limit,
                seconds,
                bind=self.engine,
                at=NOW,
            )

        guard_patch = patch.object(
            access,
            "enforce_limit",
            new=guard,
        )

        guard_patch.start()
        self.addCleanup(guard_patch.stop)

    def store(self, user, client_factory=None):
        return access.AccountCinemaSearchStore(
            user,
            session_factory=self.sessions,
            clock=lambda: NOW,
            client_factory=(
                client_factory
                or (
                    lambda reserve: FakeClient(
                        reserve,
                        self.calls,
                    )
                )
            ),
        )

    def test_real_cache_shared_between_accounts(self):
        first = self.store("user-a")
        second = self.store("user-b")

        self.assertEqual(
            first.search("test music"),
            RESULTS,
        )

        self.assertEqual(
            second.search("test music"),
            RESULTS,
        )

        self.assertEqual(
            self.calls,
            ["search", "videos"],
        )

    def test_concurrent_minute_limit(self):
        self.store("seed-user").search("test music")

        def attempt(index):
            try:
                self.store("same-account").search(
                    "test music"
                )
                return True
            except HTTPException as exc:
                self.assertEqual(exc.status_code, 429)
                return False

        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(attempt, range(12)))

        self.assertEqual(sum(results), 6)
        self.assertEqual(
            self.calls,
            ["search", "videos"],
        )

    def test_daily_account_isolation(self):
        for _ in range(15):
            self.assertTrue(
                self.store("user-a").reserve_quota(
                    "search"
                )
            )

        with self.assertRaises(HTTPException) as exc:
            self.store("user-a").reserve_quota(
                "search"
            )

        self.assertEqual(exc.exception.status_code, 429)

        self.assertTrue(
            self.store("user-b").reserve_quota(
                "search"
            )
        )

    def test_concurrent_global_quota(self):
        with patch.object(
            cache,
            "DAILY_LIMITS",
            {"search": 3, "videos": 1000},
        ):
            def attempt(index):
                return self.store(
                    f"user-{index}"
                ).reserve_quota("search")

            with ThreadPoolExecutor(
                max_workers=8,
            ) as pool:
                results = list(
                    pool.map(attempt, range(12))
                )

        self.assertEqual(sum(results), 3)

    def test_rejected_daily_limit_releases_lease(self):
        blocked = self.store("blocked-account")

        for _ in range(15):
            self.assertTrue(
                blocked.reserve_quota("search")
            )

        with self.assertRaises(HTTPException) as exc:
            blocked.search("new test music")

        self.assertEqual(exc.exception.status_code, 429)
        self.assertEqual(self.calls, [])

        allowed = self.store("allowed-account")

        self.assertEqual(
            allowed.search("new test music"),
            RESULTS,
        )

        self.assertEqual(
            self.calls,
            ["search", "videos"],
        )

    def test_single_flight_search(self):
        started = Event()
        release = Event()

        calls = self.calls

        class BlockingClient(FakeClient):
            def search(self, query, category, language):
                started.set()

                if not release.wait(10):
                    raise RuntimeError("test timed out")

                return super().search(
                    query,
                    category,
                    language,
                )

        first = self.store(
            "first-account",
            client_factory=lambda reserve: BlockingClient(
                reserve,
                calls,
            ),
        )

        second = self.store("second-account")

        with ThreadPoolExecutor(
            max_workers=2,
        ) as pool:

            pending = pool.submit(
                first.search,
                "shared video",
            )

            try:
                self.assertTrue(started.wait(5))

                with self.assertRaises(
                    CinemaYouTubeError
                ) as error:
                    second.search("shared video")

                self.assertEqual(
                    str(error.exception),
                    "cinema_search_in_progress",
                )

                self.assertEqual(calls, [])

            finally:
                release.set()

            self.assertEqual(
                pending.result(timeout=15),
                RESULTS,
            )

        self.assertEqual(
            second.search("shared video"),
            RESULTS,
        )

        self.assertEqual(
            calls,
            ["search", "videos"],
        )


class CinemaSQLiteConcurrency(
    CinemaDatabaseCases,
    unittest.TestCase,
):

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)

        path = Path(directory.name) / "cinema.db"

        engine = create_engine(
            "sqlite:///" + str(path),
            connect_args={
                "check_same_thread": False,
                "timeout": 30,
            },
        )

        self.addCleanup(engine.dispose)
        self.configure_database(engine)


@unittest.skipUnless(
    os.getenv("ROOM_CINEMA_TEST_DATABASE_URL"),
    "Dedicated PostgreSQL test database required",
)
class CinemaPostgreSQLConcurrency(
    CinemaDatabaseCases,
    unittest.TestCase,
):

    def setUp(self):
        url = make_url(
            os.environ["ROOM_CINEMA_TEST_DATABASE_URL"]
        )

        # Prevent accidental production database use.
        assert url.get_backend_name() == "postgresql"
        assert url.database == "cinema_test"
        assert url.host in ("localhost", "127.0.0.1")

        root_engine = create_engine(url)

        self.addCleanup(root_engine.dispose)

        schema = "cinema_test_" + uuid4().hex

        with root_engine.begin() as connection:
            connection.execute(CreateSchema(schema))

        def cleanup():
            with root_engine.begin() as connection:
                connection.execute(
                    DropSchema(schema, cascade=True)
                )

        self.addCleanup(cleanup)

        engine = root_engine.execution_options(
            schema_translate_map={None: schema}
        )

        self.configure_database(engine)


if __name__ == "__main__":
    unittest.main()
