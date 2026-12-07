import os
import unittest
from datetime import datetime, timezone
from uuid import uuid4
from threading import Barrier
from concurrent.futures import ThreadPoolExecutor
from sqlalchemy import (create_engine, MetaData, Table, Column, String, Integer, Boolean, DateTime, select, func, update)
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateSchema, DropSchema
from app.gift_bag_core import define_gift_bag_tables, apply_change, inventory, BagError
from app.gift_bag_transfer import transfer_market_item
from app.room_rain_market import market_key
from app.room_rain_market_registry import define_market_registry, register_market_item
from app.gift_bag_redeem import define_actions, redeem_market_item, RedeemError, extend

class RedeemTests(unittest.TestCase):
    database_url = 'sqlite://'
    def setUp(self):
        self.engine = create_engine(self.database_url)
        self.bind, self.schema = self.engine, None
        if self.engine.dialect.name == 'postgresql':
            self.schema = 'bag_redeem_' + uuid4().hex
            with self.engine.begin() as c:
                c.execute(CreateSchema(self.schema))
            self.bind = self.engine.execution_options(schema_translate_map={None:self.schema})
        m = MetaData()
        self.users = Table('users', m, Column('id', String(64), primary_key=True), Column('gender', String(16)), Column('is_active', Boolean), Column('lidya', Integer))
        self.rooms = Table('rooms', m, Column('id', String(64), primary_key=True), Column('owner_id', String(64)), Column('is_active', Boolean))
        self.cosmetics = Table('user_cosmetics', m, Column('user_id', String(64), primary_key=True), Column('cosmetic_type', String(32), primary_key=True), Column('asset_key', String(255), primary_key=True))
        self.leases = Table('cosmetic_leases', m, Column('user_id', String(64), primary_key=True), Column('cosmetic_type', String(32), primary_key=True), Column('asset_key', String(255), primary_key=True), Column('expires_at', DateTime(timezone=True)))
        self.room_leases = Table('room_appearance_leases', m, Column('room_id', String(64), primary_key=True), Column('asset_key', String(255), primary_key=True), Column('paid_until', DateTime(timezone=True)))
        self.bag = define_gift_bag_tables(m)
        self.registry, self.actions = define_market_registry(m), define_actions(m)
        m.create_all(self.bind)
        self.db = Session(self.bind)
        self.addCleanup(self.cleanup)
        self.now = datetime(2026, 1, 31, tzinfo=timezone.utc)
        self.frame = self.item('frame', 'frame-test.svg', 'months', 1, 'male')
        self.wall = self.item('room_wallpaper', 'wall-test', 'days', 7, None)
        self.market = {i['key']: i for i in (self.frame, self.wall)}
        with self.db.begin():
            self.db.execute(self.users.insert(), [dict(id='u1', gender='male', is_active=True, lidya=100), dict(id='u2', gender='female', is_active=True, lidya=200)])
            self.db.execute(self.rooms.insert(), [dict(id='r1', owner_id='u1', is_active=True), dict(id='r2', owner_id='u2', is_active=True)])
            for index, item in enumerate(self.market.values()):
                register_market_item(self.db, self.registry, item)
                apply_change(self.db, self.bag, operation_id='seed'+str(index), user_id='u1', gift_key=item['key'], delta=2)
            apply_change(self.db, self.bag, operation_id='seed-rose', user_id='u1', gift_key='rose', delta=2)
    def cleanup(self):
        self.db.close()
        if self.schema:
            with self.engine.begin() as c: c.execute(DropSchema(self.schema, cascade=True))
        self.engine.dispose()
    def item(self, kind, asset, unit, duration, gender):
        return dict(key=market_key(kind, asset, unit, duration), type=kind, asset_key=asset, duration_unit=unit, duration=duration, gender=gender, price=5200)
    def use(self, db=None, **overrides):
        params = dict(user_id='u1', request_id='use-1', item_key=self.frame['key'], room_id=None, market=self.market, now=self.now)
        params.update(overrides)
        return redeem_market_item(self.db if db is None else db, self.bag, self.registry, self.actions, self.users, self.cosmetics, self.leases, self.rooms, self.room_leases, **params)
    def stock(self, key=None, uid='u1'):
        return {i['gift_key']:i['quantity'] for i in inventory(self.db,self.bag,uid)}.get(key or self.frame['key'],0)
    def test_activate_and_retry(self):
        with self.db.begin():
            a,f = self.use(); self.assertTrue(f)
            self.assertEqual(a['expires_at'], '2026-02-28T00:00:00+00:00')
            self.assertEqual(self.use(), (a,False))
            self.assertEqual(self.stock(),1)
            self.assertEqual(self.db.scalar(select(self.users.c.lidya).where(self.users.c.id=='u1')),100)
    def test_extend_active(self):
        with self.db.begin():
            self.use()
            a,f = self.use(request_id='use-2')
            self.assertTrue(f); self.assertEqual(a['expires_at'],'2026-03-28T00:00:00+00:00')
            self.assertEqual(self.stock(),0)
    def test_empty_stock(self):
        with self.db.begin():
            self.use(); self.use(request_id='use-2')
            with self.assertRaises(BagError): self.use(request_id='use-3')
            self.assertEqual(self.db.scalar(select(func.count()).select_from(self.actions)),2)
    def test_conflicting_request(self):
        with self.db.begin():
            self.use()
            with self.assertRaises(RedeemError): self.use(item_key=self.wall['key'],room_id='r1')
            self.assertEqual(self.stock(self.wall['key']),2)
    def test_room_owner(self):
        with self.db.begin():
            with self.assertRaises(RedeemError): self.use(item_key=self.wall['key'],room_id='r2')
            self.assertEqual(self.stock(self.wall['key']),2)
            a,f = self.use(item_key=self.wall['key'],room_id='r1'); self.assertTrue(f)
            self.assertEqual(a['expires_at'],'2026-02-07T00:00:00+00:00')
            self.assertEqual(self.stock(self.wall['key']),1)
    def test_incompatible_gender(self):
        with self.db.begin():
            apply_change(self.db,self.bag,operation_id='seed-u2',user_id='u2',gift_key=self.frame['key'],delta=1)
            with self.assertRaises(RedeemError): self.use(user_id='u2')
            self.assertEqual(self.stock(uid='u2'),1)
    def test_delisted_item(self):
        with self.db.begin():
            with self.assertRaises(RedeemError): self.use(market={})
            self.assertEqual(self.stock(),2)
    def test_price_change(self):
        with self.db.begin():
            market = dict(self.market); market[self.frame['key']] = dict(self.frame,price=99999)
            self.assertTrue(self.use(market=market)[1])
    def test_permanent_ownership(self):
        with self.db.begin():
            self.db.execute(self.cosmetics.insert().values(user_id='u1',cosmetic_type='frame',asset_key='frame-test.svg'))
            with self.assertRaises(RedeemError): self.use()
            self.assertEqual(self.stock(),2)
    def test_rollback(self):
        with self.assertRaises(RuntimeError):
            with self.db.begin(): self.use(); raise RuntimeError('rollback')
        with self.db.begin():
            self.assertEqual(self.stock(),2)
            self.assertEqual(self.db.scalar(select(func.count()).select_from(self.leases)),0)
            self.assertTrue(self.use()[1])
    def test_normal_gift_bag_transfer(self):
        with self.db.begin():
            args=dict(sender_id='u1',recipient_id='u2',request_id='rose-send',item_key='rose',quantity=2,normal_catalog={'rose':100})
            self.assertTrue(transfer_market_item(self.db,self.bag,self.registry,self.users,**args))
            self.assertFalse(transfer_market_item(self.db,self.bag,self.registry,self.users,**args))
            self.assertEqual(self.stock('rose'),0); self.assertEqual(self.stock('rose','u2'),2)
            self.assertEqual(self.db.scalar(select(self.users.c.lidya).where(self.users.c.id=='u2')),200)

PG_URL = os.getenv('GIFT_BAG_TEST_DATABASE_URL')
@unittest.skipUnless(PG_URL,'PostgreSQL test database not configured')
class PostgresRedeemTests(RedeemTests):
    database_url = PG_URL
    def test_concurrent_retry(self):
        barrier=Barrier(8)
        def worker(i):
            with Session(self.bind) as db, db.begin():
                barrier.wait(timeout=20)
                return self.use(db=db)[1]
        with ThreadPoolExecutor(max_workers=8) as pool: results=list(pool.map(worker,range(8)))
        self.assertEqual(results.count(True),1); self.assertEqual(results.count(False),7)
        with self.db.begin(): self.assertEqual(self.stock(),1)

if __name__ == '__main__': unittest.main()
