import unittest

from unittest.mock import patch

from fastapi import HTTPException

from app import room_cinema_access as access


class CinemaAccountSecurityTests(unittest.TestCase):

    def setUp(self):
        self.guard_patch = patch.object(
            access,
            "enforce_limit",
        )

        self.guard = self.guard_patch.start()
        self.addCleanup(self.guard_patch.stop)

        self.store = access.AccountCinemaSearchStore(
            "user-123",
        )

    def test_authenticated_actor(self):
        self.assertEqual(
            self.store.actor,
            "account:user-123",
        )

    def test_empty_identity_rejected(self):
        with self.assertRaises(HTTPException) as error:
            access.AccountCinemaSearchStore("")

        self.assertEqual(
            error.exception.status_code,
            401,
        )

    def test_missing_identity_rejected(self):
        with self.assertRaises(HTTPException):
            access.AccountCinemaSearchStore(None)

    def test_invalid_identities_rejected(self):
        for value in (
            123,
            "user\n123",
            "user 123",
            "a" * 65,
            "user\x00",
            "üser",
        ):
            with self.subTest(value=value):
                with self.assertRaises(HTTPException):
                    access.account_actor(value)

    def test_distinct_actors(self):
        first = access.account_actor("user-123")
        second = access.account_actor("user-456")

        self.assertNotEqual(first, second)

    def test_minute_and_hour_limits(self):
        with patch.object(
            access.CinemaSearchStore,
            "search",
            return_value=[],
        ) as parent:

            self.store.search("music")

            parent.assert_called_once_with(
                "music",
                "all",
                "tr",
            )

        calls = self.guard.call_args_list

        self.assertEqual(len(calls), 2)

        self.assertEqual(
            calls[0].args,
            (
                "account:user-123",
                "cinema_search_minute",
                6,
                60,
            ),
        )

        self.assertEqual(
            calls[1].args,
            (
                "account:user-123",
                "cinema_search_hour",
                20,
                3600,
            ),
        )

    def test_language_and_category_preserved(self):
        with patch.object(
            access.CinemaSearchStore,
            "search",
            return_value=[],
        ) as parent:

            self.store.search(
                "film",
                "film",
                "az",
            )

            parent.assert_called_once_with(
                "film",
                "film",
                "az",
            )

    def test_rate_limit_blocks_search(self):
        self.guard.side_effect = HTTPException(
            status_code=429,
            detail="rate limited",
        )

        with patch.object(
            access.CinemaSearchStore,
            "search",
        ) as parent:

            with self.assertRaises(HTTPException) as error:
                self.store.search("music")

            parent.assert_not_called()

        self.assertEqual(
            error.exception.status_code,
            429,
        )

    def test_hour_limit_blocks_search(self):
        self.guard.side_effect = [
            None,
            HTTPException(
                status_code=429,
                detail="hour limited",
            ),
        ]

        with patch.object(
            access.CinemaSearchStore,
            "search",
        ) as parent:

            with self.assertRaises(HTTPException):
                self.store.search("music")

            parent.assert_not_called()

    def test_upstream_daily_guard(self):
        with patch.object(
            access.CinemaSearchStore,
            "reserve_quota",
            return_value=True,
        ) as parent:

            self.assertTrue(
                self.store.reserve_quota("search")
            )

            parent.assert_called_once_with("search")

        self.guard.assert_called_once_with(
            "account:user-123",
            "cinema_youtube_upstream_daily",
            15,
            86400,
        )

    def test_video_details_not_double_charged(self):
        with patch.object(
            access.CinemaSearchStore,
            "reserve_quota",
            return_value=True,
        ) as parent:

            self.assertTrue(
                self.store.reserve_quota("videos")
            )

            parent.assert_called_once_with("videos")

        self.guard.assert_not_called()

    def test_global_quota_preserved(self):
        with patch.object(
            access.CinemaSearchStore,
            "reserve_quota",
            return_value=False,
        ):

            self.assertFalse(
                self.store.reserve_quota("search")
            )

    def test_daily_limit_blocks_global_reservation(self):
        self.guard.side_effect = HTTPException(
            status_code=429,
            detail="daily limited",
        )

        with patch.object(
            access.CinemaSearchStore,
            "reserve_quota",
        ) as parent:

            with self.assertRaises(HTTPException):
                self.store.reserve_quota("search")

            parent.assert_not_called()

    def test_cached_search_uses_no_daily_budget(self):
        cached = [{"video_id": "abcdefghijk"}]

        with patch.object(
            access.CinemaSearchStore,
            "search",
            return_value=cached,
        ):

            self.assertEqual(
                self.store.search("music"),
                cached,
            )

        buckets = [
            call.args[1]
            for call in self.guard.call_args_list
        ]

        self.assertEqual(
            buckets,
            [
                "cinema_search_minute",
                "cinema_search_hour",
            ],
        )

    def test_service_entrypoint(self):
        with patch.object(
            access,
            "AccountCinemaSearchStore",
        ) as factory:

            factory.return_value.search.return_value = []

            self.assertEqual(
                access.search_for_user(
                    "user-123",
                    "music",
                    "all",
                    "az",
                ),
                [],
            )

            factory.assert_called_once_with(
                "user-123",
            )

            factory.return_value.search.assert_called_once_with(
                "music",
                "all",
                "az",
            )


if __name__ == "__main__":
    unittest.main()
