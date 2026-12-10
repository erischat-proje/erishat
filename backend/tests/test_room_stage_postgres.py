import os
import unittest

from uuid import uuid4
from datetime import datetime, timezone
from threading import Barrier
from concurrent.futures import ThreadPoolExecutor

from sqlalchemy import (
    create_engine, MetaData, Table,
    Column, String, select, func
)
from sqlalchemy.schema import CreateSchema, DropSchema
from sqlalchemy.exc import IntegrityError

from app.room_stage_models import (
    RoomStageMode,
    RoomStageEntry,
    RoomStageJudge,
    RoomStageVote,
    RoomStageApplause
)


@unittest.skipUnless(
    os.environ.get("ROOM_STAGE_TEST_DATABASE_URL"),
    "Dedicated Stage PostgreSQL database required"
)
class StagePostgresTests(unittest.TestCase):

    def setUp(self):
        self.engine = create_engine(
            os.environ["ROOM_STAGE_TEST_DATABASE_URL"]
        )
        self.addCleanup(self.engine.dispose)

        self.assertEqual(
            self.engine.dialect.name, "postgresql"
        )
        self.assertEqual(
            self.engine.url.database, "stage_test"
        )
        self.assertIn(
            self.engine.url.host,
            ("127.0.0.1", "localhost")
        )

        self.schema = "stage_test_" + uuid4().hex

        with self.engine.begin() as conn:
            conn.execute(CreateSchema(self.schema))

        self.addCleanup(self.drop_schema)

        self.scoped = self.engine.execution_options(
            schema_translate_map={None: self.schema}
        )

        metadata = MetaData()

        self.rooms = Table(
            "rooms", metadata,
            Column("id", String(64), primary_key=True)
        )

        self.users = Table(
            "users", metadata,
            Column("id", String(64), primary_key=True)
        )

        self.mode = RoomStageMode.__table__.to_metadata(metadata)
        self.entry = RoomStageEntry.__table__.to_metadata(metadata)
        self.judge = RoomStageJudge.__table__.to_metadata(metadata)
        self.vote = RoomStageVote.__table__.to_metadata(metadata)
        self.applause = RoomStageApplause.__table__.to_metadata(metadata)

        metadata.create_all(self.scoped)

        with self.scoped.begin() as conn:
            conn.execute(self.rooms.insert(), [
                {"id": "room1"}, {"id": "room2"}
            ])

            conn.execute(self.users.insert(), [
                {"id": "artist1"},
                {"id": "artist2"},
                {"id": "judge1"},
                {"id": "judge2"},
                {"id": "viewer"}
            ])

            for room in ("room1", "room2"):
                conn.execute(self.mode.insert().values(
                    room_id=room,
                    activation_epoch="test-epoch-123456",
                    active=True,
                    session_id="session1",
                    revision=0,
                    duration_seconds=180
                ))

    def drop_schema(self):
        with self.engine.begin() as conn:
            conn.execute(
                DropSchema(
                    self.schema,
                    cascade=True,
                    if_exists=True
                )
            )

    def entry_data(self, uid="artist1", **kwargs):
        return {
            "id": uuid4().hex,
            "room_id": "room1",
            "session_id": "session1",
            "user_id": uid,
            "member_id": 1,
            "member_joined_at": datetime.now(timezone.utc),
            "revocation_snapshot": [],
            "status": "accepted",
            "created_at": 1000,
            **kwargs
        }

    def judge_data(self, uid="judge1", **kwargs):
        return {
            "room_id": "room1",
            "slot": 1,
            "user_id": uid,
            "session_id": "session1",
            "invite_id": uuid4().hex,
            "status": "pending",
            "member_id": 1,
            "member_joined_at": datetime.now(timezone.utc),
            "revocation_snapshot": [],
            "expires_at": 2000,
            **kwargs
        }

    def insert(self, table, data):
        with self.scoped.begin() as conn:
            conn.execute(table.insert().values(**data))

    def reject(self, table, data, code):
        with self.assertRaises(IntegrityError) as e:
            self.insert(table, data)

        self.assertEqual(e.exception.orig.sqlstate, code)

    def seed_entry(self):
        data = self.entry_data()
        self.insert(self.entry, data)
        return data["id"]

    def test_duplicate_artist(self):
        self.seed_entry()
        self.reject(
            self.entry, self.entry_data(), "23505"
        )

    def test_separate_sessions(self):
        self.seed_entry()
        self.insert(
            self.entry,
            self.entry_data(session_id="session2")
        )

    def test_invalid_entry_status(self):
        self.reject(
            self.entry,
            self.entry_data(status="invalid"),
            "23514"
        )

    def test_single_active_performer(self):
        self.insert(
            self.entry,
            self.entry_data(status="performing")
        )

        self.reject(
            self.entry,
            self.entry_data(
                "artist2", status="performing"
            ),
            "23505"
        )

    def test_independent_rooms(self):
        self.insert(
            self.entry,
            self.entry_data(status="performing")
        )

        self.insert(
            self.entry,
            self.entry_data(
                room_id="room2",
                status="performing"
            )
        )

    def test_duplicate_jury_slot(self):
        self.insert(self.judge, self.judge_data())

        self.reject(
            self.judge,
            self.judge_data("judge2"),
            "23505"
        )

    def test_duplicate_jury_user(self):
        self.insert(self.judge, self.judge_data())

        self.reject(
            self.judge,
            self.judge_data(slot=2),
            "23505"
        )

    def test_invalid_jury_slot(self):
        for slot in (0, 4):
            self.reject(
                self.judge,
                self.judge_data(slot=slot),
                "23514"
            )

    def test_duplicate_vote(self):
        data = {
            "entry_id": self.seed_entry(),
            "voter_id": "viewer",
            "score": 5,
            "created_at": 1000
        }

        self.insert(self.vote, data)
        self.reject(self.vote, data, "23505")

    def test_invalid_vote_score(self):
        eid = self.seed_entry()

        for score in (0, 6):
            self.reject(self.vote, {
                "entry_id": eid,
                "voter_id": "viewer",
                "score": score,
                "created_at": 1000
            }, "23514")

    def test_duplicate_applause(self):
        data = {
            "entry_id": self.seed_entry(),
            "user_id": "viewer",
            "created_at": 1000
        }

        self.insert(self.applause, data)
        self.reject(self.applause, data, "23505")

    def test_room_cascade_cleanup(self):
        eid = self.seed_entry()

        self.insert(self.judge, self.judge_data())

        self.insert(self.vote, {
            "entry_id": eid,
            "voter_id": "viewer",
            "score": 5,
            "created_at": 1000
        })

        self.insert(self.applause, {
            "entry_id": eid,
            "user_id": "viewer",
            "created_at": 1000
        })

        with self.scoped.begin() as conn:
            conn.execute(
                self.rooms.delete().where(
                    self.rooms.c.id == "room1"
                )
            )

            for table in (
                self.entry, self.judge,
                self.vote, self.applause
            ):
                count = conn.scalar(
                    select(func.count()).select_from(table)
                )
                self.assertEqual(count, 0)

    def race(self, table, first, second):
        barrier = Barrier(2)

        def worker(data):
            try:
                with self.scoped.begin() as conn:
                    conn.exec_driver_sql(
                        "SET LOCAL statement_timeout = '10s'"
                    )
                    barrier.wait(timeout=10)
                    conn.execute(
                        table.insert().values(**data)
                    )
                return "success"

            except IntegrityError as e:
                return e.orig.sqlstate

        with ThreadPoolExecutor(max_workers=2) as pool:
            a = pool.submit(worker, first)
            b = pool.submit(worker, second)

            self.assertCountEqual(
                [a.result(timeout=20), b.result(timeout=20)],
                ["success", "23505"]
            )

    def test_concurrent_performers(self):
        self.race(
            self.entry,
            self.entry_data(
                "artist1", status="performing"
            ),
            self.entry_data(
                "artist2", status="performing"
            )
        )

    def test_concurrent_jury_slot(self):
        self.race(
            self.judge,
            self.judge_data("judge1"),
            self.judge_data("judge2")
        )

    def test_concurrent_duplicate_vote(self):
        data = {
            "entry_id": self.seed_entry(),
            "voter_id": "viewer",
            "score": 5,
            "created_at": 1000
        }

        self.race(self.vote, data, dict(data))


if __name__ == "__main__":
    unittest.main(verbosity=2)
