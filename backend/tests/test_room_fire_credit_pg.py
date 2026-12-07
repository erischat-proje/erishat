import os
import unittest
from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor

URL = os.getenv("ROOM_FIRE_TEST_DATABASE_URL")


@unittest.skipUnless(URL, "PostgreSQL test database required")
class FireCreditPostgresTest(unittest.TestCase):

    def setUp(self):
        from sqlalchemy import create_engine
        from sqlalchemy.engine import make_url
        from app.room_fire_credit import install_room_fire_credit

        url = make_url(URL)

        assert url.host in (
            "localhost", "127.0.0.1", "::1"
        )
        assert url.database == "roomfire_test"

        self.engine = create_engine(URL)
        self.schema = "fire_" + uuid4().hex
        self.install = install_room_fire_credit

        self.addCleanup(self.engine.dispose)

        with self.engine.begin() as c:
            c.exec_driver_sql(
                f"CREATE SCHEMA {self.schema}"
            )

        self.addCleanup(self.drop_schema)

        with self.engine.begin() as c:
            self.scope(c)

            c.exec_driver_sql("""
                CREATE TABLE room_gift_events (
                    id BIGSERIAL PRIMARY KEY,
                    room_id VARCHAR(64),
                    total_price BIGINT NOT NULL
                )
            """)

            c.exec_driver_sql("""
                CREATE TABLE room_fire_states (
                    room_id VARCHAR(64) PRIMARY KEY,
                    gift_progress BIGINT NOT NULL
                        CHECK(gift_progress >= 0
                          AND gift_progress < 1500),
                    purple_rights BIGINT NOT NULL
                        CHECK(purple_rights >= 0),
                    updated_at TIMESTAMPTZ NOT NULL
                )
            """)

            self.insert(c, "a", 1499)
            self.install(c, enabled=True)

    def scope(self, c):
        c.exec_driver_sql(
            f"SET LOCAL search_path TO {self.schema}"
        )

    def drop_schema(self):
        with self.engine.begin() as c:
            c.exec_driver_sql(
                f"DROP SCHEMA {self.schema} CASCADE"
            )

    def insert(self, c, room, amount):
        from sqlalchemy import text

        c.execute(text("""
            INSERT INTO room_gift_events
            (room_id, total_price)
            VALUES (:room, :amount)
        """), {"room": room, "amount": amount})

    def gift(self, room, amount):
        with self.engine.begin() as c:
            self.scope(c)
            self.insert(c, room, amount)

    def state(self, room):
        from sqlalchemy import text

        with self.engine.begin() as c:
            self.scope(c)
            row = c.execute(text("""
                SELECT gift_progress, purple_rights
                FROM room_fire_states
                WHERE room_id = :room
            """), {"room": room}).first()

            return tuple(row) if row else None

    def test_threshold_and_remainder(self):
        self.gift("a", 800)
        self.gift("a", 700)
        self.assertEqual(self.state("a"), (0, 1))
        self.gift("a", 3200)
        self.assertEqual(self.state("a"), (200, 3))

    def test_room_isolation(self):
        self.gift("a", 2000)
        self.gift("b", 750)
        self.assertEqual(self.state("a"), (500, 1))
        self.assertEqual(self.state("b"), (750, 0))

    def test_rollback(self):
        with self.engine.connect() as c:
            tx = c.begin()
            self.scope(c)
            self.insert(c, "a", 3000)
            tx.rollback()

        self.assertIsNone(self.state("a"))

    def test_concurrent_gifts(self):
        with ThreadPoolExecutor(max_workers=8) as pool:
            list(pool.map(
                lambda _: self.gift("a", 500),
                range(8)
            ))

        self.assertEqual(self.state("a"), (1000, 2))

    def test_reinstall(self):
        self.gift("a", 1500)

        with self.engine.begin() as c:
            self.scope(c)
            self.install(c, enabled=True)

        self.gift("a", 1500)
        self.assertEqual(self.state("a"), (0, 2))

    def test_historical_gifts(self):
        self.assertIsNone(self.state("a"))
        self.gift("a", 1)
        self.assertEqual(self.state("a"), (1, 0))

    def test_zero_value(self):
        self.gift("a", 0)
        self.assertIsNone(self.state("a"))

    def test_disabled_credit(self):
        with self.engine.begin() as c:
            self.scope(c)
            self.assertFalse(self.install(c))

        self.gift("a",3000)
        self.assertIsNone(self.state("a"))

    def test_disable_and_reenable(self):
        self.gift("a",2250)
        self.assertEqual(self.state("a"),(750,1))

        with self.engine.begin() as c:
            self.scope(c)
            self.assertFalse(
                self.install(c,enabled=False)
            )

        self.gift("a",3000)
        self.assertEqual(self.state("a"),(750,1))

        with self.engine.begin() as c:
            self.scope(c)
            self.assertTrue(
                self.install(c,enabled=True)
            )

        self.gift("a",750)
        self.assertEqual(self.state("a"),(0,2))

    def test_credit_activation_flag(self):
        from unittest.mock import patch
        from app.room_fire_credit import credit_enabled

        with patch.dict(os.environ,{},clear=True):
            self.assertFalse(credit_enabled())

        for value in ("false","0","invalid",""):
            with patch.dict(os.environ,{
                "ROOM_FIRE_CREDIT_ENABLED":value
            }):
                self.assertFalse(credit_enabled())

        with patch.dict(os.environ,{
            "ROOM_FIRE_CREDIT_ENABLED":"true"
        }):
            self.assertTrue(credit_enabled())
