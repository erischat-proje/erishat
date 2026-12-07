import unittest

from sqlalchemy import (
    create_engine, MetaData,
    Table, Column, String, event, select,
)

from sqlalchemy.orm import Session

from app.gift_bag_core import (
    define_gift_bag_tables,
    apply_change,
    inventory,
    BagError,
    BagConflict,
    BagInsufficient,
)


class GiftBagCoreTest(unittest.TestCase):

    def setUp(self):
        self.engine = create_engine("sqlite://")

        @event.listens_for(self.engine, "connect")
        def connect(connection, _):
            connection.isolation_level = None
            connection.execute("PRAGMA foreign_keys=ON")

        @event.listens_for(self.engine, "begin")
        def begin(connection):
            connection.exec_driver_sql("BEGIN")

        metadata = MetaData()

        self.users = Table(
            "users",
            metadata,
            Column("id", String(64), primary_key=True),
        )

        self.tables = define_gift_bag_tables(metadata)

        metadata.create_all(self.engine)

        with self.engine.begin() as c:
            c.execute(
                self.users.insert(),
                [{"id": "u1"}, {"id": "u2"}],
            )

        self.db = Session(self.engine)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def change(
        self, op, delta,
        user="u1", gift="rose"
    ):
        return apply_change(
            self.db,
            self.tables,
            operation_id=op,
            user_id=user,
            gift_key=gift,
            delta=delta,
        )

    def stock(self, user="u1"):
        return {
            i["gift_key"]: i["quantity"]
            for i in inventory(
                self.db, self.tables, user
            )
        }

    def test_grant_and_merge(self):
        with self.db.begin():
            self.assertTrue(self.change("reward-1", 3))
            self.assertTrue(self.change("reward-2", 5))
            self.assertEqual(self.stock(), {"rose": 8})

    def test_duplicate_reward(self):
        with self.db.begin():
            self.assertTrue(self.change("reward-1", 3))
            self.assertFalse(self.change("reward-1", 3))
            self.assertEqual(self.stock(), {"rose": 3})

    def test_spend_and_duplicate(self):
        with self.db.begin():
            self.change("reward-1", 5)
            self.assertTrue(self.change("send-1", -2))
            self.assertFalse(self.change("send-1", -2))
            self.assertEqual(self.stock(), {"rose": 3})

    def test_insufficient(self):
        with self.db.begin():
            self.change("reward-1", 2)

            with self.assertRaises(BagInsufficient):
                self.change("send-1", -3)

            self.assertEqual(self.stock(), {"rose": 2})

            self.change("reward-2", 1)
            self.assertTrue(self.change("send-1", -3))
            self.assertEqual(self.stock(), {})

    def test_conflicting_operation(self):
        with self.db.begin():
            self.change("reward-1", 3)

            for user, gift, delta in (
                ("u2", "rose", 3),
                ("u1", "ring", 3),
                ("u1", "rose", 4),
            ):
                with self.assertRaises(BagConflict):
                    self.change(
                        "reward-1",
                        delta, user, gift
                    )

            self.assertEqual(self.stock(), {"rose": 3})
            self.assertEqual(self.stock("u2"), {})

    def test_account_isolation(self):
        with self.db.begin():
            self.change("reward-1", 3)
            self.change("reward-2", 8, "u2")

            self.assertEqual(self.stock(), {"rose": 3})
            self.assertEqual(self.stock("u2"), {"rose": 8})

    def test_multiple_gifts(self):
        with self.db.begin():
            self.change("reward-1", 3)
            self.change("reward-2", 2, gift="ring")

            self.assertEqual(
                self.stock(),
                {"rose": 3, "ring": 2},
            )

    def test_transaction_rollback(self):
        with self.assertRaises(RuntimeError):
            with self.db.begin():
                self.change("reward-1", 3)
                raise RuntimeError("Settlement failed")

        with self.db.begin():
            self.assertEqual(self.stock(), {})
            self.assertTrue(self.change("reward-1", 3))

    def test_invalid_quantity(self):
        with self.db.begin():
            for value in (
                True, False, 0, 1001,
                -1001, 1.5, "3", None
            ):
                with self.assertRaises(BagError):
                    self.change("invalid", value)

            self.assertEqual(self.stock(), {})

    def test_requires_transaction(self):
        with self.assertRaises(RuntimeError):
            self.change("reward-1", 3)

    def test_persistent_inventory(self):
        with self.db.begin():
            self.change("reward-1", 5)

        with Session(self.engine) as other:
            self.assertEqual(
                inventory(other, self.tables, "u1"),
                [{"gift_key": "rose", "quantity": 5}],
            )

    def test_delete_account_cleanup(self):
        with self.db.begin():
            self.change("reward-1", 5)

            self.db.execute(
                self.users.delete().where(
                    self.users.c.id == "u1"
                )
            )

            self.assertEqual(self.stock(), {})

            self.assertEqual(
                self.db.execute(
                    select(self.tables.operations)
                ).all(),
                [],
            )


if __name__ == "__main__":
    unittest.main()
