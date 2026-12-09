import unittest
from types import SimpleNamespace
from datetime import timedelta

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.models import User
from app.room_models import Room

from app.room_camera_models import (
    RoomCameraSettings, RoomCameraRequest
)
from app.room_camera_sessions import (
    set_requests_enabled, CameraSessionError, now
)


class CameraRequestPolicyTest(unittest.TestCase):

    def setUp(self):
        self.engine = create_engine("sqlite://")
        RoomCameraSettings.__table__.create(self.engine)
        RoomCameraRequest.__table__.create(self.engine)

        self.db = Session(self.engine)
        self.room = SimpleNamespace(
            id="r1", owner_id="owner"
        )

        self.config = RoomCameraSettings(
            room_id="r1",
            enabled=True,
            requests_enabled=True
        )

        self.db.add(self.config)
        self.db.flush()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def request(self, id, kind):
        row = RoomCameraRequest(
            id=id,
            room_id="r1",
            requester_id="guest" if kind == "join" else "owner",
            recipient_id="owner" if kind == "join" else "guest",
            kind=kind,
            status="pending",
            created_at=now(),
            expires_at=now()+timedelta(seconds=60)
        )
        self.db.add(row)
        self.db.flush()
        return row

    def change(self, enabled, actor="owner"):
        return set_requests_enabled(
            self.db, self.room, actor, enabled
        )

    def test_owner_disables_requests(self):
        self.change(False)
        self.assertFalse(self.config.requests_enabled)

    def test_guest_cannot_change_policy(self):
        with self.assertRaises(PermissionError):
            self.change(False, "guest")
        self.assertTrue(self.config.requests_enabled)

    def test_pending_join_cancelled(self):
        row = self.request("join1", "join")
        self.change(False)
        self.db.refresh(row)
        self.assertEqual(row.status, "cancelled")

    def test_owner_invitation_preserved(self):
        row = self.request("invite1", "invite")
        self.change(False)
        self.db.refresh(row)
        self.assertEqual(row.status, "pending")

    def test_reenable_does_not_restore_old_requests(self):
        row = self.request("join1", "join")
        self.change(False)
        self.change(True)
        self.db.refresh(row)
        self.assertTrue(self.config.requests_enabled)
        self.assertEqual(row.status, "cancelled")

    def test_invalid_policy_rejected(self):
        for value in [1, 0, None, "true"]:
            with self.assertRaises(CameraSessionError):
                self.change(value)

        self.assertTrue(self.config.requests_enabled)


if __name__ == "__main__":
    unittest.main()
