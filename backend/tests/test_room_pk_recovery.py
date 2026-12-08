from datetime import timedelta
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker
import test_room_pk_credit as base
from app import room_pk_service as pk
from app.room_pk_models import RoomPKBattle, RoomPKCredit
from app.room_pk_recovery import recover_once


class RoomPKRecoveryTests(base.RoomPKCreditTests):
    def recover(self):
        self.db.commit()
        count = recover_once(sessionmaker(bind=self.engine))
        self.db.expire_all()
        return count

    def test_empty_room_finished_and_idempotent(self):
        self.gift(1, price=123)
        self.db.execute(pk.members.delete().where(pk.members.c.room_id == 'r'))
        self.clock.return_value = self.t + timedelta(seconds=93)
        self.assertEqual(self.recover(), 1)
        self.assertEqual((self.row().status, self.row().result), ('finished', 'left'))
        self.assertEqual(self.row().left_score, 123)
        self.assertEqual(self.recover(), 0)
        self.assertEqual(len(self.db.scalars(select(RoomPKCredit)).all()), 1)

    def test_future_battle_untouched(self):
        self.assertEqual(self.recover(), 0)
        self.assertEqual(self.row().status, 'running')

    def test_pending_expires_after_restart(self):
        self.clock.return_value = self.t + timedelta(seconds=93)
        self.recover()
        row = pk.invite(self.db, 'r', 'a', 'b', 90)
        uid = row.id
        self.clock.return_value += timedelta(seconds=30)
        self.assertEqual(self.recover(), 1)
        self.assertEqual(self.db.get(RoomPKBattle, uid).status, 'expired')
