import unittest

import test_room_rain_wallet as wt

from app.gift_bag_core import (
    apply_change, inventory, BagError,
)

from app.room_rain_market import market_key

from app.room_rain_market_registry import (
    define_market_registry,
    register_market_item,
    get_market_item,
)

from app.gift_bag_transfer import (
    transfer_market_item,
    TransferError,
)


class TransferTests(unittest.TestCase):

    wallet_case = wt.WalletTests

    def setUp(self):
        self.w = self.wallet_case()
        self.w.setUp()
        self.addCleanup(self.w.tearDown)

        self.db = self.w.db

        self.registry = define_market_registry(
            self.w.rain[0].metadata
        )

        self.registry.create(self.w.bind)

        self.key = market_key(
            "frame", "test.svg", "months", 3
        )

        with self.db.begin():
            register_market_item(
                self.db,
                self.registry,
                {
                    "key": self.key,
                    "type": "frame",
                    "asset_key": "test.svg",
                    "duration_unit": "months",
                    "duration": 3,
                    "gender": "male",
                },
            )

            apply_change(
                self.db, self.w.bag,
                operation_id="test-seed",
                user_id="payer",
                gift_key=self.key,
                delta=2,
            )

    def transfer(self, db=None, **kwargs):
        args = {
            "sender_id": "payer",
            "recipient_id": "winner",
            "request_id": "transfer-1",
            "item_key": self.key,
            "quantity": 1,
        }

        args.update(kwargs)

        return transfer_market_item(
            self.db if db is None else db,
            self.w.bag,
            self.registry,
            self.w.users,
            **args,
        )

    def stock(self, uid):
        return sum(
            i["quantity"]
            for i in inventory(
                self.db, self.w.bag, uid
            )
        )

    def test_transfer_and_retry(self):
        with self.db.begin():
            self.assertTrue(self.transfer())
            self.assertFalse(self.transfer())

            self.assertEqual(self.stock("payer"), 1)
            self.assertEqual(self.stock("winner"), 1)

            self.assertEqual(
                self.w.balance("payer"), 10000
            )

            self.assertEqual(
                self.w.balance("winner"), 0
            )

            item = get_market_item(
                self.db, self.registry, self.key
            )

            self.assertEqual(item["duration"], 3)

    def test_insufficient_stock(self):
        with self.db.begin():
            with self.assertRaises(BagError):
                self.transfer(quantity=3)

            self.assertEqual(self.stock("payer"), 2)
            self.assertEqual(self.stock("winner"), 0)

    def test_self_transfer_denied(self):
        with self.db.begin():
            with self.assertRaises(TransferError):
                self.transfer(recipient_id="payer")

    def test_missing_recipient(self):
        with self.db.begin():
            with self.assertRaises(TransferError):
                self.transfer(recipient_id="missing")

            self.assertEqual(self.stock("payer"), 2)

    def test_request_conflict(self):
        with self.db.begin():
            self.transfer()

            with self.assertRaises(BagError):
                self.transfer(quantity=2)

            self.assertEqual(self.stock("payer"), 1)
            self.assertEqual(self.stock("winner"), 1)

    def test_invalid_quantity(self):
        with self.db.begin():
            for value in (0, -1, True, 1001):
                with self.assertRaises(TransferError):
                    self.transfer(quantity=value)

    def test_outer_rollback(self):
        with self.assertRaises(RuntimeError):
            with self.db.begin():
                self.transfer()
                raise RuntimeError("Rollback")

        with self.db.begin():
            self.assertEqual(self.stock("payer"), 2)
            self.assertEqual(self.stock("winner"), 0)
            self.assertTrue(self.transfer())

    def test_normal_gift_denied(self):
        with self.db.begin():
            with self.assertRaises(TransferError):
                self.transfer(item_key="rose")


if __name__ == "__main__":
    unittest.main()
