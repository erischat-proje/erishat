import os
import unittest

from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch

from sqlalchemy import (
    create_engine,
    MetaData,
    Table,
    Column,
    String,
    BigInteger,
    select,
    update,
    func,
)

from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema

from app.gift_bag_core import (
    define_gift_bag_tables,
    inventory,
    apply_change,
)

from app.room_rain_sessions import (
    define_tables,
    create_funded_rain,
    join_rain,
    finalize_plan,
    RainConflict,
)

from app.room_rain_settlement import (
    define_settlements,
    settle_rain,
)


class SettlementTests(unittest.TestCase):

    database_url = "sqlite://"

    def setUp(self):
        self.engine = create_engine(
            self.database_url
        )

        self.schema = None
        self.bind = self.engine

        if self.engine.dialect.name == "postgresql":
            self.schema = "rain_" + uuid4().hex

            with self.engine.begin() as c:
                c.execute(CreateSchema(self.schema))

            self.bind = self.engine.execution_options(
                schema_translate_map={
                    None: self.schema
                }
            )

        metadata = MetaData()

        self.users = Table(
            "users",
            metadata,
            Column(
                "id",
                String(64),
                primary_key=True,
            ),
            Column(
                "balance",
                BigInteger,
                nullable=False,
            ),
        )

        self.rain = define_tables(metadata)
        self.bag = define_gift_bag_tables(metadata)

        self.settlements = define_settlements(
            metadata,
            self.rain[0],
        )

        metadata.create_all(self.bind)

        with self.bind.begin() as c:
            c.execute(
                self.users.insert(),
                [
                    {"id": "payer", "balance": 10000},
                    {"id": "u1", "balance": 0},
                    {"id": "u2", "balance": 0},
                ],
            )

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

    def credit(self, db, uid, amount, operation_id):
        result = db.execute(
            update(self.users)
            .where(self.users.c.id == uid)
            .values(
                balance=self.users.c.balance + amount
            )
        )

        if result.rowcount != 1:
            raise RuntimeError("Missing wallet")

    def fund(self, db, rain_id, kind, payload):
        amount = (
            payload["pool"]
            if kind == "coin"
            else payload["total"]
        )

        result = db.execute(
            update(self.users)
            .where(
                self.users.c.id == "payer",
                self.users.c.balance >= amount,
            )
            .values(
                balance=self.users.c.balance - amount
            )
        )

        if result.rowcount != 1:
            raise RuntimeError("Insufficient balance")

    def prepare(self, kind="coin", users=("u1",)):
        payload = 480

        if kind == "gift":
            payload = [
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
            ]

        with self.db.begin():

            rain_id, fresh = create_funded_rain(
                self.db,
                self.rain,
                room_id="room-1",
                payer_id="payer",
                request_id=uuid4().hex,
                kind=kind,
                payload=payload,
                catalog={"rose": 50},
                starts_ms=100000,
                fund=self.fund,
            )

            self.assertTrue(fresh)

            for uid in users:
                join_rain(
                    self.db,
                    self.rain,
                    rain_id=rain_id,
                    room_id="room-1",
                    user_id=uid,
                    now_ms=100001,
                )

            finalize_plan(
                self.db,
                self.rain,
                rain_id=rain_id,
                now_ms=115000,
            )

        return rain_id

    def settle(self, rain_id, db=None):
        if db is None:
            db = self.db

        return settle_rain(
            db,
            self.rain,
            self.settlements,
            self.bag,
            rain_id=rain_id,
            credit_coin=self.credit,
        )

    def balance(self, uid):
        return self.db.scalar(
            select(self.users.c.balance)
            .where(self.users.c.id == uid)
        )

    def settlement_count(self):
        return self.db.scalar(
            select(func.count())
            .select_from(self.settlements)
        )

    def test_coin_exactly_once(self):
        rain_id = self.prepare()

        with self.db.begin():
            result, fresh = self.settle(rain_id)
            self.assertTrue(fresh)
            self.assertEqual(
                result["awards"], {"u1": 480}
            )

        with self.db.begin():
            result, fresh = self.settle(rain_id)
            self.assertFalse(fresh)
            self.assertEqual(self.balance("u1"), 480)
            self.assertEqual(self.balance("payer"), 9520)
            self.assertEqual(self.settlement_count(), 1)

    def test_mixed_gift_delivery(self):
        rain_id = self.prepare("gift")

        with self.db.begin():
            self.assertTrue(self.settle(rain_id)[1])
            self.assertFalse(self.settle(rain_id)[1])

            self.assertEqual(self.balance("u1"), 200)
            self.assertEqual(self.balance("payer"), 9650)

            self.assertEqual(
                inventory(self.db, self.bag, "u1"),
                [
                    {
                        "gift_key": "rose",
                        "quantity": 3,
                    }
                ],
            )

            self.assertEqual(self.settlement_count(), 1)

    def test_failed_delivery_atomic_rollback(self):
        rain_id = self.prepare("gift")

        def fail_after_inventory(*args, **kwargs):
            apply_change(*args, **kwargs)
            raise RuntimeError("Injected failure")

        with self.db.begin():
            with patch(
                "app.room_rain_settlement.apply_change",
                side_effect=fail_after_inventory,
            ):
                with self.assertRaises(RuntimeError):
                    self.settle(rain_id)

            self.assertEqual(self.balance("u1"), 0)
            self.assertEqual(self.settlement_count(), 0)

            self.assertEqual(
                inventory(self.db, self.bag, "u1"),
                [],
            )

        with self.db.begin():
            self.assertTrue(self.settle(rain_id)[1])
            self.assertEqual(self.balance("u1"), 200)
            self.assertEqual(
                inventory(self.db, self.bag, "u1")[0]
                ["quantity"],
                3,
            )

    def test_outer_rollback(self):
        rain_id = self.prepare("gift")

        with self.assertRaises(RuntimeError):
            with self.db.begin():
                self.settle(rain_id)
                raise RuntimeError("Outer rollback")

        with self.db.begin():
            self.assertEqual(self.balance("u1"), 0)
            self.assertEqual(self.settlement_count(), 0)

            self.assertEqual(
                inventory(self.db, self.bag, "u1"),
                [],
            )

            self.assertTrue(self.settle(rain_id)[1])

    def test_empty_rain_protected(self):
        rain_id = self.prepare(users=())

        with self.db.begin():
            with self.assertRaises(RainConflict):
                self.settle(rain_id)

            self.assertEqual(self.settlement_count(), 0)
            self.assertEqual(self.balance("payer"), 9520)

    def test_transaction_required(self):
        rain_id = self.prepare()

        with self.assertRaises(RuntimeError):
            self.settle(rain_id)

    def test_multiple_winners_conservation(self):
        rain_id = self.prepare(
            users=("u1", "u2")
        )

        with self.db.begin():
            self.assertTrue(self.settle(rain_id)[1])

            total = (
                self.balance("u1")
                + self.balance("u2")
            )

            self.assertEqual(total, 480)

    def test_forged_winner_rejected(self):
        rain_id = self.prepare()

        with self.db.begin():
            sessions = self.rain[0]

            import json

            self.db.execute(
                update(sessions)
                .where(sessions.c.id == rain_id)
                .values(
                    result=json.dumps({
                        "kind": "coin",
                        "pool": 480,
                        "participant_count": 1,
                        "awards": {"u2": 480},
                    })
                )
            )

            with self.assertRaises(RainConflict):
                self.settle(rain_id)

            self.assertEqual(self.balance("u2"), 0)
            self.assertEqual(self.settlement_count(), 0)


PG_URL = os.environ.get(
    "GIFT_BAG_TEST_DATABASE_URL"
)


@unittest.skipUnless(
    PG_URL,
    "PostgreSQL test database not configured",
)
class PostgresSettlementTests(SettlementTests):

    database_url = PG_URL

    def test_concurrent_settlement(self):
        rain_id = self.prepare("gift")

        barrier = Barrier(8)

        def worker(index):
            with Session(self.bind) as db:
                with db.begin():
                    barrier.wait(timeout=20)

                    return self.settle(
                        rain_id,
                        db=db,
                    )[1]

        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(worker, range(8)))

        self.assertEqual(results.count(True), 1)
        self.assertEqual(results.count(False), 7)

        with self.db.begin():
            self.assertEqual(self.balance("u1"), 200)
            self.assertEqual(self.settlement_count(), 1)
            self.assertEqual(
                inventory(self.db, self.bag, "u1")[0]
                ["quantity"],
                3,
            )


if __name__ == "__main__":
    unittest.main()
