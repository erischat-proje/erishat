"""Dedicated isolated PostgreSQL concurrency tests."""

import os
import unittest

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

from sqlalchemy import create_engine, insert, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

import test_room_charisma_service as base

from app import room_charisma_service as ch

from app.room_charisma_models import (
    RoomCharismaState,
    RoomCharismaScore,
    RoomCharismaGiftCredit,
)

from app.room_charisma_policy import CharismaError


URL = os.getenv(
    "ROOM_CHARISMA_TEST_DATABASE_URL", ""
)


@unittest.skipUnless(
    URL, "Dedicated PostgreSQL CI required"
)
class RoomCharismaPostgresTests(
    base.RoomCharismaServiceTests
):

    def setUp(self):
        url = make_url(URL)

        expected = (
            "postgresql+psycopg",
            "127.0.0.1",
            5432,
            "charismatest",
            "charismatest",
        )

        actual = (
            url.drivername,
            url.host,
            url.port,
            url.database,
            url.username,
        )

        if actual != expected or url.query:
            raise RuntimeError(
                "Refusing non-isolated charisma database"
            )

        control = create_engine(URL)

        self.addCleanup(control.dispose)

        schema = "charisma_" + uuid4().hex

        with control.begin() as conn:
            conn.execute(
                text("CREATE SCHEMA " + schema)
            )

        def drop():
            with control.begin() as conn:
                conn.execute(
                    text(
                        "DROP SCHEMA "
                        + schema + " CASCADE"
                    )
                )

        self.addCleanup(drop)

        engine = create_engine(
            URL,
            connect_args={
                "options": (
                    "-csearch_path=" + schema
                    + " -cstatement_timeout=10000"
                    + " -clock_timeout=8000"
                )
            },
        )

        self.addCleanup(engine.dispose)

        with patch.object(
            base,
            "create_engine",
            return_value=engine,
        ):
            super().setUp()

        self.assertEqual(
            self.engine.dialect.name,
            "postgresql",
        )

        self.factory = sessionmaker(
            bind=self.engine
        )

    def parallel(self, *jobs):
        barrier = Barrier(len(jobs))

        def run(fn):
            barrier.wait(timeout=8)

            with self.factory.begin() as db:
                return fn(db)

        with ThreadPoolExecutor(
            max_workers=len(jobs)
        ) as executor:
            futures = [
                executor.submit(run, fn)
                for fn in jobs
            ]

            return [
                f.result(timeout=20)
                for f in futures
            ]

    def test_parallel_start_one_winner(self):

        def start(db):
            try:
                return ch.start(
                    db, "r", "owner", 15
                ).round_id

            except CharismaError as exc:
                self.assertEqual(
                    str(exc),
                    "charisma_already_active",
                )
                return None

        results = self.parallel(start, start)

        self.assertEqual(
            sum(r is not None for r in results),
            1,
        )

        self.db.expire_all()

        self.assertEqual(
            self.count(RoomCharismaState), 1
        )

    def test_parallel_duplicate_gift(self):
        self.start()
        self.gift(points=1000)
        self.db.commit()

        def credit(db):
            return ch.credit_room_gift(
                db, "r", 1
            ) is not None

        results = self.parallel(
            credit, credit
        )

        self.assertEqual(sum(results), 1)

        self.db.expire_all()

        self.assertEqual(
            ch.snapshot(
                self.db, "r"
            )["scores"],
            {"normal": "1000"},
        )

        self.assertEqual(
            self.count(
                RoomCharismaGiftCredit
            ), 1
        )

    def test_parallel_gifts_no_lost_scores(self):
        self.start()

        def gift(eid, amount):

            def run(db):
                ch._lock_room(db, "r")

                db.execute(
                    insert(self.gifts).values(
                        id=eid,
                        room_id="r",
                        sender_id="owner",
                        recipient_id="normal",
                        total_price=amount,
                        created_at=self.now,
                    )
                )

                return ch.credit_room_gift(
                    db, "r", eid
                ) is not None

            return run

        results = self.parallel(
            gift(1, 100),
            gift(2, 200),
            gift(3, 300),
        )

        self.assertEqual(
            results, [True, True, True]
        )

        self.db.expire_all()

        self.assertEqual(
            ch.snapshot(
                self.db, "r"
            )["scores"],
            {"normal": "600"},
        )

    def test_parallel_stop_and_gift(self):
        rid = self.start()

        self.gift(points=1000)
        self.db.commit()

        def credit(db):
            return ch.credit_room_gift(
                db, "r", 1
            ) is not None

        def stop(db):
            return ch.stop(
                db, "r", "owner", rid
            )

        results = self.parallel(
            credit, stop
        )

        self.assertTrue(results[1])

        self.db.expire_all()

        self.assertFalse(
            ch.snapshot(
                self.db, "r"
            )["active"]
        )

        self.assertEqual(
            self.count(RoomCharismaScore), 0
        )

        self.assertEqual(
            self.count(
                RoomCharismaGiftCredit
            ), 0
        )

    def test_parallel_moderator_revocation(self):
        self.grant()

        rid = self.start(actor="mod")

        def revoke(db):
            ch.set_moderator_permission(
                db, "r", "owner", "mod", False
            )
            return True

        def stop(db):
            try:
                return ch.stop(
                    db, "r", "mod", rid
                )

            except CharismaError as exc:
                self.assertEqual(
                    str(exc),
                    "charisma_forbidden",
                )
                return False

        results = self.parallel(
            revoke, stop
        )

        self.assertTrue(results[0])

        self.db.expire_all()

        self.assertFalse(
            ch.can_manage(
                self.db, "r", "mod"
            )
        )

        if results[1]:
            self.assertFalse(
                ch.snapshot(
                    self.db, "r"
                )["active"]
            )

        else:
            self.assertTrue(
                ch.snapshot(
                    self.db, "r"
                )["active"]
            )
