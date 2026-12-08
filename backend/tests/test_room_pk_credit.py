import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from sqlalchemy import Boolean, Column, DateTime, Integer, MetaData, String, Table, create_engine, insert, select
from sqlalchemy.orm import Session
from app.room_pk_models import RoomPKBattle, RoomPKCredit
from app.room_pk_policy import MAX_SCORE
from app import room_pk_service as pk


class RoomPKCreditTests(unittest.TestCase):
    def setUp(self):
        m = MetaData()
        rooms = Table('rooms', m, Column('id', String, primary_key=True), Column('seat_count', Integer))
        users = Table('users', m, Column('id', String, primary_key=True))
        seats = Table('room_seats', m, Column('room_id', String), Column('user_id', String), Column('seat_number', Integer))
        members = Table('room_members', m, Column('room_id', String), Column('user_id', String), Column('ghost', Boolean))
        self.gifts = Table('room_gift_events', m, Column('id', Integer, primary_key=True), Column('room_id', String), Column('sender_id', String), Column('recipient_id', String), Column('total_price', Integer), Column('created_at', DateTime(timezone=True)))
        RoomPKBattle.__table__.to_metadata(m)
        RoomPKCredit.__table__.to_metadata(m)
        self.engine = create_engine('sqlite://')
        m.create_all(self.engine)
        self.db = Session(self.engine)
        self.db.execute(insert(rooms), [dict(id=r, seat_count=16) for r in ('r','other')])
        self.db.execute(insert(users), [dict(id=u) for u in 'abc'])
        self.db.execute(insert(members), [dict(room_id='r',user_id=u,ghost=False) for u in 'abc'])
        self.db.execute(insert(seats), [dict(room_id='r',user_id=u,seat_number=i) for i,u in enumerate('ab',1)])
        self.db.commit()
        self.t = datetime(2026,1,1,tzinfo=timezone.utc)
        clock = patch.object(pk, '_now', return_value=self.t)
        self.clock = clock.start(); self.addCleanup(clock.stop)
        self.id = pk.invite(self.db,'r','a','b',90).id
        pk.decide(self.db,'r',self.id,'b',True)
        self.db.commit()
        self.clock.return_value = self.t + timedelta(seconds=4)

    def tearDown(self):
        self.db.close(); self.engine.dispose()

    def gift(self, i, sender='c', recipient='a', price=100, room='r', at=None):
        self.db.execute(insert(self.gifts).values(id=i, room_id=room, sender_id=sender, recipient_id=recipient, total_price=price, created_at=at or self.clock.return_value))
        return pk.credit_room_gift(self.db,'r',i)

    def row(self):
        return self.db.get(RoomPKBattle,self.id)

    def test_both_sides_and_self_support(self):
        self.gift(1,price=1000); self.gift(2,sender='b',recipient='b',price=500)
        self.gift(3,sender='a',recipient='b',price=20)
        self.assertEqual((self.row().left_score,self.row().right_score),(1000,520))
        self.assertEqual(len(self.db.scalars(select(RoomPKCredit)).all()),3)

    def test_duplicate_credit(self):
        self.gift(1); self.db.commit()
        self.assertIsNone(pk.credit_room_gift(self.db,'r',1))
        self.assertEqual(self.row().left_score,100)

    def test_wrong_room_recipient_and_unknown(self):
        self.assertIsNone(self.gift(1,room='other'))
        self.assertIsNone(self.gift(2,recipient='c'))
        self.assertIsNone(pk.credit_room_gift(self.db,'r',999))
        self.assertEqual(self.row().left_score,0)

    def test_countdown_and_future_event(self):
        self.clock.return_value=self.t+timedelta(seconds=2)
        self.assertIsNone(self.gift(1))
        self.clock.return_value=self.t+timedelta(seconds=3)
        self.assertIsNone(pk.credit_room_gift(self.db,'r',1))
        self.assertIsNone(self.gift(2,at=self.t+timedelta(seconds=5)))
        self.assertIsNotNone(self.gift(3))

    def test_deadline_and_finalization(self):
        self.gift(1,price=123)
        self.clock.return_value=self.t+timedelta(seconds=93)
        self.assertIsNone(self.gift(2,recipient='b'))
        self.assertEqual((self.row().status,self.row().result),('finished','left'))
        self.assertEqual(pk.settle_room(self.db,'r').result,'left')
        self.assertNotEqual(pk.invite(self.db,'r','a','b',180).id,self.id)

    def test_draw(self):
        self.gift(1); self.gift(2,recipient='b')
        self.clock.return_value=self.t+timedelta(seconds=93)
        self.assertEqual(pk.settle_room(self.db,'r').result,'draw')

    def test_no_contest(self):
        self.clock.return_value=self.t+timedelta(seconds=93)
        self.assertEqual(pk.settle_room(self.db,'r').result,'no_contest')

    def test_right_win(self):
        self.gift(1,recipient='b')
        self.clock.return_value=self.t+timedelta(seconds=93)
        self.assertEqual(pk.settle_room(self.db,'r').result,'right')

    def test_rollback_atomicity(self):
        self.gift(1)
        self.db.rollback()
        self.assertEqual(self.row().left_score,0)
        self.assertIsNone(self.db.get(RoomPKCredit,'room_gift:1'))
        self.assertIsNone(pk.credit_room_gift(self.db,'r',1))

    def test_invalid_and_overflow(self):
        with self.assertRaises(pk.PKError): pk.credit_room_gift(self.db,'r',True)
        self.row().left_score=MAX_SCORE
        self.db.flush()
        with self.assertRaisesRegex(pk.PKError,'score_overflow'): self.gift(1)
        self.db.rollback()
        self.assertEqual(self.row().left_score,0)
