import tempfile
import unittest

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.room_cinema_cache import (
    CACHE_TTL,
    DAILY_LIMITS,
    LEASE_TTL,
    CinemaSearchStore,
    cache_key,
    quota_day,
)
from app.room_cinema_models import (
    RoomCinemaSearchCache,
    RoomCinemaYouTubeQuota,
)
from app.room_cinema_youtube import CinemaYouTubeError


VID = "M7lc1UVf-VE"


class CinemaCacheTests(unittest.TestCase):

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()

        self.engine = create_engine(
            "sqlite:///" + self.temp.name + "/cache.db",
            connect_args={
                "check_same_thread": False,
                "timeout": 30,
            },
        )

        RoomCinemaYouTubeQuota.__table__.create(
            self.engine
        )

        RoomCinemaSearchCache.__table__.create(
            self.engine
        )

        self.sessions = sessionmaker(
            bind=self.engine,
            expire_on_commit=False,
        )

        self.now = 1800000000
        self.calls = []

        def factory(reserve):
            outer = self

            class Client:

                def search(
                    self,
                    query,
                    category,
                    language,
                ):
                    if not reserve("search"):
                        raise CinemaYouTubeError(
                            "cinema_quota_exhausted"
                        )

                    outer.calls.append(query)

                    return [{
                        "video_id": VID,
                        "title": "Film",
                    }]

            return Client()

        self.store = CinemaSearchStore(
            self.sessions,
            clock=lambda: self.now,
            client_factory=factory,
        )

    def tearDown(self):
        self.engine.dispose()
        self.temp.cleanup()

    def test_cache_normalization(self):
        self.assertEqual(
            cache_key(" Türkçe  film ", "all", "tr"),
            cache_key("Türkçe film", "all", "tr"),
        )

    def test_categories_separated(self):
        self.assertNotEqual(
            cache_key("Film", "all", "tr"),
            cache_key("Film", "film", "tr"),
        )

    def test_languages_separated(self):
        self.assertNotEqual(
            cache_key("Film", "all", "tr"),
            cache_key("Film", "all", "az"),
        )

    def test_cache_avoids_duplicate_network(self):
        first = self.store.search("Film")
        second = self.store.search("Film")

        self.assertEqual(first, second)
        self.assertEqual(self.calls, ["Film"])

    def test_cache_expires(self):
        self.store.search("Film")

        self.now += CACHE_TTL + 1

        self.store.search("Film")

        self.assertEqual(
            self.calls,
            ["Film", "Film"],
        )

    def test_daily_quota_limit(self):
        limit = DAILY_LIMITS["search"]

        for _ in range(limit):
            self.assertTrue(
                self.store.reserve_quota("search")
            )

        self.assertFalse(
            self.store.reserve_quota("search")
        )

    def test_endpoint_quota_independent(self):
        for _ in range(DAILY_LIMITS["search"]):
            self.store.reserve_quota("search")

        self.assertFalse(
            self.store.reserve_quota("search")
        )

        self.assertTrue(
            self.store.reserve_quota("videos")
        )

    def test_unknown_endpoint_denied(self):
        self.assertFalse(
            self.store.reserve_quota("unknown")
        )

    def test_quota_resets_next_day(self):
        for _ in range(DAILY_LIMITS["search"]):
            self.store.reserve_quota("search")

        self.now += 86400

        self.assertTrue(
            self.store.reserve_quota("search")
        )

    def test_pacific_quota_day(self):
        timestamp = datetime(
            2026, 12, 9, 7, 59,
            tzinfo=timezone.utc,
        ).timestamp()

        self.assertEqual(
            str(quota_day(timestamp)),
            "2026-12-08",
        )

        self.assertEqual(
            str(quota_day(timestamp + 60)),
            "2026-12-09",
        )

    def test_duplicate_search_lease(self):
        key = cache_key("Film", "all", "tr")

        token = self.store.claim(key)

        self.assertIsNotNone(token)
        self.assertIsNone(self.store.claim(key))

        self.store.release(key, token)

        self.assertIsNotNone(
            self.store.claim(key)
        )

    def test_expired_lease_recovery(self):
        key = cache_key("Film", "all", "tr")

        first = self.store.claim(key)

        self.now += LEASE_TTL + 1

        second = self.store.claim(key)

        self.assertNotEqual(first, second)

        self.assertFalse(
            self.store.publish(key, first, [])
        )

        self.assertTrue(
            self.store.publish(key, second, [])
        )

    def test_old_lease_cannot_release_new_owner(self):
        key = cache_key("Film", "all", "tr")

        first = self.store.claim(key)

        self.now += LEASE_TTL + 1

        second = self.store.claim(key)

        self.store.release(key, first)

        self.assertIsNone(self.store.claim(key))

        self.assertTrue(
            self.store.publish(key, second, [])
        )

    def test_empty_results_are_cached(self):
        key = cache_key("Film", "all", "tr")

        token = self.store.claim(key)

        self.store.publish(key, token, [])

        self.assertEqual(
            self.store.search("Film"),
            [],
        )

        self.assertEqual(self.calls, [])

    def test_in_progress_search_no_network(self):
        key = cache_key("Film", "all", "tr")

        self.store.claim(key)

        with self.assertRaisesRegex(
            CinemaYouTubeError,
            "cinema_search_in_progress",
        ):
            self.store.search("Film")

        self.assertEqual(self.calls, [])

    def test_cleanup_expired_cache(self):
        self.store.search("Film")

        self.now += CACHE_TTL + 1

        self.assertEqual(
            self.store.purge_expired(),
            1,
        )

        self.assertIsNone(
            self.store.lookup(
                cache_key("Film", "all", "tr")
            )
        )

    def test_cleanup_preserves_active_lease(self):
        key = cache_key("Film", "all", "tr")

        self.store.claim(key)

        self.assertEqual(
            self.store.purge_expired(),
            0,
        )

    def test_parallel_quota_is_atomic(self):
        limit = DAILY_LIMITS["search"]

        with ThreadPoolExecutor(
            max_workers=8
        ) as pool:
            results = list(pool.map(
                lambda _: self.store.reserve_quota(
                    "search"
                ),
                range(limit + 20),
            ))

        self.assertEqual(
            sum(results),
            limit,
        )

    def test_parallel_search_single_lease(self):
        key = cache_key("Film", "all", "tr")

        with ThreadPoolExecutor(
            max_workers=8
        ) as pool:
            results = list(pool.map(
                lambda _: self.store.claim(key),
                range(20),
            ))

        self.assertEqual(
            sum(v is not None for v in results),
            1,
        )


if __name__ == "__main__":
    unittest.main()
