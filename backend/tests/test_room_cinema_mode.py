import os
import unittest

from types import SimpleNamespace
from unittest.mock import patch

from fastapi import HTTPException
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app import models, room_models
from app import room_cinema_mode as mode
from app import room_camera_settings as camera
from app.room_camera_models import RoomCameraSettings
from app.room_cinema_models import RoomCinemaMode


class CinemaRoomModeTests(unittest.TestCase):

    def setUp(self):
        self.flags = patch.dict(os.environ, {
            "ROOM_CINEMA_ENABLED": "true",
            "ROOM_CINEMA_ROOM_MODE_ENABLED": "true",
            "ROOM_CINEMA_ACTIVATION_EPOCH": "cinema-test-epoch",
        })

        self.flags.start()
        self.addCleanup(self.flags.stop)

        self.engine = create_engine("sqlite:///:memory:")
        self.addCleanup(self.engine.dispose)

        with self.engine.begin() as conn:
            conn.execute(text(
                "CREATE TABLE rooms "
                "(id VARCHAR(64) PRIMARY KEY)"
            ))
            conn.execute(text(
                "INSERT INTO rooms VALUES ('room-a'),('room-b')"
            ))

        RoomCinemaMode.__table__.create(self.engine)
        RoomCameraSettings.__table__.create(self.engine)

        self.db = Session(self.engine)
        self.addCleanup(self.db.close)

        self.room = SimpleNamespace(
            id="room-a", owner_id="owner"
        )

        self.owner = SimpleNamespace(id="owner")
        self.guest = SimpleNamespace(id="guest")

    def change(self, active=True, revision=0, user=None,
               epoch="cinema-test-epoch"):
        return mode.set_mode(
            self.db, self.room,
            user or self.owner,
            active, epoch, revision
        )

    def test_default_voice(self):
        state = mode.mode_view(
            self.db, self.room, self.owner
        )
        self.assertFalse(state["active"])
        self.assertEqual(state["revision"], 0)

    def test_owner_opens_and_closes(self):
        first = self.change()
        self.assertTrue(first["active"])
        self.assertEqual(first["revision"], 1)

        second = self.change(False, 1)
        self.assertFalse(second["active"])
        self.assertEqual(second["revision"], 2)

    def test_guest_denied(self):
        with self.assertRaises(HTTPException) as exc:
            self.change(user=self.guest)

        self.assertEqual(exc.exception.status_code, 403)
        self.assertFalse(mode.cinema_mode_requested(
            self.db, self.room.id
        ))

    def test_stale_revision_denied(self):
        self.change()

        with self.assertRaises(HTTPException) as exc:
            self.change(False, 0)

        self.assertEqual(exc.exception.status_code, 409)

    def test_stale_epoch_denied(self):
        with self.assertRaises(HTTPException) as exc:
            self.change(epoch="old-cinema-epoch")

        self.assertEqual(exc.exception.status_code, 409)

    def test_camera_blocks_cinema(self):
        camera.set_mode(
            self.db, self.room, "owner", "camera"
        )

        with self.assertRaises(HTTPException) as exc:
            self.change()

        self.assertEqual(exc.exception.status_code, 409)

    def test_cinema_blocks_camera(self):
        self.change()

        with self.assertRaises(camera.CameraSettingsError):
            camera.set_mode(
                self.db, self.room, "owner", "camera"
            )

    def test_room_isolation(self):
        self.change()

        other = SimpleNamespace(
            id="room-b", owner_id="owner"
        )

        self.assertFalse(mode.mode_view(
            self.db, other, self.owner
        )["active"])

    def test_guest_receives_shared_mode(self):
        self.change()

        state = mode.mode_view(
            self.db, self.room, self.guest
        )

        self.assertTrue(state["active"])
        self.assertFalse(state["can_manage"])

    def test_disabled_flag(self):
        self.change()

        with patch.dict(os.environ, {
            "ROOM_CINEMA_ROOM_MODE_ENABLED": "false"
        }):
            self.assertFalse(mode.mode_enabled())
            self.assertFalse(mode.cinema_mode_requested(
                self.db, self.room.id
            ))

    def test_epoch_rotation(self):
        self.change()

        with patch.dict(os.environ, {
            "ROOM_CINEMA_ACTIVATION_EPOCH": "new-cinema-test-epoch"
        }):
            state = mode.mode_view(
                self.db, self.room, self.owner
            )

            self.assertFalse(state["active"])
            self.assertEqual(state["revision"], 0)


class CinemaModePostgreSQLTests(unittest.TestCase):

    def test_concurrent_camera_and_cinema(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier
        from uuid import uuid4

        url = os.getenv("ROOM_CINEMA_TEST_DATABASE_URL")

        if not url:
            self.skipTest("PostgreSQL test database unavailable")

        schema = "cinema_mode_" + uuid4().hex

        admin = create_engine(url)
        self.addCleanup(admin.dispose)

        with admin.begin() as conn:
            conn.execute(text(f"CREATE SCHEMA {schema}"))

        def cleanup():
            with admin.begin() as conn:
                conn.execute(text(
                    f"DROP SCHEMA {schema} CASCADE"
                ))

        self.addCleanup(cleanup)

        engine = create_engine(url, connect_args={
            "options": f"-c search_path={schema}"
        })

        self.addCleanup(engine.dispose)

        with engine.begin() as conn:
            conn.execute(text(
                "CREATE TABLE rooms "
                "(id VARCHAR(64) PRIMARY KEY)"
            ))
            conn.execute(text(
                "INSERT INTO rooms VALUES ('room-a')"
            ))

        RoomCinemaMode.__table__.create(engine)
        RoomCameraSettings.__table__.create(engine)

        room = SimpleNamespace(
            id="room-a", owner_id="owner"
        )

        owner = SimpleNamespace(id="owner")
        barrier = Barrier(2)

        def attempt(kind):
            with Session(engine) as db:
                barrier.wait(timeout=10)

                db.execute(text(
                    "SELECT id FROM rooms "
                    "WHERE id='room-a' FOR UPDATE"
                ))

                try:
                    if kind == "cinema":
                        mode.set_mode(
                            db, room, owner, True,
                            "cinema-test-epoch", 0
                        )
                    else:
                        camera.set_mode(
                            db, room, "owner", "camera"
                        )

                    db.commit()
                    return "success"

                except (HTTPException,
                        camera.CameraSettingsError):
                    db.rollback()
                    return "conflict"

        with patch.dict(os.environ, {
            "ROOM_CINEMA_ENABLED": "true",
            "ROOM_CINEMA_ROOM_MODE_ENABLED": "true",
            "ROOM_CINEMA_ACTIVATION_EPOCH": "cinema-test-epoch"
        }):
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(
                    attempt, ["cinema", "camera"]
                ))

            self.assertCountEqual(
                results, ["success", "conflict"]
            )

            with Session(engine) as db:
                state = mode.mode_view(db, room, owner)

                self.assertNotEqual(
                    state["active"],
                    state["camera_active"]
                )
