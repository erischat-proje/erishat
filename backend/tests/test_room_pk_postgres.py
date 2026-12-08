"""Concurrency on isolated CI PostgreSQL only; never uses DATABASE_URL."""
import os
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4
from sqlalchemy import create_engine, insert, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker
import test_room_pk_credit as base
from app import room_pk_service as pk
from app.room_pk_models import RoomPKBattle, RoomPKCredit
from app.room_pk_recovery import recover_once

URL = os.getenv('ROOM_PK_TEST_DATABASE_URL', '')


@unittest.skipUnless(URL, 'Dedicated PostgreSQL CI database required')
class RoomPKPostgresTests(base.RoomPKCreditTests):
    def setUp(self):
        url = make_url(URL)
        if (url.drivername, url.host, url.port, url.database, url.username) != (
                'postgresql+psycopg', '127.0.0.1', 5432, 'pktest', 'pktest') or url.query:
            raise RuntimeError('Refusing non-isolated PK database')
        control = create_engine(URL)
        self.addCleanup(control.dispose)
        schema = 'pk_' + uuid4().hex
        with control.begin() as conn:
            conn.execute(text('CREATE SCHEMA ' + schema))
        def drop():
            with control.begin() as conn:
                conn.execute(text('DROP SCHEMA ' + schema + ' CASCADE'))
        self.addCleanup(drop)
        engine = create_engine(URL, connect_args={'options': '-csearch_path='+schema+' -cstatement_timeout=10000 -clock_timeout=8000'})
        self.addCleanup(engine.dispose)
        with patch.object(base, 'create_engine', return_value=engine):
            super().setUp()
        self.assertEqual(self.engine.dialect.name, 'postgresql')
        self.factory = sessionmaker(bind=self.engine)

    def parallel(self, *jobs):
        barrier = Barrier(len(jobs))
        def run(fn):
            barrier.wait(timeout=8)
            with self.factory.begin() as db:
                return fn(db)
        with ThreadPoolExecutor(max_workers=len(jobs)) as executor:
            futures = [executor.submit(run, fn) for fn in jobs]
            return [f.result(timeout=20) for f in futures]

    def test_parallel_invites_one_winner(self):
        self.clock.return_value = self.t + timedelta(seconds=93)
        pk.settle_room(self.db, 'r'); self.db.commit()
        def invite(db):
            try:
                return pk.invite(db, 'r', 'a', 'b', 90).id
            except pk.PKError as exc:
                self.assertEqual(str(exc), 'room_pk_busy')
                return None
        results = self.parallel(invite, invite)
        self.assertEqual(sum(r is not None for r in results), 1)
        self.db.expire_all()
        self.assertEqual(len(self.db.scalars(select(RoomPKBattle).where(RoomPKBattle.status=='pending')).all()), 1)

    def test_parallel_duplicate_canonical_credit(self):
        self.db.execute(insert(self.gifts).values(id=101,room_id='r',sender_id='c',recipient_id='a',total_price=100,created_at=self.clock.return_value))
        self.db.commit()
        def credit(db):
            return pk.credit_room_gift(db,'r',101) is not None
        self.assertEqual(sum(self.parallel(credit, credit)), 1)
        self.db.expire_all()
        self.assertEqual(self.row().left_score, 100)
        self.assertEqual(len(self.db.scalars(select(RoomPKCredit)).all()), 1)

    def test_parallel_gifts_no_lost_scores(self):
        def gift(i, recipient, price):
            def run(db):
                at, row = pk.gift_window(db,'r')
                self.assertIsNotNone(row)
                db.execute(insert(self.gifts).values(id=i,room_id='r',sender_id='c',recipient_id=recipient,total_price=price,created_at=at))
                return pk.credit_room_gift(db,'r',i,transaction_at=at) is not None
            return run
        self.assertEqual(self.parallel(gift(1,'a',100),gift(2,'a',200),gift(3,'b',150)),[True]*3)
        self.db.expire_all()
        self.assertEqual((self.row().left_score,self.row().right_score),(300,150))
        self.assertEqual(len(self.db.scalars(select(RoomPKCredit)).all()),3)

    def test_recovery_skips_locked_room_then_settles(self):
        self.clock.return_value = self.t + timedelta(seconds=92)
        at, battle = pk.gift_window(self.db,'r')
        self.assertIsNotNone(battle)
        self.db.execute(insert(self.gifts).values(id=101,room_id='r',sender_id='c',recipient_id='b',total_price=123,created_at=at))
        self.clock.return_value = self.t + timedelta(seconds=93)
        with ThreadPoolExecutor(max_workers=1) as executor:
            self.assertEqual(executor.submit(recover_once,self.factory).result(timeout=15),0)
        self.assertIsNotNone(pk.credit_room_gift(self.db,'r',101,transaction_at=at))
        self.db.commit()
        self.assertEqual(recover_once(self.factory),1)
        self.db.expire_all()
        self.assertEqual((self.row().status,self.row().result,self.row().right_score),('finished','right',123))
        self.assertEqual(recover_once(self.factory),0)

    def test_parallel_explicit_support_debits_once(self):
        from sqlalchemy import MetaData
        from app.room_pk_models import RoomPKSupportRequest
        from app import room_pk_support as support
        m = MetaData()
        m.reflect(bind=self.engine)
        RoomPKSupportRequest.__table__.to_metadata(m)
        m.create_all(self.engine)
        self.db.execute(text('ALTER TABLE users ADD COLUMN lidya BIGINT NOT NULL DEFAULT 1000'))
        self.db.commit()
        sig = support.signature('r', self.id, 'a', 'rose', 1, None)
        def send(db):
            pk._lock_room(db, 'r')
            db.execute(text("SELECT id FROM users WHERE id='c' FOR UPDATE"))
            req, previous = support.reserve(db, 'c', 'same-request', sig)
            if previous is not None:
                return previous
            at, battle = pk.gift_window(db, 'r')
            support.validate_window(battle, self.id, 'r', 'a', at)
            db.execute(text("UPDATE users SET lidya=lidya-100 WHERE id='c'"))
            db.execute(insert(self.gifts).values(id=101,room_id='r',sender_id='c',recipient_id='a',total_price=100,created_at=at))
            pk.credit_room_gift(db,'r',101,transaction_at=at)
            support.complete(req, {'total_price':100})
            return {'total_price':100}
        self.assertEqual(self.parallel(send,send), [{'total_price':100}]*2)
        self.db.expire_all()
        self.assertEqual(self.db.scalar(text("SELECT lidya FROM users WHERE id='c'")),900)
        self.assertEqual(self.row().left_score,100)
        self.assertEqual(len(self.db.scalars(select(RoomPKCredit)).all()),1)

    def test_parallel_pair_approvals_start_once(self):
        from app.room_pk_models import RoomPKInvitation
        from app import room_pk_pair as pair
        RoomPKInvitation.__table__.create(self.engine, checkfirst=True)
        self.clock.return_value=self.t+timedelta(seconds=93)
        pk.settle_room(self.db,'r')
        i=pair.invite(self.db,'r','c','a','b',180).id
        self.db.commit()
        def decide(actor):
            return lambda db: pair.decide(db,'r',i,actor,True).status
        self.assertCountEqual(self.parallel(decide('a'),decide('b')),['pending','running'])
        self.db.expire_all()
        row=self.db.get(RoomPKBattle,i)
        self.assertEqual((row.status,row.left_id,row.right_id),('running','a','b'))
        self.assertTrue(pair.view(self.db,row)['left_accepted'])
        self.assertTrue(pair.view(self.db,row)['right_accepted'])
        self.assertEqual(row.starts_at,self.t+timedelta(seconds=96))
