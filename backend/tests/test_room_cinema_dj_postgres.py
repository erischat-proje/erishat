"""Real PostgreSQL DJ constraints and concurrency."""

import os
import unittest

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from threading import Barrier, Event
from unittest.mock import patch
from uuid import uuid4

from fastapi import HTTPException

from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.schema import CreateSchema, DropSchema

from app.models import User

from app.room_models import (
    Room,
    RoomMember,
    RoomLivePresence,
)

from app.room_cinema_models import RoomCinemaDJ

from app import room_cinema_dj as dj
from app import room_cinema_lifecycle as life

import test_room_cinema_permissions as permissions


ROOM_ID = permissions.ROOM_ID
OWNER_ID = permissions.OWNER_ID
GUEST_ID = permissions.GUEST_ID
SECOND_ID = "second-cinema-guest"


@unittest.skipUnless(
    os.getenv("ROOM_CINEMA_TEST_DATABASE_URL"),
    "Dedicated PostgreSQL test database required",
)
class CinemaDJPostgresTests(unittest.TestCase):

    def setUp(self):
        url = make_url(
            os.environ[
                "ROOM_CINEMA_TEST_DATABASE_URL"
            ]
        )

        # Never allow production database testing.
        self.assertEqual(
            url.get_backend_name(),
            "postgresql",
        )

        self.assertEqual(
            url.database,
            "cinema_test",
        )

        self.assertIn(
            url.host,
            ("localhost", "127.0.0.1"),
        )

        root = create_engine(url)

        self.addCleanup(root.dispose)

        schema = "cinema_dj_" + uuid4().hex

        with root.begin() as connection:
            connection.execute(
                CreateSchema(schema)
            )

        def drop_schema():
            with root.begin() as connection:
                connection.execute(
                    DropSchema(
                        schema,
                        cascade=True,
                    )
                )

        self.addCleanup(drop_schema)

        # All connections, including worker threads,
        # must resolve unqualified SQL in the same
        # isolated test schema.
        engine = create_engine(
            url,
            connect_args={
                "options": f"-csearch_path={schema}",
            },
        )

        self.addCleanup(engine.dispose)

        # Reuse the verified real room fixture,
        # including the financial audit isolation.
        fixture = (
            permissions.CinemaRoomPermissionTests(
                methodName=(
                    "test_live_listener_allowed_without_seat"
                ),
            )
        )

        self.addCleanup(
            fixture.doCleanups
        )

        with patch.object(
            permissions,
            "create_engine",
            return_value=engine,
        ):
            fixture.setUp()

        self.fixture = fixture
        self.sessions = fixture.sessions


        from app.room_cinema_revocation import (
            install_revocation_triggers,
        )

        with engine.begin() as connection:
            self.assertTrue(
                install_revocation_triggers(connection)
            )

        # Verify actual database name resolution.
        # Do not mock staff identity authorization.
        with self.sessions() as db:
            self.assertEqual(
                db.scalar(text("SELECT current_schema()")),
                schema,
            )

            self.assertIsNotNone(
                db.scalar(text(
                    "SELECT to_regclass('admin_roles')"
                ))
            )

            self.assertEqual(
                db.scalar(text(
                    "SELECT count(*) FROM admin_roles"
                )),
                0,
            )

        self.now = datetime.now(
            timezone.utc
        )

    def assign(self, user_id=GUEST_ID):
        with self.sessions.begin() as db:
            return dj.set_dj(
                db,
                ROOM_ID,
                db.get(User, OWNER_ID),
                user_id,
            )

    def current(self):
        with self.sessions() as db:
            return dj.current_dj(
                db,
                db.get(Room, ROOM_ID),
            )

    def count_grants(self):
        with self.sessions() as db:
            return db.query(
                RoomCinemaDJ
            ).count()

    def add_second_guest(self):
        with self.sessions.begin() as db:
            db.add(User(
                id=SECOND_ID,
                public_id="1000000003",
                nickname="SecondCinemaGuest",
                gender="male",
                is_active=True,
            ))

            db.flush()

            db.add(RoomMember(
                room_id=ROOM_ID,
                user_id=SECOND_ID,
                ghost=False,
            ))

            db.add(RoomLivePresence(
                room_id=ROOM_ID,
                user_id=SECOND_ID,
                last_seen_at=self.now,
            ))

    def test_postgres_concurrent_dj_assignment(self):
        self.add_second_guest()

        barrier = Barrier(2)

        def assign_target(target):
            barrier.wait(timeout=10)

            with self.sessions.begin() as db:
                db.execute(text(
                    "SET LOCAL lock_timeout = '8s'"
                ))

                result = dj.set_dj(
                    db,
                    ROOM_ID,
                    db.get(User, OWNER_ID),
                    target,
                )

                self.assertEqual(
                    result["dj_user_id"],
                    target,
                )

                return target

        with ThreadPoolExecutor(
            max_workers=2,
        ) as pool:

            results = list(
                pool.map(
                    assign_target,
                    [GUEST_ID, SECOND_ID],
                )
            )

        self.assertCountEqual(
            results,
            [GUEST_ID, SECOND_ID],
        )

        self.assertEqual(
            self.count_grants(),
            1,
        )

        self.assertIn(
            self.current(),
            (GUEST_ID, SECOND_ID),
        )

    def test_postgres_revocation_blocks_controller(self):
        self.assign()

        revoked = Event()
        started = Event()
        release = Event()

        def revoke():
            with self.sessions.begin() as db:
                dj.set_dj(
                    db,
                    ROOM_ID,
                    db.get(User, OWNER_ID),
                    None,
                )

                revoked.set()

                if not release.wait(10):
                    raise RuntimeError(
                        "Revocation test timeout"
                    )

        def controller():
            if not revoked.wait(10):
                raise RuntimeError(
                    "Controller test timeout"
                )

            with self.sessions() as db:
                db.execute(text(
                    "SET LOCAL lock_timeout = '8s'"
                ))

                guest = db.get(
                    User, GUEST_ID
                )

                started.set()

                try:
                    dj.require_controller(
                        db,
                        ROOM_ID,
                        guest,
                    )

                except HTTPException as exc:
                    return exc.status_code

                return 200

        with ThreadPoolExecutor(
            max_workers=2,
        ) as pool:
            first = pool.submit(revoke)

            second = pool.submit(
                controller
            )

            try:
                self.assertTrue(
                    started.wait(10)
                )

            finally:
                release.set()

            first.result(timeout=15)

            self.assertEqual(
                second.result(timeout=15),
                403,
            )

        self.assertEqual(
            self.count_grants(),
            0,
        )

    def test_postgres_membership_delete_cascade(self):
        self.assign()

        self.assertEqual(
            self.count_grants(),
            1,
        )

        with self.sessions.begin() as db:
            member = db.query(
                RoomMember
            ).filter_by(
                room_id=ROOM_ID,
                user_id=GUEST_ID,
            ).one()

            db.delete(member)

        self.assertEqual(
            self.count_grants(),
            0,
        )

    def test_postgres_presence_delete_cascade(self):
        self.assign()

        with self.sessions.begin() as db:
            row = db.get(
                RoomLivePresence,
                (ROOM_ID, GUEST_ID),
            )

            db.delete(row)

        self.assertEqual(
            self.count_grants(),
            0,
        )

        with self.sessions.begin() as db:
            db.add(RoomLivePresence(
                room_id=ROOM_ID,
                user_id=GUEST_ID,
                last_seen_at=self.now,
            ))

        self.assertIsNone(
            self.current()
        )

    def test_postgres_stale_presence_revocation(self):
        self.assign()

        with self.sessions.begin() as db:
            row = db.get(
                RoomLivePresence,
                (ROOM_ID, GUEST_ID),
            )

            row.last_seen_at = (
                self.now
                - timedelta(seconds=120)
            )

        with self.sessions.begin() as db:
            row = life.prepare_presence_touch(
                db,
                ROOM_ID,
                GUEST_ID,
                self.now,
            )

            row.last_seen_at = self.now

        self.assertEqual(
            self.count_grants(),
            0,
        )

        self.assertIsNone(
            self.current()
        )

        self.assign()

        self.assertEqual(
            self.current(),
            GUEST_ID,
        )

    def test_postgres_rejects_grant_without_presence(self):
        self.assign()

        with self.sessions.begin() as db:
            db.delete(db.get(
                RoomLivePresence,
                (ROOM_ID, GUEST_ID),
            ))

        self.assertEqual(
            self.count_grants(),
            0,
        )

        with self.assertRaises(
            IntegrityError
        ):
            with self.sessions.begin() as db:
                member = db.query(
                    RoomMember
                ).filter_by(
                    room_id=ROOM_ID,
                    user_id=GUEST_ID,
                ).one()

                db.add(RoomCinemaDJ(
                    room_id=ROOM_ID,
                    user_id=GUEST_ID,
                    member_id=member.id,
                    member_joined_at=(
                        member.joined_at
                    ),
                    granted_by=OWNER_ID,
                    granted_at=self.now,
                    activation_epoch=(
                        "cinema-test-epoch-001"
                    ),
                ))

                db.flush()

        self.assertEqual(
            self.count_grants(),
            0,
        )


    def test_postgres_ghost_roundtrip_revokes_dj(self):
        from app.admin_models import AdminRole

        self.assign()

        with self.sessions.begin() as db:
            db.add(AdminRole(
                user_id=GUEST_ID,
                role="DA",
                ghost_mode=True,
            ))

        self.assertIsNone(self.current())

        with self.sessions.begin() as db:
            db.get(
                AdminRole, GUEST_ID
            ).ghost_mode = False

        self.assertIsNone(self.current())

        self.assign()
        self.assertEqual(
            self.current(), GUEST_ID
        )

    def test_postgres_deleted_account_ban_revokes_dj(self):
        from app.admin_models import UserBan

        self.assign()

        with self.sessions.begin() as db:
            ban = UserBan(
                user_id=GUEST_ID,
                banned_by=OWNER_ID,
                ban_type="account",
                reason="Cinema test",
                active=True,
            )

            db.add(ban)
            db.flush()
            ban_id = ban.id

        self.assertIsNone(self.current())

        with self.sessions.begin() as db:
            db.delete(db.get(UserBan, ban_id))

        self.assertIsNone(self.current())

        self.assign()
        self.assertEqual(
            self.current(), GUEST_ID
        )

    def test_postgres_deleted_room_ban_revokes_dj(self):
        from app.room_ban_models import RoomUserBan

        self.assign()

        with self.sessions.begin() as db:
            ban = RoomUserBan(
                room_id=ROOM_ID,
                user_id=GUEST_ID,
                banned_by=OWNER_ID,
                reason="Cinema test",
                active=True,
            )

            db.add(ban)
            db.flush()
            ban_id = ban.id

        self.assertIsNone(self.current())

        with self.sessions.begin() as db:
            db.delete(db.get(RoomUserBan, ban_id))

        self.assertIsNone(self.current())

    def test_postgres_deleted_room_wide_ban_revokes_dj(self):
        from app.admin_models import RoomAdminBan

        self.assign()

        with self.sessions.begin() as db:
            ban = RoomAdminBan(
                room_id=ROOM_ID,
                banned_by=OWNER_ID,
                reason="Cinema test",
                active=True,
            )

            db.add(ban)
            db.flush()
            ban_id = ban.id

        self.assertIsNone(self.current())

        with self.sessions.begin() as db:
            db.delete(db.get(RoomAdminBan, ban_id))

        self.assertIsNone(self.current())

    def test_postgres_revocation_rollback_preserves_dj(self):
        from app.admin_models import UserBan
        from app.room_cinema_revocation import (
            revision_snapshot,
        )

        self.assign()

        with self.sessions() as db:
            before = revision_snapshot(
                db, ROOM_ID, GUEST_ID
            )

            db.add(UserBan(
                user_id=GUEST_ID,
                banned_by=OWNER_ID,
                ban_type="account",
                reason="Rollback test",
                active=True,
            ))

            db.flush()

            self.assertNotEqual(
                revision_snapshot(
                    db, ROOM_ID, GUEST_ID
                ),
                before,
            )

            db.rollback()

            self.assertEqual(
                revision_snapshot(
                    db, ROOM_ID, GUEST_ID
                ),
                before,
            )

        self.assertEqual(
            self.current(), GUEST_ID
        )

    def test_postgres_other_account_revision_isolated(self):
        from app.admin_models import UserBan

        self.add_second_guest()
        self.assign()

        with self.sessions.begin() as db:
            db.add(UserBan(
                user_id=SECOND_ID,
                banned_by=OWNER_ID,
                ban_type="account",
                reason="Isolation test",
                active=True,
            ))

        self.assertEqual(
            self.current(), GUEST_ID
        )

    def test_postgres_member_ghost_roundtrip_revokes_dj(self):
        self.assign()

        for ghost in (True, False):
            with self.sessions.begin() as db:
                member = db.query(
                    RoomMember
                ).filter_by(
                    room_id=ROOM_ID,
                    user_id=GUEST_ID,
                ).one()

                member.ghost = ghost

            self.assertIsNone(self.current())



if __name__ == "__main__":
    unittest.main()
