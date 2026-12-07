import unittest
from datetime import datetime, timezone, timedelta

from app.room_fire_rules import (
    credit_gifts,
    consume_purple,
    cooldown_remaining,
    count_arrival,
)


class RoomFireRulesTest(unittest.TestCase):

    def test_partial_progress(self):
        self.assertEqual(
            credit_gifts(0, 0, 750), (750, 0)
        )

    def test_threshold(self):
        self.assertEqual(
            credit_gifts(750, 0, 750), (0, 1)
        )

    def test_multiple_rights(self):
        self.assertEqual(
            credit_gifts(0, 0, 5000), (500, 3)
        )

    def test_accumulation(self):
        self.assertEqual(
            credit_gifts(500, 3, 2500), (0, 5)
        )

    def test_consume(self):
        self.assertEqual(consume_purple(5), 4)

        with self.assertRaises(ValueError):
            consume_purple(0)

    def test_invalid_amount(self):
        for amount in [-1, 1.5, True]:
            with self.assertRaises(ValueError):
                credit_gifts(0, 0, amount)

    def test_cooldowns(self):
        now = datetime.now(timezone.utc)

        for kind, hours in [
            ("followers", 8), ("normal", 24)
        ]:
            self.assertEqual(
                cooldown_remaining(kind, now, now),
                timedelta(hours=hours),
            )

            self.assertEqual(
                cooldown_remaining(
                    kind, now,
                    now + timedelta(hours=hours)
                ),
                timedelta(0),
            )

    def test_targets(self):
        for kind, target in [
            ("normal", 10), ("purple", 30)
        ]:
            self.assertEqual(
                count_arrival(
                    kind, target-1, True, True, False
                ),
                (target, True),
            )

    def test_rejected(self):
        self.assertEqual(
            count_arrival(
                "normal", 3, False, False, False
            ), (3, False)
        )

    def test_not_joined(self):
        self.assertEqual(
            count_arrival(
                "purple", 5, True, False, False
            ), (5, False)
        )

    def test_duplicate(self):
        self.assertEqual(
            count_arrival(
                "normal", 3, True, True, True
            ), (3, False)
        )

    def test_completed(self):
        self.assertEqual(
            count_arrival(
                "normal", 10, True, True, False
            ), (10, True)
        )
