import os
import unittest
from uuid import uuid4
from threading import Barrier
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app import room_camera_intents as intents
from app.room_camera_models import RoomCameraMediaIntent
from app.room_camera_sessions import CameraSessionError


@unittest.skipUnless(
    os.getenv("CAMERA_TEST_DATABASE_URL"),
    "Dedicated PostgreSQL test database required"
)
class CameraPostgresTests(unittest.TestCase):

    def setUp(self):
        self.engine = create_engine(
            os.environ["CAMERA_TEST_DATABASE_URL"]
        )
        self.assertEqual(self.engine.dialect.name, "postgresql")
        self.assertEqual(self.engine.url.database, "camera_test")

        self.schema = "camera_test_" + uuid4().hex

        with self.engine.begin() as conn:
            conn.execute(text("CREATE SCHEMA " + self.schema))

        self.scoped = self.engine.execution_options(
            schema_translate_map={None: self.schema}
        )

        RoomCameraMediaIntent.__table__.create(self.scoped)

        self.Session = sessionmaker(bind=self.scoped)

    def tearDown(self):
        with self.engine.begin() as conn:
            conn.execute(text(
                "DROP SCHEMA " + self.schema + " CASCADE"
            ))

        self.engine.dispose()

    def test_concurrent_duplicate_intent(self):
        barrier = Barrier(2)

        def publish():
            barrier.wait(timeout=5)

            try:
                intents.begin_intent("room1", "guest", True)
                return "accepted"
            except CameraSessionError:
                return "denied"

        with patch.object(intents, "SessionLocal", self.Session):
            with ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(lambda _: publish(), range(2)))

        self.assertCountEqual(results, ["accepted", "denied"])

        with self.Session() as db:
            self.assertEqual(
                db.query(RoomCameraMediaIntent).count(), 1
            )

    def prepare_reservations(self):
        from app import models, room_models
        from app import room_camera_sessions as sessions
        from app.room_camera_settings import set_mode
        from app.room_camera_models import (
            RoomCameraSettings, RoomCameraSlot,
            RoomCameraRequest
        )
        from types import SimpleNamespace
        from datetime import timedelta

        with self.engine.begin() as conn:
            for table in ("rooms", "users"):
                conn.execute(text(
                    f"CREATE TABLE {self.schema}.{table} "
                    "(id VARCHAR(64) PRIMARY KEY)"
                ))

            conn.execute(text(
                f"INSERT INTO {self.schema}.rooms "
                "VALUES ('room1')"
            ))

            for uid in ["owner"] + [
                f"guest{i}" for i in range(1,7)
            ]:
                conn.execute(text(
                    f"INSERT INTO {self.schema}.users "
                    "VALUES (:uid)"
                ), {"uid": uid})

        for model in (
            RoomCameraSettings, RoomCameraSlot,
            RoomCameraRequest
        ):
            model.__table__.create(self.scoped)

        room = SimpleNamespace(
            id="room1", owner_id="owner"
        )

        with self.Session.begin() as db:
            set_mode(db, room, "owner", "camera")
            sessions.reserve_host(db, room, "owner")

            for i in range(1,5):
                db.add(RoomCameraSlot(
                    room_id=room.id, slot_number=i,
                    user_id=f"guest{i}", camera_enabled=False
                ))

            for i in (5,6):
                db.add(RoomCameraRequest(
                    id=f"invite{i}", room_id=room.id,
                    requester_id="owner",
                    recipient_id=f"guest{i}",
                    kind="invite", status="pending",
                    created_at=sessions.now(),
                    expires_at=sessions.now()+timedelta(seconds=60)
                ))

        return room

    def run_reservation_race(self, targets):
        from app import room_camera_sessions as sessions
        from app.room_camera_models import RoomCameraSlot

        room = self.prepare_reservations()
        barrier = Barrier(2)

        def accept(i):
            barrier.wait(timeout=5)

            try:
                with self.Session.begin() as db:
                    db.execute(text(
                        "SET LOCAL lock_timeout = '5s'"
                    ))
                    db.execute(text(
                        f"SELECT id FROM {self.schema}.rooms "
                        "WHERE id='room1' FOR UPDATE"
                    ))

                    sessions.decide_request(
                        db, room, f"guest{i}",
                        f"invite{i}", True
                    )
                return "accepted"
            except CameraSessionError:
                return "denied"

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(accept,targets))

        self.assertCountEqual(
            results, ["accepted","denied"]
        )

        with self.Session() as db:
            rows = db.query(RoomCameraSlot).all()
            self.assertEqual(len(rows),6)
            self.assertEqual(
                len({r.user_id for r in rows}),6
            )
            self.assertTrue(
                all(not r.camera_enabled for r in rows)
            )

    def test_concurrent_last_camera_slot(self):
        self.run_reservation_race([5,6])

    def test_concurrent_duplicate_acceptance(self):
        self.run_reservation_race([5,5])

    def prepare_camera_moderation(self):
        from app.room_camera_models import RoomCameraMicMute
        from app.room_models import RoomSeat

        room = self.prepare_reservations()
        room.is_active = True

        RoomCameraMicMute.__table__.create(self.scoped)
        RoomSeat.__table__.create(self.scoped)

        return room

    def microphone_flags(self):
        return {
            "ROOM_CAMERA_ENABLED": "true",
            "ROOM_CAMERA_MEDIA_ENABLED": "true",
            "ROOM_CAMERA_MIC_ENABLED": "true",
            "LIDYA_VOICE_MIC_CONTROL_ENABLED": "true"
        }

    def test_camera_mute_survives_rejoin(self):
        from app import room_camera_sessions as sessions
        from app.room_camera_models import RoomCameraMicMute
        from app.room_camera_moderation import set_camera_mute
        from app.room_camera_microphone import camera_mic_entitled

        room = self.prepare_camera_moderation()

        with (
            patch.dict(os.environ, self.microphone_flags()),
            patch("app.room_camera_moderation.load_cluster"),
            patch("app.room_camera_moderation.route_room"),
            patch(
                "app.room_camera_moderation.camera_entitled",
                return_value=False
            ),
            patch(
                "app.room_camera_moderation.reconcile_permissions"
            ) as revoke
        ):
            with self.Session.begin() as db:
                result = set_camera_mute(
                    db, room, "owner", "guest1", True
                )

                self.assertTrue(result["microphone_muted"])
                revoke.assert_called_once()

            with self.Session.begin() as db:
                sessions.release_slot(
                    db, room, "guest1", "guest1"
                )

            with self.Session.begin() as db:
                request = sessions.create_request(
                    db, room, "guest1", "owner", "join"
                )

                sessions.decide_request(
                    db, room, "owner", request["id"], True
                )

            with self.Session.begin() as db:
                self.assertIsNotNone(
                    db.get(
                        RoomCameraMicMute,
                        ("room1", "guest1")
                    )
                )

                self.assertFalse(
                    camera_mic_entitled(db, room, "guest1")
                )

                result = set_camera_mute(
                    db, room, "owner", "guest1", False
                )

                self.assertFalse(result["microphone_muted"])

                # Unmute must not grant SFU publication.
                revoke.assert_called_once()

            with self.Session() as db:
                self.assertIsNone(
                    db.get(
                        RoomCameraMicMute,
                        ("room1", "guest1")
                    )
                )

    def test_camera_microphone_without_voice_seat(self):
        from types import SimpleNamespace
        from app.models import User
        from app.room_models import RoomSeat
        from app.room_camera_microphone import camera_mic_entitled

        room = self.prepare_camera_moderation()

        with (
            patch.dict(os.environ, self.microphone_flags()),
            patch("app.room_camera_api.require_live_member"),
            patch("app.room_camera_api.require_pair")
        ):
            with self.Session() as db:
                self.assertEqual(db.query(RoomSeat).count(), 0)

                real_get = db.get

                def get_member(model, identity, **kwargs):
                    if model is User:
                        return SimpleNamespace(id=identity)

                    return real_get(
                        model, identity, **kwargs
                    )

                with patch.object(
                    db, "get", side_effect=get_member
                ):
                    self.assertTrue(
                        camera_mic_entitled(
                            db, room, "owner"
                        )
                    )

                    self.assertTrue(
                        camera_mic_entitled(
                            db, room, "guest1"
                        )
                    )

                    self.assertFalse(
                        camera_mic_entitled(
                            db, room, "guest6"
                        )
                    )

    def test_camera_mute_database_constraints(self):
        from sqlalchemy import inspect
        from sqlalchemy.exc import IntegrityError
        from app.room_camera_models import RoomCameraMicMute

        self.prepare_camera_moderation()

        inspector = inspect(self.engine)

        pk = inspector.get_pk_constraint(
            "room_camera_mic_mutes",
            schema=self.schema
        )

        self.assertEqual(
            set(pk["constrained_columns"]),
            {"room_id", "user_id"}
        )

        foreign_keys = inspector.get_foreign_keys(
            "room_camera_mic_mutes",
            schema=self.schema
        )

        self.assertEqual(
            {fk["referred_table"] for fk in foreign_keys},
            {"room_camera_settings", "users"}
        )

        with self.Session.begin() as db:
            db.add(RoomCameraMicMute(
                room_id="room1",
                user_id="guest1"
            ))

        with self.assertRaises(IntegrityError):
            with self.Session.begin() as db:
                db.add(RoomCameraMicMute(
                    room_id="room1",
                    user_id="guest1"
                ))
