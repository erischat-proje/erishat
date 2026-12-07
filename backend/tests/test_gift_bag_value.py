import unittest
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.gift_bag_core import apply_change, inventory, BagError
from app.gift_bag_redeem import define_actions
from app.gift_bag_value import define_values, add_value, move_value, backed_quantity, begin_send, complete_send
import test_room_rain_wallet as wt


class ValueTests(unittest.TestCase):
    wallet_case = wt.WalletTests

    def setUp(self):
        self.w = self.wallet_case()
        self.w.setUp()
        self.addCleanup(self.w.tearDown)
        self.db = self.w.db
        self.values = define_values(self.w.rain[0].metadata)
        self.actions = define_actions(self.w.rain[0].metadata)
        self.values.create(self.w.bind)
        self.actions.create(self.w.bind)
        with self.db.begin():
            apply_change(self.db, self.w.bag, operation_id='seed', user_id='payer', gift_key='rose', delta=3)
            add_value(self.db, self.values, 'payer', 'rose', 50, 2)

    def send(self, db=None, **kw):
        db = self.db if db is None else db
        args = dict(uid='payer', recipient='winner', request_id='send1', scope='room:one', key='rose', price=50, quantity=1)
        args.update(kw)
        for uid in sorted(set([args['uid'], args['recipient']])):
            db.execute(select(self.w.users.c.id).where(self.w.users.c.id == uid).with_for_update()).scalar_one()
        op, prior = begin_send(db, self.w.bag, self.values, self.actions, **args)
        if prior is not None:
            return prior, False
        result = {'sent': True, 'total': args['price'] * args['quantity']}
        complete_send(db, self.actions, op, result)
        return result, True

    def stock(self, uid):
        return sum(i['quantity'] for i in inventory(self.db, self.w.bag, uid))

    def test_send_and_retry_even_if_price_changes(self):
        with self.db.begin():
            self.assertEqual(self.send(), ({'sent': True, 'total': 50}, True))
            self.assertEqual(self.send(price=100), ({'sent': True, 'total': 50}, False))
            self.assertEqual(self.stock('payer'), 2)
            self.assertEqual(backed_quantity(self.db, self.values, 'payer', 'rose', 50), 1)
            self.assertEqual(self.w.balance('payer'), 10000)

    def test_price_increase_and_unbacked_denied(self):
        with self.db.begin():
            for args in ({'price': 100}, {'quantity': 3}):
                with self.assertRaises(BagError):
                    self.send(**args)
            self.assertEqual(self.stock('payer'), 3)
            self.assertEqual(backed_quantity(self.db, self.values, 'payer', 'rose', 50), 2)

    def test_request_conflict(self):
        with self.db.begin():
            self.send()
            with self.assertRaises(BagError):
                self.send(scope='dm:other')
            self.assertEqual(self.stock('payer'), 2)

    def test_transfer_conserves_value(self):
        with self.db.begin():
            apply_change(self.db, self.w.bag, operation_id='move-out', user_id='payer', gift_key='rose', delta=-3)
            apply_change(self.db, self.w.bag, operation_id='move-in', user_id='winner', gift_key='rose', delta=3)
            move_value(self.db, self.values, 'payer', 'winner', 'rose', 3)
            self.assertEqual(backed_quantity(self.db, self.values, 'winner', 'rose', 50), 2)
            self.assertEqual(backed_quantity(self.db, self.values, 'payer', 'rose', 50), 0)
            self.assertEqual(self.stock('winner'), 3)
            with self.assertRaises(BagError):
                self.send(uid='winner', recipient='payer', quantity=3)

    def test_frozen_rain_settlement(self):
        from app.room_rain_wallet import settle_wallet_rain
        with self.db.begin():
            rain_id, _ = self.w.create(kind='gift', payload=[{'kind':'gift','gift_key':'rose','quantity':2}], catalog={'rose':75})
            self.w.plan(rain_id)
        with self.db.begin():
            args = (self.db, self.w.rain, self.w.settlements, self.w.operations, self.w.bag, self.w.users, self.w.ledger)
            self.assertTrue(settle_wallet_rain(*args, rain_id=rain_id, value_table=self.values)[1])
            self.assertFalse(settle_wallet_rain(*args, rain_id=rain_id, value_table=self.values)[1])
            self.assertEqual(self.stock('winner'), 2)
            self.assertEqual(backed_quantity(self.db, self.values, 'winner', 'rose', 75), 2)
            self.assertEqual(backed_quantity(self.db, self.values, 'winner', 'rose', 50), 0)
            self.assertEqual(self.w.balance('payer'), 9850)

    def test_transfer_service(self):
        from app.gift_bag_transfer import transfer_market_item
        from app.room_rain_market_registry import define_market_registry
        registry = define_market_registry(self.w.rain[0].metadata)
        registry.create(self.w.bind)
        args = dict(sender_id='payer', recipient_id='winner', request_id='move1', item_key='rose', quantity=1, normal_catalog={'rose':50}, value_table=self.values)
        with self.db.begin():
            self.assertTrue(transfer_market_item(self.db, self.w.bag, registry, self.w.users, **args))
            self.assertFalse(transfer_market_item(self.db, self.w.bag, registry, self.w.users, **args))
            self.assertEqual(backed_quantity(self.db, self.values, 'winner', 'rose', 50), 1)
            self.assertEqual(backed_quantity(self.db, self.values, 'payer', 'rose', 50), 1)

    def test_rollback(self):
        with self.assertRaises(RuntimeError):
            with self.db.begin():
                self.send()
                raise RuntimeError('rollback')
        with self.db.begin():
            self.assertEqual(self.stock('payer'), 3)
            self.assertTrue(self.send()[1])


@unittest.skipUnless(wt.PG_URL, 'PostgreSQL test database not configured')
class PostgresValueTests(ValueTests):
    wallet_case = wt.PostgresWalletTests

    def test_eight_retries(self):
        barrier = Barrier(8)
        def worker(_):
            with Session(self.w.bind) as db, db.begin():
                barrier.wait(timeout=30)
                return self.send(db)[1]
        with ThreadPoolExecutor(max_workers=8) as pool:
            result = list(pool.map(worker, range(8)))
        self.assertEqual(result.count(True), 1)
        with self.db.begin():
            self.assertEqual(self.stock('payer'), 2)
            self.assertEqual(backed_quantity(self.db, self.values, 'payer', 'rose', 50), 1)
