import unittest

from datetime import datetime, timedelta, timezone

from app.room_charisma_policy import (
    DURATIONS,
    MAX_SCORE,
    CharismaError,
    add_points,
    is_active,
    remaining_seconds,
    round_window,
)


class RoomCharismaPolicyTests(unittest.TestCase):

    def setUp(self):
        self.now = datetime(
            2026, 12, 8, tzinfo=timezone.utc
        )

    def test_all_durations(self):
        for minutes in DURATIONS:
            with self.subTest(minutes=minutes):
                start, end = round_window(
                    self.now, minutes
                )
                self.assertEqual(start, self.now)

                if minutes == 0:
                    self.assertIsNone(end)
                else:
                    self.assertEqual(
                        end,
                        start + timedelta(minutes=minutes),
                    )

    def test_invalid_durations(self):
        for minutes in (
            -1, 1, 14, 31, 181, True, False,
            "60", None, 60.0
        ):
            with self.subTest(minutes=minutes):
                with self.assertRaises(CharismaError):
                    round_window(self.now, minutes)

    def test_exact_expiration(self):
        start, end = round_window(self.now, 15)

        self.assertTrue(is_active(start, end, start))

        self.assertTrue(
            is_active(
                start, end,
                end - timedelta(microseconds=1)
            )
        )

        self.assertFalse(is_active(start, end, end))

    def test_before_start(self):
        start, end = round_window(self.now, 60)

        self.assertFalse(
            is_active(
                start, end,
                start - timedelta(seconds=1)
            )
        )

    def test_unlimited(self):
        start, end = round_window(self.now, 0)

        self.assertTrue(
            is_active(
                start, end,
                start + timedelta(days=365)
            )
        )

        self.assertIsNone(
            remaining_seconds(end, self.now)
        )

    def test_remaining(self):
        start, end = round_window(self.now, 15)

        self.assertEqual(
            remaining_seconds(end, start), 900
        )

        self.assertEqual(
            remaining_seconds(end, end), 0
        )

        self.assertEqual(
            remaining_seconds(
                end, end + timedelta(seconds=10)
            ),
            0,
        )

    def test_exact_score(self):
        self.assertEqual(
            add_points(0, 100), 100
        )

        self.assertEqual(
            add_points(9007199254740993, 1),
            9007199254740994,
        )

        self.assertEqual(
            add_points(MAX_SCORE - 1, 1),
            MAX_SCORE,
        )

    def test_invalid_score(self):
        for current, value in (
            (0, 0),
            (0, -1),
            (0, True),
            (0, "100"),
            (-1, 100),
            (MAX_SCORE, 1),
            (0, MAX_SCORE + 1),
        ):
            with self.subTest(
                current=current, value=value
            ):
                with self.assertRaises(CharismaError):
                    add_points(current, value)


if __name__ == "__main__":
    unittest.main()
