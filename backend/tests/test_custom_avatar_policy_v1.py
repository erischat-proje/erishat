import sys
import unittest

from pathlib import Path
from datetime import datetime, timezone

sys.path.insert(
    0,
    str(Path(__file__).resolve().parents[1] / "app")
)

from custom_avatar_policy import (
    PRICES, quote, active, next_expiry
)


class CustomAvatarPolicyTests(unittest.TestCase):

    def test_prices(self):
        self.assertEqual(dict(PRICES), {
            1: 3500,
            3: 10000,
            6: 28000,
            12: 50000,
        })

    def test_invalid_duration(self):
        for value in [0, -1, 2, 24, True, "1", None]:
            with self.assertRaises(ValueError):
                quote(value)

    def test_new_purchase(self):
        now = datetime(
            2026, 12, 4, tzinfo=timezone.utc
        )

        self.assertEqual(
            next_expiry(None, 1, now),
            datetime(
                2027, 1, 4, tzinfo=timezone.utc
            ),
        )

    def test_renewal(self):
        now = datetime(
            2026, 12, 4, tzinfo=timezone.utc
        )
        expiry = datetime(
            2027, 1, 4, tzinfo=timezone.utc
        )

        self.assertEqual(
            next_expiry(expiry, 3, now),
            datetime(
                2027, 4, 4, tzinfo=timezone.utc
            ),
        )

    def test_expiration(self):
        now = datetime.now(timezone.utc)

        self.assertFalse(active(now, now))
        self.assertFalse(active(None, now))

    def test_month_end(self):
        now = datetime(
            2027, 1, 31, tzinfo=timezone.utc
        )

        self.assertEqual(
            next_expiry(None, 1, now),
            datetime(
                2027, 2, 28, tzinfo=timezone.utc
            ),
        )

    def test_immutable_prices(self):
        with self.assertRaises(TypeError):
            PRICES[1] = 1


if __name__ == "__main__":
    unittest.main(verbosity=2)
