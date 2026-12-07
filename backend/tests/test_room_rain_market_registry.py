import unittest

from sqlalchemy import (
    create_engine, MetaData, select, func,
)
from sqlalchemy.orm import Session

from app.room_rain_market import market_key

from app.room_rain_market_registry import (
    define_market_registry,
    register_market_item,
    get_market_item,
    MarketRegistryError,
)


class RegistryTests(unittest.TestCase):

    def setUp(self):
        self.engine = create_engine("sqlite://")
        md = MetaData()
        self.table = define_market_registry(md)
        md.create_all(self.engine)
        self.db = Session(self.engine)

        self.item = {
            "key": market_key(
                "frame", "test.svg", "months", 3
            ),
            "type": "frame",
            "asset_key": "test.svg",
            "duration_unit": "months",
            "duration": 3,
            "gender": "male",
            "price": 15000,
        }

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def register(self, item=None):
        return register_market_item(
            self.db,
            self.table,
            self.item if item is None else item,
        )

    def count(self):
        return self.db.scalar(
            select(func.count())
            .select_from(self.table)
        )

    def test_persistent_record(self):
        with self.db.begin():
            self.assertTrue(self.register())

        with self.db.begin():
            row = get_market_item(
                self.db,
                self.table,
                self.item["key"],
            )

            self.assertEqual(row["duration"], 3)
            self.assertEqual(row["type"], "frame")
            self.assertEqual(self.count(), 1)

    def test_duplicate_record(self):
        with self.db.begin():
            self.assertTrue(self.register())
            self.assertFalse(self.register())
            self.assertEqual(self.count(), 1)

    def test_price_change_preserves_right(self):
        with self.db.begin():
            self.register()

            changed = dict(
                self.item, price=25000
            )

            self.assertFalse(self.register(changed))
            self.assertEqual(self.count(), 1)

    def test_changed_duration_denied(self):
        with self.db.begin():
            self.register()

            with self.assertRaises(MarketRegistryError):
                self.register(
                    dict(self.item, duration=12)
                )

    def test_gender_conflict(self):
        with self.db.begin():
            self.register()

            with self.assertRaises(MarketRegistryError):
                self.register(
                    dict(self.item, gender="female")
                )

    def test_forged_key_denied(self):
        with self.db.begin():
            with self.assertRaises(MarketRegistryError):
                self.register(
                    dict(self.item, key="market:fake")
                )

            self.assertEqual(self.count(), 0)

    def test_unknown_item_denied(self):
        with self.db.begin():
            with self.assertRaises(MarketRegistryError):
                get_market_item(
                    self.db, self.table, "unknown"
                )

    def test_invalid_duration(self):
        with self.db.begin():
            for duration in (0, -1, 2, 99, True):
                with self.assertRaises(MarketRegistryError):
                    self.register(
                        dict(self.item, duration=duration)
                    )

    def test_room_wallpaper(self):
        item = {
            "key": market_key(
                "room_wallpaper", "wall-1", "days", 30
            ),
            "type": "room_wallpaper",
            "asset_key": "wall-1",
            "duration_unit": "days",
            "duration": 30,
            "gender": None,
        }

        with self.db.begin():
            self.assertTrue(self.register(item))

    def test_transaction_required(self):
        with self.assertRaises(RuntimeError):
            self.register()

    def test_outer_rollback(self):
        with self.assertRaises(RuntimeError):
            with self.db.begin():
                self.register()
                raise RuntimeError("Rollback")

        with self.db.begin():
            self.assertEqual(self.count(), 0)
            self.assertTrue(self.register())


if __name__ == "__main__":
    unittest.main()
