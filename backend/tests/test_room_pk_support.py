from datetime import timedelta
from sqlalchemy import MetaData
import test_room_pk_credit as base
from app.room_pk_models import RoomPKSupportRequest
from app import room_pk_support as support, room_pk_service as pk


class RoomPKSupportTests(base.RoomPKCreditTests):
    def setUp(self):
        super().setUp()
        m = MetaData()
        m.reflect(bind=self.engine)
        RoomPKSupportRequest.__table__.to_metadata(m)
        m.create_all(self.engine)

    def test_scope_and_deadline(self):
        at, battle = pk.gift_window(self.db, 'r')
        support.validate_window(battle, self.id, 'r', 'a', at)
        for args in [(battle,'wrong','r','a',at),(battle,self.id,'other','a',at),
                     (battle,self.id,'r','c',at),(battle,self.id,'r','a',self.t+timedelta(seconds=93)),
                     (None,self.id,'r','a',at)]:
            with self.assertRaisesRegex(pk.PKError,'pk_support_closed'):
                support.validate_window(*args)

    def test_replay_and_conflict(self):
        sig = support.signature('r',self.id,'a','rose',1,None)
        row, previous = support.reserve(self.db,'c','req',sig)
        self.assertIsNone(previous)
        self.gift(1)
        support.complete(row, {'total_price':100})
        self.db.commit()
        self.clock.return_value = self.t + timedelta(seconds=93)
        pk.settle_room(self.db,'r')
        _, previous = support.reserve(self.db,'c','req',sig)
        self.assertEqual(previous,{'total_price':100})
        self.assertEqual(self.row().left_score,100)
        for other in [support.signature('r','other','a','rose',1,None),
                      support.signature('r',self.id,'b','rose',1,None),
                      support.signature('r',self.id,'a','rose',2,None),
                      support.signature('r',self.id,'a','rose',1,'req')]:
            with self.assertRaisesRegex(pk.PKError,'pk_support_request_conflict'):
                support.reserve(self.db,'c','req',other)

    def test_rollback_and_self_support(self):
        sig = support.signature('r',self.id,'a','rose',1,None)
        row, _ = support.reserve(self.db,'c','req',sig)
        support.complete(row,{'ok':True})
        self.gift(1)
        self.db.rollback()
        self.assertIsNone(self.db.get(RoomPKSupportRequest,('c','req')))
        self.assertEqual(self.row().left_score,0)
        self.assertTrue(support.self_support(self.row(),'a','a'))
        self.assertFalse(support.self_support(self.row(),'a','b'))
        self.assertFalse(support.self_support(self.row(),'c','c'))
        self.assertFalse(support.self_support(None,'a','a'))
