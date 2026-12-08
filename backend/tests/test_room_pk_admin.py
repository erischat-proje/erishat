from datetime import timedelta
from types import SimpleNamespace
from sqlalchemy import MetaData, select
from fastapi import HTTPException
import test_room_pk_credit as base
from app.admin_models import AdminRole, AdminAuditLog
from app import room_pk_admin as admin, room_pk_service as pk
from app.room_pk_models import RoomPKCredit


class RoomPKAdminTests(base.RoomPKCreditTests):
    def setUp(self):
        super().setUp()
        m = MetaData()
        m.reflect(bind=self.engine)
        AdminRole.__table__.to_metadata(m)
        AdminAuditLog.__table__.to_metadata(m)
        m.create_all(self.engine)
        self.db.add(AdminRole(user_id='a', role='DA', ghost_mode=False))
        self.db.add(AdminRole(user_id='b', role='FA', ghost_mode=False))
        self.db.commit()
        self.actor = SimpleNamespace(id='a', is_active=True)

    def test_cancel_audit_and_credit_preservation(self):
        self.gift(1, price=123)
        self.assertTrue(admin.inspect_credits(self.db, self.row())['consistent'])
        row = admin.cancel(self.db, self.actor, self.id, 'Test moderation reason')
        self.db.commit()
        self.assertEqual((row.status,row.result,row.left_score),('cancelled',None,123))
        log = self.db.scalar(select(AdminAuditLog))
        self.assertEqual((log.admin_id,log.target_id,log.action),('a',self.id,'room_pk_cancel'))
        self.assertEqual(self.db.get(RoomPKCredit,'room_gift:1').points,123)
        with self.assertRaises(HTTPException) as error:
            admin.cancel(self.db,self.actor,self.id,'Repeated cancellation')
        self.assertEqual(error.exception.status_code,409)

    def test_forbidden_and_deadline(self):
        for actor in [SimpleNamespace(id='b',is_active=True), SimpleNamespace(id='c',is_active=True), SimpleNamespace(id='a',is_active=False)]:
            with self.assertRaises(HTTPException) as error:
                admin.cancel(self.db,actor,self.id,'Test moderation reason')
            self.assertEqual(error.exception.status_code,403)
        self.clock.return_value = self.t + timedelta(seconds=93)
        with self.assertRaises(HTTPException) as error:
            admin.cancel(self.db,self.actor,self.id,'Test moderation reason')
        self.assertEqual(error.exception.status_code,409)
        self.assertEqual(pk.settle_room(self.db,'r').status,'finished')
        self.assertIsNone(self.db.scalar(select(AdminAuditLog)))

    def test_atomic_rollback_and_mismatch(self):
        self.gift(1)
        self.db.commit()
        admin.cancel(self.db,self.actor,self.id,'Test moderation reason')
        self.db.rollback()
        self.assertEqual(self.row().status,'running')
        self.assertIsNone(self.db.scalar(select(AdminAuditLog)))
        self.row().left_score=99
        self.db.flush()
        self.assertFalse(admin.inspect_credits(self.db,self.row())['consistent'])
