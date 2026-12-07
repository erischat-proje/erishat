import unittest

from unittest.mock import patch

from sqlalchemy import (
    create_engine,
    MetaData,
    Table,
    Column,
    Integer,
    select,
    update,
)

from sqlalchemy.orm import Session

from app.room_rain_sessions import (
    define_tables,
    create_funded_rain,
    join_rain,
    finalize_plan,
    RainConflict,
)


class RainSessionTest(unittest.TestCase):

    def setUp(self):
        self.engine = create_engine("sqlite://")

        metadata = MetaData()
        self.tables = define_tables(metadata)

        self.wallet = Table(
            "test_wallet",
            metadata,
            Column(
                "id",
                Integer,
                primary_key=True,
            ),
            Column("balance", Integer),
        )

        metadata.create_all(self.engine)

        with self.engine.begin() as c:
            c.execute(
                self.wallet.insert(),
                {"id": 1, "balance": 10000},
            )

        self.db = Session(self.engine)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def fund(self, db, rain_id, kind, payload):
        db.execute(
            update(self.wallet).values(
                balance=self.wallet.c.balance - 480
            )
        )

    def balance(self):
        return self.db.scalar(
            select(self.wallet.c.balance)
        )

    def create(self, request="request-1", **kwargs):
        options = {
            "room_id": "room-1",
            "payer_id": "payer",
            "request_id": request,
            "kind": "coin",
            "payload": 480,
            "catalog": {},
            "starts_ms": 100000,
            "fund": self.fund,
        }

        options.update(kwargs)

        return create_funded_rain(
            self.db, self.tables, **options
        )

    def join(self, rain_id, user="u1",
             now=100001, room="room-1"):
        return join_rain(
            self.db,
            self.tables,
            rain_id=rain_id,
            room_id=room,
            user_id=user,
            now_ms=now,
        )

    def finish(self, rain_id, now=115000):
        return finalize_plan(
            self.db,
            self.tables,
            rain_id=rain_id,
            now_ms=now,
        )

    def test_duplicate_purchase(self):
        with self.db.begin():
            a, fresh = self.create()
            self.assertTrue(fresh)

            b, fresh = self.create()

            self.assertEqual(a, b)
            self.assertFalse(fresh)
            self.assertEqual(self.balance(), 9520)

    def test_repeat_purchase(self):
        with self.db.begin():
            a, _ = self.create("first")
            b, _ = self.create("second")

            self.assertNotEqual(a, b)
            self.assertEqual(self.balance(), 9040)

    def test_conflicting_purchase(self):
        with self.db.begin():
            self.create()

            with self.assertRaises(RainConflict):
                self.create(payload=960)

            self.assertEqual(self.balance(), 9520)

    def test_funding_failure_rollback(self):
        def fail(db, *args):
            self.fund(db, *args)
            raise RuntimeError("Funding failed")

        with self.db.begin():
            with self.assertRaises(RuntimeError):
                self.create(fund=fail)

            self.assertEqual(self.balance(), 10000)

            self.assertTrue(self.create()[1])
            self.assertEqual(self.balance(), 9520)

    def test_outer_transaction_rollback(self):
        with self.assertRaises(RuntimeError):
            with self.db.begin():
                self.create()
                raise RuntimeError("Rollback")

        with self.db.begin():
            self.assertEqual(self.balance(), 10000)
            self.assertTrue(self.create()[1])

    def test_duplicate_click(self):
        with self.db.begin():
            rain_id, _ = self.create()

            self.assertTrue(self.join(rain_id))
            self.assertFalse(self.join(rain_id))

            result = self.finish(rain_id)

            self.assertEqual(
                result["awards"], {"u1": 480}
            )

            self.assertEqual(
                result["participant_count"], 1
            )

    def test_room_and_time_guards(self):
        with self.db.begin():
            rain_id, _ = self.create()

            for now, room in (
                (99999, "room-1"),
                (115000, "room-1"),
                (100001, "foreign"),
            ):
                with self.assertRaises(RainConflict):
                    self.join(
                        rain_id, now=now, room=room
                    )

            with self.assertRaises(RainConflict):
                self.finish(rain_id, 114999)

    def test_result_never_rerolled(self):
        with self.db.begin():
            rain_id, _ = self.create()

            for i in range(35):
                self.join(rain_id, str(i))

            result = self.finish(rain_id)

            self.assertEqual(
                len(result["awards"]), 15
            )

            self.assertEqual(
                sum(result["awards"].values()), 480
            )

        with self.db.begin():
            with patch(
                "app.room_rain_sessions.plan_coin",
                side_effect=AssertionError("Reroll"),
            ):
                self.assertEqual(
                    self.finish(rain_id),
                    result,
                )

            with self.assertRaises(RainConflict):
                self.join(rain_id)

    def test_empty_result(self):
        with self.db.begin():
            rain_id, _ = self.create()

            result = self.finish(rain_id)

            self.assertEqual(result["awards"], {})
            self.assertEqual(
                result["participant_count"], 0
            )

    def test_frozen_gift_catalogue(self):
        with self.db.begin():
            rain_id, _ = self.create(
                kind="gift",
                payload=[{
                    "kind": "gift",
                    "gift_key": "rose",
                    "quantity": 5,
                }],
                catalog={"rose": 100},
            )

            self.join(rain_id)
            result = self.finish(rain_id)

            self.assertEqual(result["total"], 500)

            reward = result["awards"]["u1"][0]

            self.assertEqual(reward["price"], 100)
            self.assertEqual(reward["quantity"], 5)


if __name__ == "__main__":
    unittest.main()
