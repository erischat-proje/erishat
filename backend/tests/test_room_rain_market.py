import unittest

from app.room_rain_market import (
    build_market,
    market_key,
    combine_catalog,
)


class MarketTests(unittest.TestCase):

    def setUp(self):
        self.months = (1, 3, 6, 12)
        self.prices = {
            "frame": (5200, 15000, 25000, 45000)
        }

        self.item = {
            "type": "frame",
            "asset_key": "frame-test.svg",
            "tier": "standard",
            "gender": "male",
            "price": 1000,
        }

        self.wall = {
            "key": "wall-test",
            "tier": "normal",
            "room_only": True,
            "price": 1500,
        }

    def build(self, items=None, walls=None):
        return build_market(
            [self.item] if items is None else items,
            [self.wall] if walls is None else walls,
            self.months,
            self.prices,
        )

    def test_real_rental_prices(self):
        result = self.build()

        frames = {
            i["duration"]: i["price"]
            for i in result.values()
            if i["type"] == "frame"
        }

        self.assertEqual(frames, {
            1: 5200,
            3: 15000,
            6: 25000,
            12: 45000,
        })

    def test_room_wallpaper_prices(self):
        result = self.build()

        walls = {
            i["duration"]: i["price"]
            for i in result.values()
            if i["type"] == "room_wallpaper"
        }

        self.assertEqual(walls, {
            1: 1500,
            7: 7500,
            30: 27000,
        })

    def test_restricted_items_excluded(self):
        for flag in (
            "vip", "free", "task_only",
            "relationship", "vip_level",
        ):
            with self.subTest(flag=flag):
                item = dict(self.item)
                item[flag] = True
                self.assertEqual(
                    self.build([item], []), {}
                )

    def test_restricted_tiers(self):
        for tier in ("vip", "task", "relationship"):
            item = dict(self.item, tier=tier)
            self.assertEqual(
                self.build([item], []), {}
            )

    def test_invalid_price(self):
        for price in (0, -1, True, "100"):
            wall = dict(self.wall, price=price)
            with self.assertRaises(ValueError):
                self.build([], [wall])

    def test_duration_identity(self):
        keys = {
            market_key(
                "frame", "test.svg", "months", n
            )
            for n in self.months
        }

        self.assertEqual(len(keys), 4)
        self.assertTrue(
            all(len(k) <= 128 for k in keys)
        )

    def test_combined_catalog(self):
        market = self.build()
        combined = combine_catalog(
            {"rose": 50}, market
        )

        self.assertEqual(combined["rose"], 50)

        for key, item in market.items():
            self.assertEqual(
                combined[key], item["price"]
            )

    def test_namespace_collision(self):
        with self.assertRaises(ValueError):
            combine_catalog(
                {"market:fake": 1}, self.build()
            )

    def test_conflicting_identity(self):
        item = dict(self.item, gender="female")

        with self.assertRaises(ValueError):
            self.build([self.item, item], [])


if __name__ == "__main__":
    unittest.main()
