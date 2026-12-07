import os
import unittest

from uuid import uuid4
from threading import Barrier
from concurrent.futures import ThreadPoolExecutor

from sqlalchemy import (
    create_engine,
    MetaData,
    Table,
    Column,
    String,
    Integer,
    BigInteger,
    Boolean,
    Text,
    select,
    update,
    func,
)
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from app.gift_bag_core import (
    define_gift_bag_tables,
    inventory,
    BagError,
    MAX_STOCK,
)
from app.gift_bag_redeem import define_actions
from app.room_rain_market import market_key
from app.room_rain_market_registry import define_market_registry
from app.shop_gift_purchase import purchase_shop_gift


class ShopGiftTests(unittest.TestCase):

    database_url = "sqlite://"

    def setUp(self):

        self.engine = create_engine(self.database_url)
        self.bind = self.engine
        self.schema = None

        if self.engine.dialect.name == "postgresql":
            self.schema = "shop_gift_" + uuid4().hex

            with self.engine.begin() as c:
                c.execute(CreateSchema(self.schema))

            self.bind = self.engine.execution_options(
                schema_translate_map={None: self.schema}
            )

        m = MetaData()

        self.users = Table(
            "users",
            m,
            Column("id", String(64), primary_key=True),
            Column("gender", String(16)),
            Column("is_active", Boolean, nullable=False),
            Column("lidya", BigInteger, nullable=False),
        )

        self.ledger = Table(
            "ledger",
            m,
            Column("id", Integer, primary_key=True),
            Column("user_id", String(64)),
            Column("delta", BigInteger),
            Column("balance_after", BigInteger),
            Column("operation", String(64)),
            Column("actor_id", String(64)),
            Column("reference_id", String(128)),
            Column("details", Text),
        )

        self.receipts = Table(
            "test_spend_receipts",
            m,
            Column("operation_id", String(128), primary_key=True),
            Column("user_id", String(64)),
            Column("amount", BigInteger),
        )

        self.bag = define_gift_bag_tables(m)
        self.registry = define_market_registry(m)
        self.actions = define_actions(m)

        m.create_all(self.bind)

        self.db = Session(self.bind)
        self.addCleanup(self.cleanup)

        self.market = {}

        for months, price in [
            (1, 5200),
            (3, 15000),
            (6, 25000),
            (12, 45000),
        ]:
            key = market_key(
                "frame",
                "female-frame.webp",
                "months",
                months,
            )

            self.market[key] = dict(
                key=key,
                type="frame",
                asset_key="female-frame.webp",
                duration_unit="months",
                duration=months,
                gender="female",
                price=price,
            )

        self.key = next(iter(self.market))

        with self.db.begin():

            self.db.execute(
                self.users.insert(),
                [
                    dict(
                        id="buyer",
                        gender="male",
                        is_active=True,
                        lidya=20000,
                    ),
                    dict(
                        id="recipient",
                        gender="female",
                        is_active=True,
                        lidya=100,
                    ),
                    dict(
                        id="other",
                        gender="male",
                        is_active=True,
                        lidya=100,
                    ),
                    dict(
                        id="inactive",
                        gender="female",
                        is_active=False,
                        lidya=100,
                    ),
                ],
            )

    def cleanup(self):

        self.db.close()

        if self.schema:
            with self.engine.begin() as c:
                c.execute(DropSchema(self.schema, cascade=True))

        self.engine.dispose()

    def on_paid(self, db, uid, price, op):

        db.execute(
            self.receipts.insert().values(
                operation_id=op,
                user_id=uid,
                amount=price,
            )
        )

    def buy(self, db=None, **overrides):

        params = dict(
            sender_id="buyer",
            recipient_id="recipient",
            request_id="purchase-1",
            item_key=self.key,
            expected_price=5200,
            market=self.market,
            authorize=lambda db, item: None,
            on_paid=self.on_paid,
        )

        params.update(overrides)

        return purchase_shop_gift(
            self.db if db is None else db,
            self.bag,
            self.registry,
            self.actions,
            self.users,
            self.ledger,
            **params,
        )

    def balance(self, uid="buyer"):

        return self.db.scalar(
            select(self.users.c.lidya).where(
                self.users.c.id == uid
            )
        )

    def stock(self, uid="recipient", key=None):

        return {
            i["gift_key"]: i["quantity"]
            for i in inventory(self.db, self.bag, uid)
        }.get(key or self.key, 0)

    def count(self, table):

        return self.db.scalar(
            select(func.count()).select_from(table)
        )

    def assert_unchanged(self):

        self.assertEqual(self.balance(), 20000)
        self.assertEqual(self.balance("recipient"), 100)
        self.assertEqual(self.stock(), 0)
        self.assertEqual(self.count(self.ledger), 0)
        self.assertEqual(self.count(self.actions), 0)
        self.assertEqual(self.count(self.receipts), 0)
        self.assertEqual(self.count(self.registry), 0)
        self.assertEqual(self.count(self.bag.operations), 0)

    def test_direct_delivery(self):

        with self.db.begin():

            result, fresh = self.buy()

            self.assertTrue(fresh)
            self.assertEqual(result["spent"], 5200)
            self.assertEqual(result["delivery"], "gift_bag")
            self.assertEqual(result["duration"], 1)

            self.assertEqual(self.balance(), 14800)
            self.assertEqual(self.balance("recipient"), 100)

            self.assertEqual(self.stock(), 1)
            self.assertEqual(self.stock("buyer"), 0)

            self.assertEqual(self.count(self.ledger), 1)
            self.assertEqual(self.count(self.receipts), 1)

            ledger = self.db.execute(
                select(self.ledger)
            ).mappings().one()

            self.assertEqual(ledger["delta"], -5200)
            self.assertEqual(ledger["balance_after"], 14800)
            self.assertEqual(ledger["actor_id"], "buyer")

    def test_all_durations(self):

        for i, item in enumerate(self.market.values()):

            with self.db.begin():

                self.db.execute(
                    update(self.users)
                    .where(self.users.c.id == "buyer")
                    .values(lidya=100000)
                )

                result, fresh = self.buy(
                    request_id="duration-" + str(i),
                    item_key=item["key"],
                    expected_price=item["price"],
                )

                self.assertTrue(fresh)
                self.assertEqual(
                    result["duration"], item["duration"]
                )
                self.assertEqual(
                    self.balance(), 100000 - item["price"]
                )
                self.assertEqual(
                    self.stock(key=item["key"]), 1
                )

    def test_duplicate_request(self):

        with self.db.begin():

            result, fresh = self.buy()
            self.assertTrue(fresh)

        with self.db.begin():

            self.assertEqual(self.buy(), (result, False))

            self.assertEqual(self.stock(), 1)
            self.assertEqual(self.balance(), 14800)
            self.assertEqual(self.count(self.ledger), 1)
            self.assertEqual(self.count(self.receipts), 1)

    def test_duplicate_after_price_change(self):

        with self.db.begin():

            result, _ = self.buy()

        with self.db.begin():

            changed = dict(self.market)

            changed[self.key] = dict(
                self.market[self.key],
                price=6000,
            )

            self.assertEqual(
                self.buy(market=changed),
                (result, False),
            )

            self.assertEqual(self.balance(), 14800)
            self.assertEqual(self.stock(), 1)

    def test_delisted_retry(self):

        with self.db.begin():

            result, _ = self.buy()

        with self.db.begin():

            self.assertEqual(
                self.buy(market={}),
                (result, False),
            )

            self.assertEqual(self.count(self.ledger), 1)

    def test_request_conflict(self):

        with self.db.begin():

            self.buy()

            with self.assertRaises(BagError):
                self.buy(expected_price=1)

            with self.assertRaises(BagError):
                self.buy(recipient_id="other")

            self.assertEqual(self.stock(), 1)
            self.assertEqual(self.balance(), 14800)

    def test_wrong_price(self):

        with self.db.begin():

            with self.assertRaises(BagError):
                self.buy(expected_price=1)

            self.assert_unchanged()

    def test_invalid_price_type(self):

        with self.db.begin():

            for value in [True, -1, 0, "5200", 5200.0]:

                with self.assertRaises(BagError):
                    self.buy(expected_price=value)

            self.assert_unchanged()

    def test_unknown_item(self):

        with self.db.begin():

            with self.assertRaises(BagError):
                self.buy(item_key="market:unknown")

            self.assert_unchanged()

    def test_ordinary_gift_denied(self):

        with self.db.begin():

            with self.assertRaises(BagError):
                self.buy(item_key="rose")

            self.assert_unchanged()

    def test_self_gift(self):

        with self.db.begin():

            with self.assertRaises(BagError):
                self.buy(recipient_id="buyer")

            self.assert_unchanged()

    def test_wrong_gender(self):

        with self.db.begin():

            with self.assertRaises(BagError):
                self.buy(recipient_id="other")

            self.assert_unchanged()

    def test_missing_recipient(self):

        with self.db.begin():

            with self.assertRaises(BagError):
                self.buy(recipient_id="missing")

            self.assert_unchanged()

    def test_inactive_recipient(self):

        with self.db.begin():

            with self.assertRaises(BagError):
                self.buy(recipient_id="inactive")

            self.assert_unchanged()

    def test_insufficient_balance(self):

        with self.db.begin():

            self.db.execute(
                update(self.users)
                .where(self.users.c.id == "buyer")
                .values(lidya=5199)
            )

            with self.assertRaises(BagError):
                self.buy()

            self.assertEqual(self.balance(), 5199)
            self.assertEqual(self.stock(), 0)
            self.assertEqual(self.count(self.ledger), 0)
            self.assertEqual(self.count(self.actions), 0)
            self.assertEqual(self.count(self.registry), 0)

    def test_authorization_denial(self):

        def deny(db, item):
            raise PermissionError("Recipient blocked")

        with self.db.begin():

            with self.assertRaises(PermissionError):
                self.buy(authorize=deny)

            self.assert_unchanged()

    def test_inventory_failure_rollback(self):

        with self.db.begin():

            self.db.execute(
                self.bag.items.insert().values(
                    user_id="recipient",
                    gift_key=self.key,
                    quantity=MAX_STOCK,
                )
            )

            with self.assertRaises(BagError):
                self.buy()

            self.assertEqual(self.balance(), 20000)
            self.assertEqual(self.stock(), MAX_STOCK)
            self.assertEqual(self.count(self.ledger), 0)
            self.assertEqual(self.count(self.actions), 0)
            self.assertEqual(self.count(self.registry), 0)

    def test_spend_callback_failure(self):

        def fail(db, uid, price, op):

            self.on_paid(db, uid, price, op)

            raise RuntimeError("Spend failure")

        with self.db.begin():

            with self.assertRaises(RuntimeError):
                self.buy(on_paid=fail)

            self.assert_unchanged()

    def test_outer_rollback(self):

        with self.assertRaises(RuntimeError):

            with self.db.begin():

                self.buy()

                raise RuntimeError("Rollback")

        with self.db.begin():

            self.assert_unchanged()

            self.assertTrue(self.buy()[1])

    def test_multiple_gifts(self):

        with self.db.begin():

            self.buy(request_id="first")
            self.buy(request_id="second")

            self.assertEqual(self.stock(), 2)
            self.assertEqual(self.balance(), 9600)
            self.assertEqual(self.count(self.ledger), 2)
            self.assertEqual(self.count(self.receipts), 2)


