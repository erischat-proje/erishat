import json
import unittest

from sqlalchemy import select

import test_room_rain_wallet as wallet_tests

from app.gift_bag_core import inventory
from app.room_rain_market import build_market
from app.room_rain_market_registry import (
    define_market_registry,
    get_market_item,
)
from app.room_rain_market_service import (
    create_catalog_rain,
    verify_market_rewards,
)
from app.room_rain_wallet import RainWalletError


class MarketDeliveryTests(unittest.TestCase):

    wallet_case = wallet_tests.WalletTests

    def setUp(self):
        self.w = self.wallet_case()
        self.w.setUp()
        self.addCleanup(self.w.tearDown)

        self.db = self.w.db

        self.registry = define_market_registry(
            self.w.rain[0].metadata
        )

        self.registry.create(self.w.bind)

        self.market = build_market(
            [{
                "type": "frame",
                "asset_key": "frame-test.svg",
                "tier": "standard",
                "gender": "male",
            }],
            [],
            (1,),
            {"frame": (5200,)},
        )

        self.key = next(iter(self.market))

    def create(self, quantity=1, key=None):
        return create_catalog_rain(
            self.db,
            self.registry,
            gifts={"rose": 50},
            market=self.market,
            create=self.w.create,
            kind="gift",
            payload=[
                {
                    "kind": "gift",
                    "gift_key": key or self.key,
                    "quantity": quantity,
                },
                {
                    "kind": "gift",
                    "gift_key": "rose",
                    "quantity": 2,
                },
            ],
        )

    def test_market_delivery(self):
        with self.db.begin():
            rain_id, fresh = self.create()
            self.assertTrue(fresh)

            self.assertEqual(
                self.create(), (rain_id, False)
            )

            self.assertEqual(
                self.w.balance("payer"), 4700
            )

            self.w.plan(rain_id)

        with self.db.begin():
            sessions = self.w.rain[0]

            frozen = self.db.scalar(
                select(sessions.c.payload)
                .where(sessions.c.id == rain_id)
            )

            verify_market_rewards(
                self.db,
                self.registry,
                json.loads(frozen),
            )

            self.assertTrue(
                self.w.settle(rain_id)[1]
            )

            self.assertFalse(
                self.w.settle(rain_id)[1]
            )

            bag = {
                i["gift_key"]: i["quantity"]
                for i in inventory(
                    self.db, self.w.bag, "winner"
                )
            }

            self.assertEqual(bag, {
                self.key: 1,
                "rose": 2,
            })

            item = get_market_item(
                self.db, self.registry, self.key
            )

            self.assertEqual(item["duration"], 1)
            self.assertEqual(item["type"], "frame")
            self.assertEqual(
                self.w.balance("winner"), 0
            )

    def test_insufficient_funds_rollback(self):
        with self.db.begin():
            with self.assertRaises(RainWalletError):
                self.create(quantity=3)

            self.assertEqual(
                self.w.balance("payer"), 10000
            )

            self.assertEqual(
                self.w.count(self.registry), 0
            )

            self.assertEqual(
                self.w.count(self.w.rain[0]), 0
            )

    def test_fake_market_item_denied(self):
        with self.db.begin():
            with self.assertRaises(ValueError):
                self.create(key="market:fake")

            self.assertEqual(
                self.w.balance("payer"), 10000
            )

            self.assertEqual(
                self.w.count(self.registry), 0
            )


@unittest.skipUnless(
    wallet_tests.PG_URL,
    "PostgreSQL test database not configured",
)
class PostgresMarketDeliveryTests(MarketDeliveryTests):

    wallet_case = wallet_tests.PostgresWalletTests

    def test_concurrent_market_delivery(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier
        from sqlalchemy.orm import Session

        with self.db.begin():
            rain_id, fresh = self.create()
            self.assertTrue(fresh)
            self.w.plan(rain_id)

        barrier = Barrier(8)

        def worker(index):
            with Session(self.w.bind) as db:
                with db.begin():
                    barrier.wait(timeout=20)

                    sessions = self.w.rain[0]

                    frozen = db.scalar(
                        select(sessions.c.payload)
                        .where(sessions.c.id == rain_id)
                    )

                    verify_market_rewards(
                        db, self.registry,
                        json.loads(frozen),
                    )

                    return self.w.settle(
                        rain_id, db=db
                    )[1]

        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(worker, range(8)))

        self.assertEqual(results.count(True), 1)
        self.assertEqual(results.count(False), 7)

        with self.db.begin():
            bag = {
                i["gift_key"]: i["quantity"]
                for i in inventory(
                    self.db, self.w.bag, "winner"
                )
            }

            self.assertEqual(bag, {
                self.key: 1,
                "rose": 2,
            })

            self.assertEqual(
                self.w.balance("payer"), 4700
            )

            self.assertEqual(
                self.w.count(self.w.settlements), 1
            )


if __name__ == "__main__":
    unittest.main()
