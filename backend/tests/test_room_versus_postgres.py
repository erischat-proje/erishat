"""Isolated PostgreSQL concurrency regression."""

import os
import unittest

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

from sqlalchemy import create_engine, insert, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

import test_room_versus_service as base

from app import room_versus_service as v
from app import room_versus_credit as credit
from app.room_versus_policy import VersusError
from app.room_versus_models import (
    RoomVersusBattle,
    RoomVersusCredit,
)

URL = os.getenv("ROOM_VERSUS_TEST_DATABASE_URL", "")


@unittest.skipUnless(URL, "Dedicated PostgreSQL CI required")
class RoomVersusPostgresTests(base.RoomVersusTests):

    def setUp(self):
        url = make_url(URL)

        if (
            url.drivername,
            url.host,
            url.port,
            url.database,
            url.username,
        ) != (
            "postgresql+psycopg",
            "127.0.0.1",
            5432,
            "versustest",
            "versustest",
        ) or url.query:
            raise RuntimeError(
                "Refusing non-isolated database"
            )

        control = create_engine(URL)
        self.addCleanup(control.dispose)

        schema = "versus_" + uuid4().hex

        with control.begin() as conn:
            conn.execute(text("CREATE SCHEMA " + schema))

        def drop():
            with control.begin() as conn:
                conn.execute(text(
                    "DROP SCHEMA " + schema + " CASCADE"
                ))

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
            base, "create_engine", return_value=engine
        ):
            super().setUp()

        self.factory = sessionmaker(bind=self.engine)

    def parallel(self, *jobs):
        barrier = Barrier(len(jobs))

        def run(fn):
            barrier.wait(timeout=8)

            with self.factory.begin() as db:
                return fn(db)

        with ThreadPoolExecutor(
            max_workers=len(jobs)
        ) as pool:
            futures = [pool.submit(run, fn) for fn in jobs]

            return [f.result(timeout=20) for f in futures]

    def test_parallel_invitation(self):

        def invite(db, left, right, actor):
            try:
                return v.invite(
                    db,left,right,actor,180
                ).id

            except VersusError as exc:
                self.assertEqual(
                    str(exc),"room_versus_busy"
                )
                return None

        results = self.parallel(
            lambda db: invite(db,"r1","r2","a"),
            lambda db: invite(db,"r2","r3","b"),
        )

        self.assertEqual(
            sum(x is not None for x in results),1
        )

        self.db.expire_all()
        self.assertEqual(len(self.reservations()),2)

    def test_parallel_opposite_scores(self):
        battle = self.running()

        bid = battle.id
        self.db.commit()

        def send(db,eid,rid,sender,target,amount):
            credit.lock_for_gift(db,rid)

            db.execute(insert(self.gifts),{
                "id":eid,
                "room_id":rid,
                "sender_id":sender,
                "recipient_id":target,
                "total_price":amount,
                "created_at":v.now(),
            })

            return credit.credit_room_gift(db,rid,eid)

        results = self.parallel(
            lambda db: send(db,1,"r1","normal","a",29),
            lambda db: send(db,2,"r2","c","b",500),
        )

        self.assertTrue(all(results))

        self.db.expire_all()

        row = self.db.get(RoomVersusBattle,bid)

        self.assertEqual(row.left_score,29)
        self.assertEqual(row.right_score,500)

    def test_parallel_duplicate_credit(self):
        battle = self.running()
        bid = battle.id

        self.gift(1,"r1","normal","a",100)
        self.db.commit()

        def send(db):
            return credit.credit_room_gift(db,"r1",1)

        results = self.parallel(send,send)

        self.assertEqual(
            sum(x is not None for x in results),1
        )

        self.db.expire_all()

        row = self.db.get(RoomVersusBattle,bid)

        self.assertEqual(row.left_score,100)

    def test_credit_rollback(self):
        battle = self.running()
        bid = battle.id

        self.db.commit()

        self.gift(1,"r1","normal","a",100)

        credit.credit_room_gift(
            self.db,"r1",1
        )

        self.db.rollback()

        self.assertIsNone(
            self.db.get(RoomVersusCredit,1)
        )

        self.assertEqual(
            self.db.get(RoomVersusBattle,bid).left_score,
            0,
        )

    def test_parallel_accept_and_cancel(self):
        battle = self.invite()
        bid = battle.id
        self.db.commit()

        def attempt(fn):
            try:
                return fn().status
            except VersusError as exc:
                self.assertEqual(
                    str(exc),"invitation_not_pending"
                )
                return None

        results = self.parallel(
            lambda db: attempt(
                lambda: v.decide(db,bid,"r2","b",True)
            ),
            lambda db: attempt(
                lambda: v.cancel(db,bid,"r1","a")
            ),
        )

        self.assertEqual(
            sum(x is not None for x in results),1
        )

        self.db.expire_all()

        row = self.db.get(RoomVersusBattle,bid)

        self.assertIn(
            row.status,("running","cancelled")
        )

        self.assertEqual(
            len(self.reservations()),
            2 if row.status=="running" else 0
        )
