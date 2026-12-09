"""Real room authorization integration tests."""

import os
import tempfile
import unittest

from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi import (
    FastAPI,
    Depends,
    HTTPException,
)

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, Integer
from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.system_data import LidyaLedger
from app import system_logs

from app.models import User

from app.room_models import (
    Room,
    RoomMember,
    RoomLivePresence,
    RoomSeat,
    RoomBan,
)

from app.admin_models import (
    AdminRole,
    UserBan,
    RoomAdminBan,
)

from app.room_ban_models import RoomUserBan
from app.platform_models import UserBlock

from app.ban_workflow_models import (
    BanPresence,
    UserBrowserDevice,
)

from app.support_models import SupportAgent

from app.relationship_models import (
    Couple,
    CoupleRoom,
)

from app import room_cinema_api as api
from app import room_routes


ROOM_ID = "cinema-room"
PUBLIC_ID = "987654321012"
OWNER_ID = "owner-user"
GUEST_ID = "guest-user"


class CinemaRoomPermissionTests(unittest.TestCase):

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)

        path = Path(directory.name) / "room-test.db"

        engine = create_engine(
            "sqlite:///" + str(path),
            connect_args={
                "check_same_thread": False,
                "timeout": 30,
            },
        )

        self.addCleanup(engine.dispose)

        models = [
            User,
            LidyaLedger,
            Room,
            RoomMember,
            RoomLivePresence,
            RoomSeat,
            RoomBan,
            AdminRole,
            UserBan,
            RoomAdminBan,
            RoomUserBan,
            UserBlock,
            BanPresence,
            UserBrowserDevice,
            SupportAgent,
            Couple,
            CoupleRoom,
        ]

        # SQLite requires INTEGER PRIMARY KEY
        # for automatic row ID allocation.
        ledger_id = LidyaLedger.__table__.c.id

        with patch.object(
            ledger_id,
            "type",
            ledger_id.type.with_variant(
                Integer(),
                "sqlite",
            ),
        ):
            Base.metadata.create_all(
                bind=engine,
                tables=[
                    model.__table__
                    for model in models
                ],
            )

        # Keep audit logs inside the temporary
        # test directory.
        log_patch = patch.object(
            system_logs,
            "ROOT",
            Path(directory.name) / "audit",
        )

        log_patch.start()
        self.addCleanup(log_patch.stop)

        self.sessions = sessionmaker(
            bind=engine,
            expire_on_commit=False,
        )

        self.now = datetime.now(timezone.utc)

        flags = patch.dict(os.environ, {
            "ROOM_CINEMA_ENABLED": "true",
            "LIDYA_VOICE_COHORT_ENABLED": "false",
        })

        flags.start()
        self.addCleanup(flags.stop)

        with self.sessions.begin() as db:
            db.add_all([
                User(
                    id=OWNER_ID,
                    public_id="1000000001",
                    nickname="CinemaOwner",
                    gender="male",
                    is_active=True,
                ),
                User(
                    id=GUEST_ID,
                    public_id="1000000002",
                    nickname="CinemaGuest",
                    gender="male",
                    is_active=True,
                ),
            ])

            db.flush()

            db.add(Room(
                id=ROOM_ID,
                public_id=PUBLIC_ID,
                owner_id=OWNER_ID,
                name="Cinema Test",
                is_active=True,
            ))

            db.flush()

            for uid in (OWNER_ID, GUEST_ID):
                db.add(RoomMember(
                    room_id=ROOM_ID,
                    user_id=uid,
                    ghost=False,
                ))

                db.add(RoomLivePresence(
                    room_id=ROOM_ID,
                    user_id=uid,
                    last_seen_at=self.now,
                ))

    def add(self, obj):
        with self.sessions.begin() as db:
            db.add(obj)

    def member(self, db, user_id=GUEST_ID):
        return db.query(RoomMember).filter_by(
            room_id=ROOM_ID,
            user_id=user_id,
        ).one()

    def check_access(
        self,
        allowed,
        user_id=GUEST_ID,
        identifier=ROOM_ID,
        status=403,
    ):
        # Exercise both canonical permission paths.
        for cohort in ("false", "true"):
            with self.subTest(cohort=cohort):
                with patch.dict(os.environ, {
                    "LIDYA_VOICE_COHORT_ENABLED": cohort,
                }):
                    with self.sessions() as db:
                        user = db.get(User, user_id)

                        if allowed:
                            room = api.require_room(
                                db,
                                identifier,
                                user,
                            )

                            self.assertEqual(
                                room.id,
                                ROOM_ID,
                            )
                        else:
                            with self.assertRaises(
                                HTTPException
                            ) as error:
                                api.require_room(
                                    db,
                                    identifier,
                                    user,
                                )

                            self.assertEqual(
                                error.exception.status_code,
                                status,
                            )

    def test_live_listener_allowed_without_seat(self):
        self.check_access(True)

    def test_owner_allowed(self):
        self.check_access(
            True,
            user_id=OWNER_ID,
        )

    def test_public_room_id_resolved(self):
        self.check_access(
            True,
            identifier=PUBLIC_ID,
        )

    def test_seated_member_allowed(self):
        self.add(RoomSeat(
            room_id=ROOM_ID,
            seat_number=1,
            user_id=GUEST_ID,
        ))

        self.check_access(True)

    def test_nonmember_denied_even_with_presence(self):
        with self.sessions.begin() as db:
            db.delete(self.member(db))

        self.check_access(False)

    def test_member_without_presence_denied(self):
        with self.sessions.begin() as db:
            db.delete(db.get(
                RoomLivePresence,
                (ROOM_ID, GUEST_ID),
            ))

        self.check_access(False)

    def test_stale_presence_denied(self):
        with self.sessions.begin() as db:
            presence = db.get(
                RoomLivePresence,
                (ROOM_ID, GUEST_ID),
            )

            presence.last_seen_at = (
                self.now - timedelta(seconds=120)
            )

        self.check_access(False)

    def test_ghost_member_denied(self):
        with self.sessions.begin() as db:
            self.member(db).ghost = True

        self.check_access(False)

    def test_admin_ghost_mode_denied(self):
        self.add(AdminRole(
            user_id=GUEST_ID,
            role="DA",
            ghost_mode=True,
        ))

        self.check_access(False)

    def test_inactive_user_denied(self):
        with self.sessions.begin() as db:
            db.get(
                User,
                GUEST_ID,
            ).is_active = False

        self.check_access(False)

    def test_inactive_room_denied(self):
        with self.sessions.begin() as db:
            db.get(
                Room,
                ROOM_ID,
            ).is_active = False

        self.check_access(False)

    def test_owner_block_denied(self):
        self.add(UserBlock(
            blocker_id=OWNER_ID,
            blocked_id=GUEST_ID,
        ))

        self.check_access(False)

    def test_room_ban_denied(self):
        self.add(RoomBan(
            room_id=ROOM_ID,
            user_id=GUEST_ID,
            banned_by=OWNER_ID,
        ))

        self.check_access(False)

    def test_room_admin_user_ban_denied(self):
        self.add(RoomUserBan(
            room_id=ROOM_ID,
            user_id=GUEST_ID,
            banned_by=OWNER_ID,
            reason="test",
            active=True,
        ))

        self.check_access(False)

    def test_expired_room_user_ban_allowed(self):
        self.add(RoomUserBan(
            room_id=ROOM_ID,
            user_id=GUEST_ID,
            banned_by=OWNER_ID,
            reason="expired test",
            active=True,
            expires_at=(
                self.now - timedelta(hours=1)
            ),
        ))

        self.check_access(True)

    def test_global_user_ban_denied(self):
        self.add(UserBan(
            user_id=GUEST_ID,
            banned_by=OWNER_ID,
            ban_type="account",
            reason="test",
            active=True,
        ))

        self.check_access(False)

    def test_global_room_ban_denied(self):
        self.add(RoomAdminBan(
            room_id=ROOM_ID,
            banned_by=OWNER_ID,
            reason="test",
            active=True,
        ))

        self.check_access(False)

    def test_couple_room_denied(self):
        with self.sessions.begin() as db:
            db.add(Couple(
                id="test-couple",
                male_id=OWNER_ID,
                female_id=GUEST_ID,
                active=True,
            ))

            db.flush()

            db.add(CoupleRoom(
                couple_id="test-couple",
                room_id=ROOM_ID,
            ))

        self.check_access(
            False,
            status=409,
        )

    def test_disabled_feature_denied(self):
        with patch.dict(os.environ, {
            "ROOM_CINEMA_ENABLED": "false",
        }):
            self.check_access(
                False,
                status=404,
            )

    def make_client(self):
        app = FastAPI()

        def session_dependency():
            with self.sessions() as db:
                yield db

        def authenticated(
            db=Depends(api.get_db),
        ):
            return db.get(User, GUEST_ID)

        app.dependency_overrides[
            api.get_db
        ] = session_dependency

        app.include_router(
            api.register_auth(authenticated)
        )

        client = TestClient(app)
        self.addCleanup(client.close)

        return client

    def test_real_permission_blocks_upstream(self):
        with self.sessions.begin() as db:
            db.delete(self.member(db))

        client = self.make_client()

        with (
            patch.object(
                api,
                "youtube_configured",
                return_value=True,
            ),
            patch.object(
                api,
                "search_for_user",
            ) as search,
        ):
            result = client.post(
                f"/v1/rooms/{ROOM_ID}/cinema/search",
                json={"query": "test music"},
            )

        self.assertEqual(result.status_code, 403)
        search.assert_not_called()

    def test_real_permission_allows_search(self):
        client = self.make_client()

        with (
            patch.object(
                api,
                "youtube_configured",
                return_value=True,
            ),
            patch.object(
                api,
                "search_for_user",
                return_value=[
                    {"video_id": "abcdefghijk"}
                ],
            ) as search,
        ):
            result = client.post(
                f"/v1/rooms/{ROOM_ID}/cinema/search",
                json={"query": "test music"},
            )

        self.assertEqual(result.status_code, 200)

        search.assert_called_once_with(
            GUEST_ID,
            "test music",
            "all",
            "tr",
        )

        self.assertEqual(
            result.json()["count"],
            1,
        )

    def test_departure_during_search_blocks_results(self):
        client = self.make_client()

        def fake_search(*args):
            with self.sessions.begin() as db:
                db.delete(self.member(db))

            return [
                {"video_id": "abcdefghijk"}
            ]

        with (
            patch.object(
                api,
                "youtube_configured",
                return_value=True,
            ),
            patch.object(
                api,
                "search_for_user",
                side_effect=fake_search,
            ),
        ):
            result = client.post(
                f"/v1/rooms/{ROOM_ID}/cinema/search",
                json={"query": "test music"},
            )

        self.assertEqual(
            result.status_code,
            403,
        )

        self.assertNotIn(
            "abcdefghijk",
            result.text,
        )


if __name__ == "__main__":
    unittest.main()
