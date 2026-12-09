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
