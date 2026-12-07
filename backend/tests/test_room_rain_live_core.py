import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from sqlalchemy.orm import Session
import test_room_rain_wallet as wt
from app.room_rain_live_core import finish_empty
from app.room_rain_sessions import RainConflict

class RefundTests(unittest.TestCase):
    wallet_case = wt.WalletTests
    def setUp(self):
        self.w = self.wallet_case()
        self.w.setUp()
        self.addCleanup(self.w.tearDown)
    def refund(self, rid, db=None):
        w=self.w
        return finish_empty(w.db if db is None else db, w.rain, w.settlements, w.operations, w.users, w.ledger, rain_id=rid)
    def test_empty_coin(self):
        w=self.w
        with w.db.begin():
            rid,_=w.create()
            w.plan(rid, participant=False)
        with w.db.begin():
            self.assertTrue(self.refund(rid))
            self.assertFalse(self.refund(rid))
            self.assertEqual(w.balance('payer'),10000)
            self.assertEqual(w.balance('winner'),0)
    def test_empty_gift(self):
        w=self.w
        with w.db.begin():
            rid,_=w.create(kind='gift',payload=[{'kind':'gift','gift_key':'rose','quantity':2}],catalog={'rose':50})
            w.plan(rid, participant=False)
        with w.db.begin():
            self.assertTrue(self.refund(rid))
            self.assertEqual(w.balance('payer'),10000)
    def test_nonempty_denied(self):
        w=self.w
        with w.db.begin():
            rid,_=w.create()
            w.plan(rid)
        with w.db.begin():
            with self.assertRaises(RainConflict): self.refund(rid)
            self.assertEqual(w.balance('payer'),9520)
            self.assertTrue(w.settle(rid)[1])
    def test_unplanned_denied(self):
        w=self.w
        with w.db.begin():
            rid,_=w.create()
            with self.assertRaises(RainConflict): self.refund(rid)
            self.assertEqual(w.balance('payer'),9520)
    def test_rollback(self):
        w=self.w
        with w.db.begin():
            rid,_=w.create()
            w.plan(rid,participant=False)
        with self.assertRaises(RuntimeError):
            with w.db.begin():
                self.refund(rid)
                raise RuntimeError('rollback')
        with w.db.begin():
            self.assertEqual(w.balance('payer'),9520)
            self.assertTrue(self.refund(rid))

@unittest.skipUnless(wt.PG_URL, 'PostgreSQL not configured')
class PostgresRefundTests(RefundTests):
    wallet_case = wt.PostgresWalletTests
    def test_concurrent_refund(self):
        w=self.w
        with w.db.begin():
            rid,_=w.create()
            w.plan(rid,participant=False)
        barrier=Barrier(8)
        def work(_):
            with Session(w.bind) as db, db.begin():
                barrier.wait(timeout=20)
                return self.refund(rid,db)
        with ThreadPoolExecutor(max_workers=8) as pool:
            results=list(pool.map(work,range(8)))
        self.assertEqual(results.count(True),1)
        with w.db.begin(): self.assertEqual(w.balance('payer'),10000)
