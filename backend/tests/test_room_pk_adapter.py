from datetime import timedelta
from sqlalchemy import insert
import test_room_pk_credit as base
from app import room_pk_service as pk


class RoomPKAdapterTests(base.RoomPKCreditTests):
    def test_gift_window_timestamp_and_no_late_credit(self):
        self.clock.return_value = self.t + timedelta(seconds=92)
        at, battle = pk.gift_window(self.db, 'r')
        self.assertIsNotNone(battle)
        self.assertEqual(at, self.clock.return_value)
        self.clock.return_value = self.t + timedelta(seconds=93)
        _, battle = pk.gift_window(self.db, 'r')
        self.assertIsNone(battle)

    def test_transaction_timestamp_preserves_last_second_batch(self):
        self.clock.return_value = self.t + timedelta(seconds=92)
        at, battle = pk.gift_window(self.db, 'r')
        self.assertIsNotNone(battle)
        self.clock.return_value = self.t + timedelta(seconds=94)
        for event_id, recipient in [(1, 'a'), (2, 'b')]:
            self.db.execute(insert(self.gifts).values(id=event_id, room_id='r', sender_id='c',
                recipient_id=recipient, total_price=100, created_at=at))
            self.assertIsNotNone(pk.credit_room_gift(self.db, 'r', event_id, transaction_at=at))
        self.assertEqual(pk.settle_room(self.db, 'r').result, 'draw')
