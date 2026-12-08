import unittest

from datetime import datetime, timedelta, timezone
from app import room_versus_policy as v


class RoomVersusPolicyTest(unittest.TestCase):

    def test_durations(self):
        for n in (90, 180, 300):
            self.assertEqual(v.validate_duration(n), n)

        for n in (True, 0, -1, 91, "90", 90.0):
            with self.assertRaises(v.VersusError):
                v.validate_duration(n)

    def test_distinct_rooms(self):
        self.assertEqual(
            v.validate_rooms("room-b", "room-a"),
            ("room-a", "room-b"),
        )

        for a, b in (
            ("a", "a"),
            ("", "a"),
            (None, "a"),
            (" a", "b"),
        ):
            with self.assertRaises(v.VersusError):
                v.validate_rooms(a, b)

    def test_time_window(self):
        now = datetime.now(timezone.utc)
        start, end = v.battle_window(now, 180)

        self.assertEqual(
            v.invite_deadline(now),
            now + timedelta(seconds=60),
        )

        self.assertEqual(
            start, now + timedelta(seconds=3)
        )

        self.assertEqual(
            end - start, timedelta(seconds=180)
        )

        self.assertFalse(v.eligible_event(start, end, now))
        self.assertTrue(v.eligible_event(start, end, start))
        self.assertFalse(v.eligible_event(start, end, end))

    def test_exact_points(self):
        self.assertEqual(
            v.add_points(9007199254740993, 29),
            9007199254741022,
        )

        for amount in (True, -1, 0, "29", 1.5):
            with self.assertRaises(v.VersusError):
                v.add_points(0, amount)

    def test_overflow(self):
        with self.assertRaises(v.VersusError):
            v.add_points(v.MAX_SCORE, 1)

    def test_results(self):
        self.assertEqual(v.outcome(100, 50), "left")
        self.assertEqual(v.outcome(50, 100), "right")
        self.assertEqual(v.outcome(50, 50), "draw")
        self.assertEqual(v.outcome(0, 0), "no_contest")


if __name__ == "__main__":
    unittest.main()
