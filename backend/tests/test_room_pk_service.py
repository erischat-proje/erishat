import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from sqlalchemy import Boolean, Column, Integer, MetaData, String, Table, create_engine, insert, update
from sqlalchemy.orm import Session
from app.room_pk_models import RoomPKBattle
from app.room_pk_policy import utc
from app import room_pk_service as pk


class RoomPKServiceTests(unittest.TestCase):
    def setUp(self):
        m = MetaData()
        rooms = Table('rooms', m, Column('id', String, primary_key=True), Column('seat_count', Integer))
        users = Table('users', m, Column('id', String, primary_key=True))
        self.seats = Table('room_seats', m, Column('room_id', String), Column('user_id', String), Column('seat_number', Integer))
        self.members = Table('room_members', m, Column('room_id', String), Column('user_id', String), Column('ghost', Boolean))
        RoomPKBattle.__table__.to_metadata(m)
        self.engine = create_engine('sqlite://')
        m.create_all(self.engine)
        self.db = Session(self.engine)
        self.db.execute(insert(rooms), [dict(id=r, seat_count=16) for r in ('r','other')])
        self.db.execute(insert(users), [dict(id=u) for u in 'abcd'])
        self.db.execute(insert(self.members), [dict(room_id='r',user_id=u,ghost=u=='d') for u in 'abcd'] + [dict(room_id='other',user_id='c',ghost=False)])
        self.db.execute(insert(self.seats), [dict(room_id='r',user_id=u,seat_number=i) for i,u in enumerate('abd',1)] + [dict(room_id='other',user_id='c',seat_number=1)])
        self.db.commit()
        self.now = datetime(2026,1,1,tzinfo=timezone.utc)
        self.clock = patch.object(pk, '_now', return_value=self.now)
        self.mock_now = self.clock.start()
        self.addCleanup(self.clock.stop)

    def tearDown(self):
        self.db.close(); self.engine.dispose()

    def invite(self, duration=90):
        row = pk.invite(self.db,'r','a','b',duration)
        self.db.commit()
        return row.id

    def test_candidates_exclude_self_listener_ghost_and_other_room(self):
        self.assertEqual(pk.candidates(self.db,'r','a'), ['b'])
        self.assertEqual(pk.candidates(self.db,'r','c'), [])
        with self.assertRaises(pk.PKError): pk.candidates(self.db,'other','a')

    def test_invalid_pair(self):
        for a,b,d in [('a','a',90),('c','a',90),('a','c',90),('a','d',90),('a','b',91),('a','b',True)]:
            with self.subTest(a=a,b=b,d=d), self.assertRaises(pk.PKError): pk.invite(self.db,'r',a,b,d)

    def test_accept_both_durations(self):
        for d in (90,180):
            i = self.invite(d)
            row = pk.decide(self.db,'r',i,'b',True)
            self.assertEqual(row.status,'running')
            self.assertEqual(utc(row.starts_at),self.now+timedelta(seconds=3))
            self.assertEqual(utc(row.ends_at)-utc(row.starts_at),timedelta(seconds=d))
            self.db.rollback()
            pk.cancel_invite(self.db,'r',i,'a'); self.db.commit()

    def test_no_second_battle(self):
        i=self.invite()
        with self.assertRaisesRegex(pk.PKError,'room_pk_busy'): pk.invite(self.db,'r','b','a',180)
        pk.decide(self.db,'r',i,'b',True)
        with self.assertRaisesRegex(pk.PKError,'room_pk_busy'): pk.invite(self.db,'r','a','b',90)

    def test_only_recipient_can_decide(self):
        i=self.invite()
        for u in ('a','c','d'):
            with self.assertRaises(pk.PKError): pk.decide(self.db,'r',i,u,True)
        with self.assertRaises(pk.PKError): pk.decide(self.db,'other',i,'b',True)
        self.assertEqual(pk.decide(self.db,'r',i,'b',False).status,'declined')
        with self.assertRaises(pk.PKError): pk.decide(self.db,'r',i,'b',True)

    def test_recheck_seats_on_accept(self):
        i=self.invite()
        self.db.execute(update(self.seats).where(self.seats.c.user_id=='a',self.seats.c.room_id=='r').values(user_id=None))
        self.assertEqual(pk.decide(self.db,'r',i,'b',True).status,'cancelled')

    def test_seat_change_allowed(self):
        i=self.invite()
        self.db.execute(update(self.seats).where(self.seats.c.user_id=='b').values(seat_number=12))
        self.assertEqual(pk.decide(self.db,'r',i,'b',True).status,'running')

    def test_expiry_and_replacement(self):
        i=self.invite()
        self.mock_now.return_value=self.now+timedelta(seconds=30)
        self.assertEqual(pk.decide(self.db,'r',i,'b',True).status,'expired')
        self.assertNotEqual(pk.invite(self.db,'r','b','a',90).id,i)

    def test_expired_pending_frees_room(self):
        i=self.invite()
        self.mock_now.return_value=self.now+timedelta(seconds=31)
        self.assertNotEqual(pk.invite(self.db,'r','a','b',90).id,i)
        self.assertEqual(self.db.get(RoomPKBattle,i).status,'expired')

    def test_cancel_only_sender(self):
        i=self.invite()
        with self.assertRaises(pk.PKError): pk.cancel_invite(self.db,'r',i,'b')
        self.assertEqual(pk.cancel_invite(self.db,'r',i,'a').status,'cancelled')

    def test_reject_non_boolean_decision(self):
        i=self.invite()
        with self.assertRaises(pk.PKError): pk.decide(self.db,'r',i,'b','true')
