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

        room_models.RoomModerator.__table__.create(
            self.engine
        )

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


    def add_moderator(self, uid="guest", rid="room-a"):
        row = room_models.RoomModerator(
            room_id=rid,
            user_id=uid,
        )

        self.db.add(row)
        self.db.flush()

        return row

    def test_shared_moderator_can_open_and_close(self):
        self.add_moderator()

        first = self.change(user=self.guest)

        self.assertTrue(first["active"])
        self.assertTrue(first["can_manage"])

        second = self.change(
            False, 1, user=self.guest
        )

        self.assertFalse(second["active"])

    def test_removed_moderator_cannot_manage(self):
        row = self.add_moderator()

        self.change(user=self.guest)

        self.db.delete(row)
        self.db.flush()

        with self.assertRaises(HTTPException) as exc:
            self.change(
                False, 1, user=self.guest
            )

        self.assertEqual(
            exc.exception.status_code, 403
        )

    def test_foreign_room_moderator_denied(self):
        self.add_moderator(rid="room-b")

        with self.assertRaises(HTTPException) as exc:
            self.change(user=self.guest)

        self.assertEqual(
            exc.exception.status_code,403
        )

    def test_shared_moderator_playback_authority(self):
        from app import room_cinema_dj as dj

        self.add_moderator()

        with patch.object(
            dj,"require_room",return_value=self.room
        ), patch.object(
            dj,"current_dj",return_value=None
        ):
            role = dj.role_view(
                self.db,self.room,self.guest
            )

            self.assertTrue(role["is_moderator"])
            self.assertTrue(role["can_control"])
            self.assertFalse(role["can_assign_dj"])

            self.assertEqual(
                dj.require_controller(
                    self.db,self.room.id,self.guest
                ),
                self.room
            )

    def test_shared_guest_dj_cannot_control(self):
        from app import room_cinema_dj as dj

        with patch.object(
            dj,"require_room",return_value=self.room
        ), patch.object(
            dj,"current_dj",return_value=self.guest.id
        ):
            role = dj.role_view(
                self.db,self.room,self.guest
            )

            self.assertFalse(role["can_control"])

            with self.assertRaises(HTTPException) as exc:
                dj.require_controller(
                    self.db,self.room.id,self.guest
                )

            self.assertEqual(
                exc.exception.status_code,403
            )

    def test_removed_moderator_playback_denied(self):
        from app import room_cinema_dj as dj

        row = self.add_moderator()

        with patch.object(
            dj,"require_room",return_value=self.room
        ):
            dj.require_controller(
                self.db,self.room.id,self.guest
            )

            self.db.delete(row)
            self.db.flush()

            with self.assertRaises(HTTPException) as exc:
                dj.require_controller(
                    self.db,self.room.id,self.guest
                )

            self.assertEqual(
                exc.exception.status_code,403
            )

    def test_legacy_dj_authority_preserved(self):
        from app import room_cinema_dj as dj

        with patch.dict(os.environ,{
            "ROOM_CINEMA_ROOM_MODE_ENABLED":"false"
        }), patch.object(
            dj,"require_room",return_value=self.room
        ), patch.object(
            dj,"current_dj",return_value=self.guest.id
        ):
            role = dj.role_view(
                self.db,self.room,self.guest
            )

            self.assertTrue(role["can_control"])

            self.assertEqual(
                dj.require_controller(
                    self.db,self.room.id,self.guest
                ),
                self.room
            )



    def test_last_member_closes_cinema(self):
        self.change()

        self.assertTrue(mode.close_empty_room_mode(
            self.db, self.room.id, 0
        ))

        state = mode.mode_view(
            self.db, self.room, self.owner
        )

        self.assertFalse(state["active"])
        self.assertEqual(state["revision"], 2)

    def test_remaining_members_keep_cinema(self):
        self.change()

        self.assertFalse(mode.close_empty_room_mode(
            self.db, self.room.id, 1
        ))

        self.assertTrue(mode.cinema_mode_requested(
            self.db, self.room.id
        ))

    def test_empty_room_close_is_idempotent(self):
        self.change()

        self.assertTrue(mode.close_empty_room_mode(
            self.db, self.room.id, 0
        ))

        self.assertFalse(mode.close_empty_room_mode(
            self.db, self.room.id, 0
        ))

        self.assertEqual(mode.mode_view(
            self.db, self.room, self.owner
        )["revision"], 2)

    def test_empty_room_rejects_stale_revision(self):
        self.change()

        mode.close_empty_room_mode(
            self.db, self.room.id, 0
        )

        with self.assertRaises(HTTPException) as exc:
            self.change(True, 1)

        self.assertEqual(
            exc.exception.status_code, 409
        )

    def test_empty_room_cleanup_is_transactional(self):
        self.change()
        self.db.commit()

        mode.close_empty_room_mode(
            self.db, self.room.id, 0
        )

        self.db.rollback()

        self.assertTrue(mode.cinema_mode_requested(
            self.db, self.room.id
        ))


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
