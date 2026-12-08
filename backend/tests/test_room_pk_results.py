from datetime import timedelta
from sqlalchemy import update
import test_room_pk_credit as base
from app import room_pk_service as pk
from app.room_pk_policy import MAX_SCORE


class RoomPKResultsTests(base.RoomPKCreditTests):
    def finish(self):
        self.clock.return_value = self.t + timedelta(seconds=93)
        return pk.settle_room(self.db, 'r')

    def test_rank_sums_both_sides_and_mvp(self):
        self.gift(1, sender='c', price=50)
        self.gift(2, sender='c', price=20)
        self.gift(3, sender='a', price=60)
        self.gift(4, sender='b', price=10)
        self.gift(5, sender='a', recipient='b', price=40)
        self.gift(6, sender='c', recipient='b', price=15)
        with self.assertRaises(pk.PKError):
            pk.result_supporters(self.db, self.row())
        r = pk.result_supporters(self.db, self.finish())
        self.assertEqual(r, {'left': [('c',70),('a',60),('b',10)],
            'right': [('a',40),('c',15)], 'mvp': ('a',100)})

    def test_rank_ties_and_exact_cross_side_sum(self):
        self.gift(1, sender='a', price=MAX_SCORE)
        self.gift(2, sender='a', recipient='b', price=MAX_SCORE)
        self.assertEqual(pk.result_supporters(self.db, self.finish())['mvp'], ('a', MAX_SCORE*2))

    def test_empty_and_tie_order(self):
        self.gift(1, sender='b', price=100)
        self.gift(2, sender='a', price=100)
        r = pk.result_supporters(self.db, self.finish())
        self.assertEqual(r['left'], [('a',100),('b',100)])
        self.assertEqual(r['right'], [])
        self.assertEqual(r['mvp'], ('a',100))

    def test_no_contest_no_mvp(self):
        self.assertEqual(pk.result_supporters(self.db, self.finish()), {'left':[], 'right':[], 'mvp':None})

    def test_rematch_new_invite_and_no_replay(self):
        self.finish()
        with self.assertRaises(pk.PKError): pk.rematch(self.db,'r',self.id,'c',90)
        with self.assertRaises(pk.PKError): pk.rematch(self.db,'other',self.id,'a',90)
        new = pk.rematch(self.db,'r',self.id,'b',180)
        self.assertNotEqual(new.id,self.id)
        self.assertEqual((new.status,new.left_id,new.right_id,new.left_score,new.right_score),('pending','b','a',0,0))
        with self.assertRaises(pk.PKError): pk.rematch(self.db,'r',self.id,'a',90)
        self.assertEqual(pk.decide(self.db,'r',new.id,'a',True).status,'running')

    def test_rematch_seat_and_unfinished_guards(self):
        with self.assertRaises(pk.PKError): pk.rematch(self.db,'r',self.id,'a',90)
        self.finish()
        self.db.execute(update(pk.seats).where(pk.seats.c.room_id=='r',pk.seats.c.user_id=='b').values(user_id=None))
        with self.assertRaisesRegex(pk.PKError,'both_must_be_seated'):
            pk.rematch(self.db,'r',self.id,'a',90)
