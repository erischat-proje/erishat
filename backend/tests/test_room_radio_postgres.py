import os
import unittest

from uuid import uuid4
from threading import Barrier
from concurrent.futures import ThreadPoolExecutor

from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.schema import CreateSchema, DropSchema
from sqlalchemy.orm import sessionmaker

from fastapi import HTTPException

import test_room_radio_sqlite as suite

from app.db import Base
from app.models import User

from app.admin_models import UserBan, RoomAdminBan
from app.room_models import RoomBan

from app.room_cinema_revocation import (
    install_revocation_triggers,
    revision_snapshot,
)

from app import room_radio_api as api
from app import room_radio_playback as player


class RadioPostgresTests(suite.RadioSQLiteTests):

    def create_test_engine(self):
        raw = os.environ.get(
            "ROOM_RADIO_TEST_DATABASE_URL"
        )

        assert raw, (
            "Dedicated PostgreSQL test database required"
        )

        url = make_url(raw)

        assert url.get_backend_name() == "postgresql"
        assert url.database == "radio_test"

        assert url.host in (
            "127.0.0.1",
            "localhost",
        )

        admin = create_engine(
            url,
            connect_args={"connect_timeout": 5},
        )

        self.addCleanup(admin.dispose)

        schema = "radio_test_" + uuid4().hex

        with admin.begin() as conn:
            conn.execute(CreateSchema(schema))

        def drop_schema():
            with admin.begin() as conn:
                conn.execute(
                    DropSchema(
                        schema,
                        cascade=True,
                        if_exists=True,
                    )
                )

        self.addCleanup(drop_schema)

        engine = create_engine(
            url,
            connect_args={
                "connect_timeout": 5,
                "options": (
                    f"-c search_path={schema} "
                    "-c statement_timeout=15000 "
                    "-c lock_timeout=8000"
                ),
            },
        )

        self.addCleanup(engine.dispose)

        return engine

    def create_test_tables(self, tables):
        assert self.engine.dialect.name == "postgresql"

        Base.metadata.create_all(
            self.engine,
            tables=list(tables),
        )

        with self.engine.begin() as conn:
            assert install_revocation_triggers(conn)

            count = conn.exec_driver_sql(
                "SELECT count(*) FROM pg_trigger t "
                "JOIN pg_class c ON c.oid=t.tgrelid "
                "JOIN pg_namespace n ON n.oid=c.relnamespace "
                "WHERE n.nspname=current_schema() "
                "AND NOT t.tgisinternal "
                "AND t.tgname IN ("
                "'lidya_cinema_revocation_v1',"
                "'lidya_cinema_member_ghost_v1')"
            ).scalar_one()

            assert count == 6, count


    def race(self, request_id=None,
             sources=("track1", "track1")):

        m = self.mode()

        room_id = self.room.id
        user_id = self.owner.id
        sid = m.session_id
        revision = m.revision

        self.db.commit()

        Session = sessionmaker(
            bind=self.engine,
            autoflush=False,
            expire_on_commit=False,
        )

        barrier = Barrier(2)

        def worker(source):
            with Session() as db:
                user = db.get(User, user_id)

                barrier.wait(timeout=10)

                try:
                    api.execute(
                        db,
                        lambda: player.change_playback(
                            db,
                            room_id,
                            user,
                            sid,
                            revision,
                            "start",
                            source_id=source,
                            request_id=request_id,
                        )
                    )

                    return 200

                except HTTPException as exc:
                    return exc.status_code

        with ThreadPoolExecutor(
            max_workers=2
        ) as pool:

            a = pool.submit(
                worker, sources[0]
            )

            b = pool.submit(
                worker, sources[1]
            )

            results = [
                a.result(timeout=25),
                b.result(timeout=25),
            ]

        self.assertCountEqual(
            results, [200, 409]
        )

        self.db.expire_all()

        self.assertEqual(
            self.mode().revision,
            revision + 1,
        )

    def test_concurrent_duplicate_dispatch(self):
        self.activate()

        row = self.submit()
        self.approve(row)

        rid = row.id

        self.race(request_id=rid)

        self.assertEqual(
            self.request(rid).status,
            "played",
        )

        self.assertEqual(
            self.playback().source_id,
            "track1",
        )

    def test_concurrent_source_switch(self):
        self.activate()

        self.race(
            sources=("track1", "station1")
        )

        self.assertIn(
            self.playback().source_id,
            ("track1", "station1"),
        )

    def test_transaction_rollback_after_dispatch(self):
        self.activate()

        row = self.submit()
        self.approve(row)

        rid = row.id

        m = self.mode()
        revision = m.revision
        sid = m.session_id

        def fail_after_write():
            player.change_playback(
                self.db,
                self.room.id,
                self.owner,
                sid,
                revision,
                "start",
                source_id="track1",
                request_id=rid,
            )

            self.db.flush()

            raise RuntimeError(
                "Injected transaction failure"
            )

        with self.assertRaises(RuntimeError):
            api.execute(
                self.db,
                fail_after_write,
            )

        self.assertEqual(
            self.request(rid).status,
            "queued",
        )

        self.assertIsNone(
            self.playback()
        )

        self.assertEqual(
            self.mode().revision,
            revision,
        )


    def snapshot(self):
        return revision_snapshot(
            self.db,
            self.room.id,
            self.listener.id,
        )

    def assert_revoked(self):
        self.denied(
            lambda: self.play(
                user=self.listener,
            ),
            403,
        )

        self.assertIsNone(
            self.playback()
        )

    def test_room_ban_removal_never_restores_dj(self):
        self.activate()
        self.assign_dj()

        before = self.snapshot()

        ban = RoomBan(
            room_id=self.room.id,
            user_id=self.listener.id,
            banned_by=self.owner.id,
        )

        self.db.add(ban)
        self.db.commit()

        self.db.delete(ban)
        self.db.commit()

        self.assertNotEqual(
            before, self.snapshot()
        )

        self.assert_revoked()

    def test_account_ban_removal_never_restores_dj(self):
        self.activate()
        self.assign_dj()

        before = self.snapshot()

        ban = UserBan(
            user_id=self.listener.id,
            banned_by=self.owner.id,
            ban_type="account",
            active=True,
            reason="Test only",
        )

        self.db.add(ban)
        self.db.commit()

        self.db.delete(ban)
        self.db.commit()

        self.assertNotEqual(
            before, self.snapshot()
        )

        self.assert_revoked()

    def test_room_admin_ban_removal_revokes_dj(self):
        self.activate()
        self.assign_dj()

        before = self.snapshot()

        ban = RoomAdminBan(
            room_id=self.room.id,
            banned_by=self.owner.id,
            active=True,
            reason="Test only",
        )

        self.db.add(ban)
        self.db.commit()

        self.db.delete(ban)
        self.db.commit()

        self.assertNotEqual(
            before, self.snapshot()
        )

        self.assert_revoked()

    def test_ghost_toggle_never_restores_dj(self):
        self.activate()
        self.assign_dj()

        before = self.snapshot()

        self.member().ghost = True
        self.db.commit()

        self.member().ghost = False
        self.db.commit()

        self.assertNotEqual(
            before, self.snapshot()
        )

        self.assert_revoked()

    def test_revocation_trigger_rolls_back(self):
        self.activate()
        self.assign_dj()

        before = self.snapshot()

        self.db.add(RoomBan(
            room_id=self.room.id,
            user_id=self.listener.id,
            banned_by=self.owner.id,
        ))

        self.db.flush()

        self.assertNotEqual(
            before, self.snapshot()
        )

        self.db.rollback()

        self.assertEqual(
            before, self.snapshot()
        )

        self.play(user=self.listener)

        self.assertEqual(
            self.playback().state,
            "playing",
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
