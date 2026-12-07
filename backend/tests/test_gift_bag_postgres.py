import os
import unittest

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

from sqlalchemy import (
    create_engine, MetaData, Table,
    Column, String, select,
)

from sqlalchemy.schema import CreateSchema, DropSchema
from sqlalchemy.orm import Session

from app.gift_bag_core import (
    define_gift_bag_tables,
    apply_change,
    inventory,
    BagInsufficient,
    BagConflict,
)

DATABASE = os.getenv("GIFT_BAG_TEST_DATABASE_URL")


@unittest.skipUnless(
    DATABASE,
    "Dedicated PostgreSQL test database required",
)
class GiftBagPostgresTest(unittest.TestCase):

    def setUp(self):
        self.engine = create_engine(
            DATABASE,
            pool_pre_ping=True,
            connect_args={
                "options":
                    "-c lock_timeout=10000 "
                    "-c statement_timeout=20000"
            },
        )

        self.schema = "gift_bag_test_" + uuid4().hex
        metadata = MetaData(schema=self.schema)

        users = Table(
            "users",
            metadata,
            Column("id", String(64), primary_key=True),
        )

        self.tables = define_gift_bag_tables(metadata)

        with self.engine.begin() as connection:
            connection.execute(CreateSchema(self.schema))
            metadata.create_all(connection)

            connection.execute(
                users.insert(),
                [{"id": "u1"}, {"id": "u2"}],
            )

    def tearDown(self):
        try:
            with self.engine.begin() as connection:
                connection.execute(
                    DropSchema(
                        self.schema,
                        cascade=True,
                        if_exists=True,
                    )
                )
        finally:
            self.engine.dispose()

    def change(self, db, op, delta, user="u1"):
        return apply_change(
            db,
            self.tables,
            operation_id=op,
            user_id=user,
            gift_key="rose",
            delta=delta,
        )

    def grant(self, quantity):
        with Session(self.engine) as db:
            with db.begin():
                self.change(db, "initial", quantity)

    def stock(self, user="u1"):
        with Session(self.engine) as db:
            rows = inventory(db, self.tables, user)
            return sum(i["quantity"] for i in rows)

    def operation_count(self):
        with Session(self.engine) as db:
            return len(
                db.execute(
                    select(self.tables.operations)
                ).all()
            )

    def concurrent(self, operations):
        barrier = Barrier(len(operations))

        def worker(operation):
            op, delta, user = operation

            try:
                with Session(self.engine) as db:
                    with db.begin():
                        barrier.wait(timeout=10)

                        result = self.change(
                            db, op, delta, user
                        )

                return "applied" if result else "duplicate"

            except BagInsufficient:
                return "insufficient"

            except BagConflict:
                return "conflict"

        with ThreadPoolExecutor(
            max_workers=len(operations)
        ) as executor:
            return list(
                executor.map(worker, operations)
            )

    def test_duplicate_concurrent_grant(self):
        results = self.concurrent([
            ("reward-1", 5, "u1"),
            ("reward-1", 5, "u1"),
        ])

        self.assertCountEqual(
            results, ["applied", "duplicate"]
        )
        self.assertEqual(self.stock(), 5)
        self.assertEqual(self.operation_count(), 1)

    def test_concurrent_grants_merge(self):
        results = self.concurrent([
            ("reward-1", 5, "u1"),
            ("reward-2", 7, "u1"),
        ])

        self.assertEqual(results, ["applied", "applied"])
        self.assertEqual(self.stock(), 12)

    def test_concurrent_overspend(self):
        self.grant(5)

        results = self.concurrent([
            ("send-1", -4, "u1"),
            ("send-2", -4, "u1"),
        ])

        self.assertCountEqual(
            results, ["applied", "insufficient"]
        )

        self.assertEqual(self.stock(), 1)
        self.assertEqual(self.operation_count(), 2)

    def test_duplicate_concurrent_spend(self):
        self.grant(5)

        results = self.concurrent([
            ("send-1", -3, "u1"),
            ("send-1", -3, "u1"),
        ])

        self.assertCountEqual(
            results, ["applied", "duplicate"]
        )

        self.assertEqual(self.stock(), 2)

    def test_cross_account_conflict(self):
        results = self.concurrent([
            ("reward-1", 5, "u1"),
            ("reward-1", 5, "u2"),
        ])

        self.assertCountEqual(
            results, ["applied", "conflict"]
        )

        self.assertEqual(
            self.stock("u1") + self.stock("u2"), 5
        )

        self.assertEqual(self.operation_count(), 1)

    def test_transaction_rollback(self):
        with Session(self.engine) as db:
            with self.assertRaises(RuntimeError):
                with db.begin():
                    self.change(db, "reward-1", 5)
                    raise RuntimeError("Rollback")

        self.assertEqual(self.stock(), 0)
        self.assertEqual(self.operation_count(), 0)

        with Session(self.engine) as db:
            with db.begin():
                self.assertTrue(
                    self.change(db, "reward-1", 5)
                )

        self.assertEqual(self.stock(), 5)


if __name__ == "__main__":
    unittest.main()
