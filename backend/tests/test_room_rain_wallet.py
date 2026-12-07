import os
import unittest

from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

from sqlalchemy import (
    create_engine, MetaData, Table,
    Column, String, Integer, BigInteger,
    Boolean, Text, select, update, func,
)

from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from app.gift_bag_core import (
    define_gift_bag_tables,
    inventory,
)

from app.room_rain_sessions import (
    define_tables,
    create_funded_rain,
    join_rain,
    finalize_plan,
    RainConflict,
)

from app.room_rain_settlement import define_settlements

from app.room_rain_wallet import (
    define_wallet_operations,
    create_wallet_rain,
    settle_wallet_rain,
    RainWalletError,
)


class WalletTests(unittest.TestCase):

    database_url = "sqlite://"

    def setUp(self):
        self.engine = create_engine(self.database_url)
        self.bind = self.engine
        self.schema = None

        if self.engine.dialect.name == "postgresql":
            self.schema = "rain_wallet_" + uuid4().hex

            with self.engine.begin() as c:
                c.execute(CreateSchema(self.schema))

            self.bind = self.engine.execution_options(
                schema_translate_map={
                    None: self.schema
                }
            )

        md = MetaData()

        self.users = Table(
            "users", md,
            Column(
                "id", String(64),
                primary_key=True,
            ),
            Column("lidya", BigInteger, nullable=False),
            Column("lidya_gem", BigInteger, nullable=False),
            Column("is_active", Boolean, nullable=False),
        )

        self.ledger = Table(
            "system_lidya_ledger", md,
            Column(
                "id", Integer,
                primary_key=True,
                autoincrement=True,
            ),
            Column("user_id", String(64)),
            Column("delta", BigInteger),
            Column("balance_after", BigInteger),
            Column("operation", String(64)),
            Column("actor_id", String(64)),
            Column("reference_id", String(128)),
            Column("details", Text),
        )

        self.rain = define_tables(md)
        self.bag = define_gift_bag_tables(md)

        self.settlements = define_settlements(
            md, self.rain[0]
        )

        self.operations = define_wallet_operations(
            md, self.rain[0]
        )

        md.create_all(self.bind)

        with self.bind.begin() as c:
            c.execute(self.users.insert(), [
                {
                    "id": "payer",
                    "lidya": 10000,
                    "lidya_gem": 123,
                    "is_active": True,
                },
                {
                    "id": "winner",
                    "lidya": 0,
                    "lidya_gem": 456,
                    "is_active": True,
                },
            ])

        self.db = Session(self.bind)

    def tearDown(self):
        self.db.close()

        if self.schema:
            with self.engine.begin() as c:
                c.execute(
                    DropSchema(
                        self.schema,
                        cascade=True,
                    )
                )

        self.engine.dispose()

    def create(self, **options):
        args = {
            "room_id": "room-1",
            "payer_id": "payer",
            "request_id": "request-1",
            "kind": "coin",
            "payload": 480,
            "catalog": {},
            "starts_ms": 100000,
        }

        args.update(options)

        return create_wallet_rain(
            self.db,
            self.rain,
            self.operations,
            self.users,
            self.ledger,
            **args,
        )

    def plan(self, rain_id, participant=True):
        if participant:
            join_rain(
                self.db,
                self.rain,
                rain_id=rain_id,
                room_id="room-1",
                user_id="winner",
                now_ms=100001,
            )

        finalize_plan(
            self.db,
            self.rain,
            rain_id=rain_id,
            now_ms=115000,
        )

    def settle(self, rain_id, db=None):
        if db is None:
            db = self.db

        return settle_wallet_rain(
            db,
            self.rain,
            self.settlements,
            self.operations,
            self.bag,
            self.users,
            self.ledger,
            rain_id=rain_id,
        )

    def balance(self, uid):
        return self.db.scalar(
            select(self.users.c.lidya)
            .where(self.users.c.id == uid)
        )

    def count(self, table):
        return self.db.scalar(
            select(func.count())
            .select_from(table)
        )

    def test_purchase_and_reward_once(self):
        with self.db.begin():
            rain_id, fresh = self.create()

            self.assertTrue(fresh)
            self.assertEqual(
                self.create(), (rain_id, False)
            )

            self.assertEqual(
                self.balance("payer"), 9520
            )

            self.plan(rain_id)

        with self.db.begin():
            self.assertTrue(self.settle(rain_id)[1])
            self.assertFalse(self.settle(rain_id)[1])

            self.assertEqual(
                self.balance("winner"), 480
            )

            self.assertEqual(
                self.count(self.ledger), 2
            )

            self.assertEqual(
                self.count(self.operations), 2
            )

            self.assertEqual(
                self.db.scalar(
                    select(func.sum(self.ledger.c.delta))
                ),
                0,
            )

            gems = dict(self.db.execute(
                select(
                    self.users.c.id,
                    self.users.c.lidya_gem,
                )
            ).all())

            self.assertEqual(gems, {
                "payer": 123,
                "winner": 456,
            })

    def test_insufficient_balance(self):
        with self.db.begin():
            self.db.execute(
                update(self.users)
                .where(self.users.c.id == "payer")
                .values(lidya=100)
            )

            with self.assertRaises(RainWalletError):
                self.create()

            self.assertEqual(
                self.balance("payer"), 100
            )

            self.assertEqual(
                self.count(self.rain[0]), 0
            )

            self.assertEqual(
                self.count(self.ledger), 0
            )

            self.assertEqual(
                self.count(self.operations), 0
            )

    def test_gift_and_lidya(self):
        with self.db.begin():
            rain_id, _ = self.create(
                kind="gift",
                payload=[
                    {
                        "kind": "coin",
                        "price": 100,
                        "quantity": 2,
                    },
                    {
                        "kind": "gift",
                        "gift_key": "rose",
                        "quantity": 3,
                    },
                ],
                catalog={"rose": 50},
            )

            self.plan(rain_id)

        with self.db.begin():
            self.assertTrue(self.settle(rain_id)[1])
            self.assertFalse(self.settle(rain_id)[1])

            self.assertEqual(
                self.balance("payer"), 9650
            )

            self.assertEqual(
                self.balance("winner"), 200
            )

            self.assertEqual(
                inventory(self.db, self.bag, "winner"),
                [{
                    "gift_key": "rose",
                    "quantity": 3,
                }],
            )

            self.assertEqual(
                self.count(self.ledger), 2
            )

    def test_outer_rollback(self):
        with self.assertRaises(RuntimeError):
            with self.db.begin():
                self.create()
                raise RuntimeError("Rollback purchase")

        with self.db.begin():
            self.assertEqual(
                self.balance("payer"), 10000
            )

            self.assertEqual(
                self.count(self.ledger), 0
            )

            self.assertEqual(
                self.count(self.operations), 0
            )

            rain_id, _ = self.create()
            self.plan(rain_id)

        with self.assertRaises(RuntimeError):
            with self.db.begin():
                self.settle(rain_id)
                raise RuntimeError("Rollback reward")

        with self.db.begin():
            self.assertEqual(
                self.balance("winner"), 0
            )

            self.assertEqual(
                self.count(self.ledger), 1
            )

            self.assertEqual(
                self.count(self.settlements), 0
            )

            self.assertTrue(self.settle(rain_id)[1])

    def test_unfunded_reward_denied(self):
        with self.db.begin():
            rain_id, _ = create_funded_rain(
                self.db,
                self.rain,
                room_id="room-1",
                payer_id="payer",
                request_id="unfunded",
                kind="coin",
                payload=480,
                catalog={},
                starts_ms=100000,
                fund=lambda *args: None,
            )

            self.plan(rain_id)

        with self.db.begin():
            with self.assertRaises(RainWalletError):
                self.settle(rain_id)

            self.assertEqual(
                self.balance("winner"), 0
            )

            self.assertEqual(
                self.count(self.ledger), 0
            )

    def test_empty_rain_remains_pending(self):
        with self.db.begin():
            rain_id, _ = self.create()
            self.plan(rain_id, participant=False)

        with self.db.begin():
            with self.assertRaises(RainConflict):
                self.settle(rain_id)

            self.assertEqual(
                self.count(self.settlements), 0
            )

            self.assertEqual(
                self.count(self.operations), 1
            )

    def test_inactive_payer_denied(self):
        with self.db.begin():
            self.db.execute(
                update(self.users)
                .where(self.users.c.id == "payer")
                .values(is_active=False)
            )

            with self.assertRaises(RainWalletError):
                self.create()

            self.assertEqual(
                self.balance("payer"), 10000
            )

            self.assertEqual(
                self.count(self.operations), 0
            )


PG_URL = os.environ.get(
    "GIFT_BAG_TEST_DATABASE_URL"
)


@unittest.skipUnless(
    PG_URL,
    "PostgreSQL test database not configured",
)
class PostgresWalletTests(WalletTests):

    database_url = PG_URL

    def test_concurrent_reward(self):
        with self.db.begin():
            rain_id, _ = self.create()
            self.plan(rain_id)

        barrier = Barrier(8)

        def worker(index):
            with Session(self.bind) as db:
                with db.begin():
                    barrier.wait(timeout=20)
                    return self.settle(
                        rain_id, db=db
                    )[1]

        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(worker, range(8)))

        self.assertEqual(results.count(True), 1)
        self.assertEqual(results.count(False), 7)

        with self.db.begin():
            self.assertEqual(
                self.balance("winner"), 480
            )

            self.assertEqual(
                self.count(self.ledger), 2
            )

            self.assertEqual(
                self.count(self.operations), 2
            )


if __name__ == "__main__":
    unittest.main()