PG_URL = os.getenv("GIFT_BAG_TEST_DATABASE_URL")


@unittest.skipUnless(
    PG_URL,
    "PostgreSQL test database not configured",
)
class PostgresShopGiftTests(ShopGiftTests):

    database_url = PG_URL

    def test_concurrent_duplicate(self):

        barrier = Barrier(8)

        def worker(i):

            with Session(self.bind) as db, db.begin():

                barrier.wait(timeout=20)

                return self.buy(db=db)[1]

        with ThreadPoolExecutor(max_workers=8) as pool:

            results = list(pool.map(worker, range(8)))

        self.assertEqual(results.count(True), 1)
        self.assertEqual(results.count(False), 7)

        with self.db.begin():

            self.assertEqual(self.stock(), 1)
            self.assertEqual(self.balance(), 14800)
            self.assertEqual(self.count(self.ledger), 1)
            self.assertEqual(self.count(self.receipts), 1)

    def test_concurrent_insufficient_balance(self):

        with self.db.begin():

            self.db.execute(
                update(self.users)
                .where(self.users.c.id == "buyer")
                .values(lidya=5200)
            )

        barrier = Barrier(2)

        def worker(i):

            try:

                with Session(self.bind) as db, db.begin():

                    barrier.wait(timeout=20)

                    return self.buy(
                        db=db,
                        request_id="parallel-" + str(i),
                    )[1]

            except BagError:

                return False

        with ThreadPoolExecutor(max_workers=2) as pool:

            results = list(pool.map(worker, range(2)))

        self.assertEqual(results.count(True), 1)
        self.assertEqual(results.count(False), 1)

        with self.db.begin():

            self.assertEqual(self.balance(), 0)
            self.assertEqual(self.stock(), 1)
            self.assertEqual(self.count(self.ledger), 1)


if __name__ == "__main__":
    unittest.main()
