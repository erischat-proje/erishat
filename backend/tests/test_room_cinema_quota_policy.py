import unittest

from app.room_cinema_quota_policy import (
    load_daily_limits,
    DEFAULT_DAILY_LIMITS,
)


SEARCH = "ROOM_CINEMA_YOUTUBE_SEARCH_DAILY_LIMIT"
VIDEOS = "ROOM_CINEMA_YOUTUBE_VIDEOS_DAILY_LIMIT"


class CinemaQuotaPolicyTests(unittest.TestCase):

    def test_default_limits_preserved(self):
        self.assertEqual(
            load_daily_limits({}),
            {"search": 80, "videos": 1000},
        )

    def test_search_override(self):
        self.assertEqual(
            load_daily_limits({SEARCH: "10000"}),
            {"search": 10000, "videos": 1000},
        )

    def test_videos_override(self):
        self.assertEqual(
            load_daily_limits({VIDEOS: "20000"}),
            {"search": 80, "videos": 20000},
        )

    def test_independent_limits(self):
        self.assertEqual(
            load_daily_limits({
                SEARCH: "50",
                VIDEOS: "500",
            }),
            {"search": 50, "videos": 500},
        )

    def test_minimum_limit(self):
        self.assertEqual(
            load_daily_limits({SEARCH: "1"})["search"],
            1,
        )

    def test_maximum_limit(self):
        self.assertEqual(
            load_daily_limits({
                SEARCH: "1000000",
            })["search"],
            1000000,
        )

    def test_zero_rejected(self):
        with self.assertRaises(ValueError):
            load_daily_limits({SEARCH: "0"})

    def test_negative_rejected(self):
        with self.assertRaises(ValueError):
            load_daily_limits({SEARCH: "-80"})

    def test_decimal_rejected(self):
        with self.assertRaises(ValueError):
            load_daily_limits({SEARCH: "80.5"})

    def test_non_numeric_rejected(self):
        with self.assertRaises(ValueError):
            load_daily_limits({SEARCH: "unlimited"})

    def test_empty_rejected(self):
        with self.assertRaises(ValueError):
            load_daily_limits({VIDEOS: ""})

    def test_excessive_limit_rejected(self):
        with self.assertRaises(ValueError):
            load_daily_limits({SEARCH: "1000001"})

    def test_defaults_not_mutated(self):
        result = load_daily_limits({})
        result["search"] = 999

        self.assertEqual(
            DEFAULT_DAILY_LIMITS["search"],
            80,
        )

    def test_other_environment_ignored(self):
        self.assertEqual(
            load_daily_limits({"OTHER": "9999"}),
            {"search": 80, "videos": 1000},
        )


if __name__ == "__main__":
    unittest.main()
