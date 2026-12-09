import unittest

from types import SimpleNamespace
from datetime import datetime, timedelta, timezone
from app import room_camera_sessions as sessions

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app import models
from app import room_models

from app.room_camera_models import (
    RoomCameraSettings,
    RoomCameraSlot,
    RoomCameraRequest
)

from app.room_camera_settings import (
    mode_view,
    set_mode,
    CameraSettingsError
)

from app.room_camera_api import ModeRequest

from pydantic import ValidationError


class CameraModeTests(unittest.TestCase):

    def setUp(self):
        self.engine = create_engine(
            "sqlite:///:memory:"
        )

        with self.engine.begin() as conn:
            conn.execute(text(
                "CREATE TABLE rooms "
                "(id VARCHAR(64) PRIMARY KEY)"
            ))

            conn.execute(text(
                "CREATE TABLE users "
                "(id VARCHAR(64) PRIMARY KEY)"
            ))

            conn.execute(text(
                "INSERT INTO rooms (id) "
                "VALUES ('room1'),('room2')"
            ))

            conn.execute(text(
                "INSERT INTO users (id) "
                "VALUES ('owner'),('guest')"
            ))

        for model in (
            RoomCameraSettings,
            RoomCameraSlot,
            RoomCameraRequest
        ):
            model.__table__.create(
                self.engine
            )

        self.db = Session(self.engine)

        self.room = SimpleNamespace(
            id="room1",
            owner_id="owner"
        )

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_default_voice(self):
        view = mode_view(
            self.db, self.room, "owner"
        )

        self.assertEqual(view["mode"], "voice")
        self.assertTrue(view["can_manage"])
        self.assertEqual(view["max_cameras"], 6)

    def test_owner_enables_camera(self):
        view = set_mode(
            self.db, self.room,
            "owner", "camera"
        )

        self.assertEqual(view["mode"], "camera")
        self.assertEqual(view["room_id"], "room1")
        self.assertTrue(view["requests_enabled"])

    def test_owner_returns_to_voice(self):
        set_mode(
            self.db, self.room,
            "owner", "camera"
        )

        result = set_mode(
            self.db, self.room,
            "owner", "voice"
        )

        self.assertEqual(result["mode"], "voice")

    def test_guest_cannot_change_mode(self):
        with self.assertRaises(PermissionError):
            set_mode(
                self.db, self.room,
                "guest", "camera"
            )

    def test_invalid_mode(self):
        with self.assertRaises(CameraSettingsError):
            set_mode(
                self.db, self.room,
                "owner", "premium"
            )

    def test_idempotent_mode_change(self):
        first = set_mode(
            self.db, self.room,
            "owner", "camera"
        )

        second = set_mode(
            self.db, self.room,
            "owner", "camera"
        )

        self.assertEqual(first, second)

    def test_occupied_camera_prevents_disable(self):
        set_mode(
            self.db, self.room,
            "owner", "camera"
        )

        self.db.add(
            RoomCameraSlot(
                room_id="room1",
                slot_number=0,
                user_id="owner",
                camera_enabled=False
            )
        )

        self.db.flush()

        with self.assertRaises(CameraSettingsError):
            set_mode(
                self.db, self.room,
                "owner", "voice"
            )

    def test_other_room_unaffected(self):
        set_mode(
            self.db, self.room,
            "owner", "camera"
        )

        other = SimpleNamespace(
            id="room2",
            owner_id="owner"
        )

        self.assertEqual(
            mode_view(
                self.db, other, "owner"
            )["mode"],
            "voice"
        )

    def test_extra_payload_denied(self):
        with self.assertRaises(ValidationError):
            ModeRequest(
                mode="camera",
                owner_id="forged"
            )

    def test_nine_camera_mode_denied(self):
        with self.assertRaises(ValidationError):
            ModeRequest(mode="9")


    def start_camera(self):
        set_mode(
            self.db, self.room, "owner", "camera"
        )
        return sessions.reserve_host(
            self.db, self.room, "owner"
        )

    def invite_guest(self, uid="guest"):
        return sessions.create_request(
            self.db, self.room,
            "owner", uid, "invite"
        )

    def test_host_reservation(self):
        host = self.start_camera()
        self.assertEqual(host["slot_number"], 0)
        self.assertFalse(host["camera_enabled"])

    def test_host_idempotency(self):
        self.assertEqual(
            self.start_camera(),
            self.start_camera()
        )

    def test_guest_cannot_reserve_host(self):
        self.start_camera()
        with self.assertRaises(PermissionError):
            sessions.reserve_host(
                self.db, self.room, "guest"
            )

    def test_guest_cannot_invite(self):
        self.start_camera()
        with self.assertRaises(PermissionError):
            sessions.create_request(
                self.db, self.room,
                "guest", "owner", "invite"
            )

    def test_duplicate_invite(self):
        self.start_camera()
        self.assertEqual(
            self.invite_guest()["id"],
            self.invite_guest()["id"]
        )

    def test_accept_invitation(self):
        self.start_camera()
        request = self.invite_guest()

        result = sessions.decide_request(
            self.db, self.room,
            "guest", request["id"], True
        )

        self.assertEqual(result["status"], "accepted")
        self.assertEqual(result["slot"]["slot_number"], 1)
        self.assertFalse(result["slot"]["camera_enabled"])

    def test_sender_cannot_accept(self):
        self.start_camera()
        request = self.invite_guest()

        with self.assertRaises(PermissionError):
            sessions.decide_request(
                self.db, self.room,
                "owner", request["id"], True
            )

    def test_join_request(self):
        self.start_camera()

        request = sessions.create_request(
            self.db, self.room,
            "guest", "owner", "join"
        )

        result = sessions.decide_request(
            self.db, self.room,
            "owner", request["id"], True
        )

        self.assertEqual(
            result["slot"]["user_id"], "guest"
        )

    def test_rejection(self):
        self.start_camera()
        request = self.invite_guest()

        result = sessions.decide_request(
            self.db, self.room,
            "guest", request["id"], False
        )

        self.assertEqual(result["status"], "rejected")
        self.assertEqual(
            len(sessions.slots(self.db, self.room)), 1
        )


    def test_room_capacity(self):
        self.start_camera()

        for i, layout in enumerate(
            (2, 4, 4, 6, 6), 1
        ):
            uid = f"guest{i}"

            self.db.execute(
                text("INSERT INTO users (id) VALUES (:uid)"),
                {"uid": uid}
            )

            req = self.invite_guest(uid)

            sessions.decide_request(
                self.db, self.room,
                uid, req["id"], True
            )

            state = sessions.session_view(
                self.db, self.room, "owner"
            )

            self.assertEqual(state["layout"], layout)

        self.assertEqual(
            len(sessions.slots(self.db, self.room)), 6
        )

        with self.assertRaises(sessions.CameraSessionError):
            self.invite_guest()

    def test_request_replay(self):
        self.start_camera()
        req = self.invite_guest()

        sessions.decide_request(
            self.db, self.room,
            "guest", req["id"], True
        )

        with self.assertRaises(sessions.CameraSessionError):
            sessions.decide_request(
                self.db, self.room,
                "guest", req["id"], True
            )

    def test_expired_request(self):
        self.start_camera()
        req = self.invite_guest()

        row = self.db.get(RoomCameraRequest, req["id"])
        current = datetime.now(timezone.utc)
        row.created_at = current - timedelta(seconds=120)
        row.expires_at = current - timedelta(seconds=60)
        self.db.flush()

        with self.assertRaises(sessions.CameraSessionError):
            sessions.decide_request(
                self.db, self.room,
                "guest", req["id"], True
            )

    def test_slot_reuse(self):
        self.start_camera()
        req = self.invite_guest()

        sessions.decide_request(
            self.db, self.room,
            "guest", req["id"], True
        )

        sessions.release_slot(
            self.db, self.room,
            "owner", "guest"
        )

        req = self.invite_guest()

        result = sessions.decide_request(
            self.db, self.room,
            "guest", req["id"], True
        )

        self.assertEqual(result["slot"]["slot_number"], 1)

    def test_guest_cannot_remove_host(self):
        self.start_camera()

        with self.assertRaises(PermissionError):
            sessions.release_slot(
                self.db, self.room,
                "guest", "owner"
            )

    def test_active_camera_requires_revocation(self):
        self.start_camera()

        host = self.db.get(RoomCameraSlot, ("room1", 0))
        host.camera_enabled = True
        self.db.flush()

        with self.assertRaises(sessions.CameraSessionError):
            sessions.release_slot(
                self.db, self.room,
                "owner", "owner"
            )


if __name__ == "__main__":
    unittest.main(verbosity=2)
