from datetime import timedelta
from unittest import TestCase
from sqlalchemy import insert, update, select
import test_room_pk_service as base
from app.room_pk_models import RoomPKBattle, RoomPKInvitation
from app import room_pk_service as pk, room_pk_pair as pair
from app.room_pk_policy import utc


class RoomPKPairTests(TestCase):
    setUp = base.RoomPKServiceTests.setUp
    tearDown = base.RoomPKServiceTests.tearDown

    def prepare(self):
        RoomPKInvitation.__table__.create(self.engine, checkfirst=True)

    def create(self, organizer='c', left='a', right='b', duration=90):
        self.prepare()
        row = pair.invite(self.db, 'r', organizer, left, right, duration)
        self.db.commit()
        return row.id

    def test_unseated_organizer_selects_both(self):
        self.assertEqual(pair.candidates(self.db,'r','c'),['a','b'])
        self.assertEqual(pair.candidates(self.db,'r','a'),['a','b'])
        with self.assertRaises(pk.PKError): pair.candidates(self.db,'r','d')
        i = self.create()
        row = self.db.get(RoomPKBattle,i)
        self.assertEqual((row.left_id,row.right_id),('a','b'))
        self.assertEqual(pair.view(self.db,row),dict(organizer_id='c',left_accepted=False,right_accepted=False,pair_invite=True))
        with self.assertRaises(pk.PKError): pair.decide(self.db,'r',i,'c',True)
        self.assertEqual(pair.decide(self.db,'r',i,'b',True).status,'pending')
        self.assertIsNone(row.starts_at)
        self.assertEqual(pair.decide(self.db,'r',i,'b',True).status,'pending')
        self.mock_now.return_value = self.now + timedelta(seconds=7)
        self.assertEqual(pair.decide(self.db,'r',i,'a',True).status,'running')
        self.assertEqual(utc(row.starts_at), self.now+timedelta(seconds=10))
        self.assertEqual(utc(row.ends_at)-utc(row.starts_at),timedelta(seconds=90))
        self.assertTrue(pair.view(self.db,row)['left_accepted'])
        self.assertTrue(pair.view(self.db,row)['right_accepted'])

    def test_self_on_right_or_left(self):
        for organizer,other in [('a','b'),('b','a')]:
            i=self.create(organizer=organizer,duration=180)
            row=self.db.get(RoomPKBattle,i)
            self.assertEqual((row.left_id,row.right_id),('a','b'))
            data=pair.view(self.db,row)
            self.assertEqual((data['left_accepted'],data['right_accepted']),(organizer=='a',organizer=='b'))
            self.assertEqual(pair.decide(self.db,'r',i,other,True).status,'running')
            self.assertEqual(utc(row.ends_at)-utc(row.starts_at),timedelta(seconds=180))
            self.db.rollback()
            pair.cancel(self.db,'r',i,organizer);self.db.commit()

    def test_invalid_pair_no_second_battle(self):
        self.prepare()
        for args in [('c','a','a',90),('c','c','a',90),('c','a','d',90),('d','a','b',90),('c','a','b',91)]:
            with self.assertRaises(pk.PKError): pair.invite(self.db,'r',*args)
        i=self.create()
        with self.assertRaisesRegex(pk.PKError,'room_pk_busy'): pair.invite(self.db,'r','a','b','a',90)
        self.assertEqual(pair.decide(self.db,'r',i,'a',False).status,'declined')

    def test_cancel_owner_only_and_expiry(self):
        i=self.create()
        for actor in ('a','b','d'):
            with self.assertRaises(pk.PKError): pair.cancel(self.db,'r',i,actor)
        with self.assertRaises(pk.PKError): pair.decide(self.db,'other',i,'a',True)
        self.assertEqual(pair.cancel(self.db,'r',i,'c').status,'cancelled')
        self.db.commit()
        i=self.create()
        pair.decide(self.db,'r',i,'a',True)
        self.mock_now.return_value=self.now+timedelta(seconds=30)
        self.assertEqual(pair.decide(self.db,'r',i,'b',True).status,'expired')

    def test_seat_recheck_and_reject_after_first_approval(self):
        i=self.create()
        pair.decide(self.db,'r',i,'a',True)
        self.db.execute(update(self.seats).where(self.seats.c.room_id=='r',self.seats.c.user_id=='a').values(user_id=None))
        self.assertEqual(pair.decide(self.db,'r',i,'b',True).status,'cancelled')
        self.db.rollback()
        pair.decide(self.db,'r',i,'a',True)
        self.assertEqual(pair.decide(self.db,'r',i,'a',False).status,'declined')

    def test_validator_before_approval_and_rollback(self):
        i=self.create()
        def denied(left,right):
            self.assertEqual((left,right),('a','b'))
            raise pk.PKError('blocked')
        with self.assertRaisesRegex(pk.PKError,'blocked'):
            pair.decide(self.db,'r',i,'a',True,denied)
        self.assertFalse(pair.view(self.db,self.db.get(RoomPKBattle,i))['left_accepted'])
        pair.decide(self.db,'r',i,'a',True)
        self.db.rollback()
        self.assertFalse(pair.view(self.db,self.db.get(RoomPKBattle,i))['left_accepted'])

    def test_deadline_crossed_during_validation(self):
        i=self.create()
        pair.decide(self.db,'r',i,'a',True)
        def delayed(left,right):
            self.mock_now.return_value=self.now+timedelta(seconds=30)
        row=pair.decide(self.db,'r',i,'b',True,delayed)
        self.assertEqual(row.status,'expired')
        self.assertIsNone(row.starts_at)
        self.assertFalse(pair.view(self.db,row)['right_accepted'])

    def test_legacy_compatibility_and_rematch_orientation(self):
        self.prepare()
        old=pk.invite(self.db,'r','a','b',90)
        self.assertFalse(pair.view(self.db,old)['pair_invite'])
        self.assertTrue(pair.view(self.db,old)['left_accepted'])
        pk.decide(self.db,'r',old.id,'b',True)
        self.assertTrue(pair.view(self.db,old)['right_accepted'])
        self.mock_now.return_value=self.now+timedelta(seconds=93)
        pk.settle_room(self.db,'r')
        new=pair.rematch(self.db,'r',old.id,'b',180)
        self.assertEqual((new.left_id,new.right_id),('a','b'))
        self.assertEqual((pair.view(self.db,new)['left_accepted'],pair.view(self.db,new)['right_accepted']),(False,True))
        self.assertEqual(pair.decide(self.db,'r',new.id,'a',True).status,'running')
