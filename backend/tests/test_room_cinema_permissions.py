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

from app import room_cinema_dj as dj
from app.room_cinema_models import RoomCinemaDJ
from app.room_cinema_models import RoomCinemaRevocation
from app.room_cinema_models import RoomCinemaPlayback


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
            RoomCinemaPlayback,
            RoomCinemaRevocation,
            RoomCinemaDJ,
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
            "ROOM_CINEMA_ACTIVATION_EPOCH":
                "cinema-test-epoch-001",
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


    def assign_dj(self):
        with self.sessions.begin() as db:
            return dj.set_dj(
                db, ROOM_ID,
                db.get(User, OWNER_ID),
                GUEST_ID,
            )

    def read_dj(self):
        with self.sessions() as db:
            return dj.current_dj(
                db, db.get(Room, ROOM_ID)
            )

    def test_cinema_owner_default_controller(self):
        with self.sessions.begin() as db:
            owner = db.get(User, OWNER_ID)
            room = dj.require_controller(
                db, ROOM_ID, owner
            )
            view = dj.role_view(db, room, owner)
            self.assertTrue(view["can_control"])
            self.assertTrue(view["can_assign_dj"])
            self.assertIsNone(view["dj_user_id"])

    def test_cinema_listener_not_controller(self):
        with self.sessions() as db:
            guest = db.get(User, GUEST_ID)
            with self.assertRaises(HTTPException) as e:
                dj.require_controller(db, ROOM_ID, guest)
            self.assertEqual(e.exception.status_code, 403)

    def test_cinema_owner_assigns_dj(self):
        self.assertEqual(
            self.assign_dj()["dj_user_id"],
            GUEST_ID,
        )
        with self.sessions.begin() as db:
            guest = db.get(User, GUEST_ID)
            room = dj.require_controller(
                db, ROOM_ID, guest
            )
            view = dj.role_view(db, room, guest)
            self.assertTrue(view["is_dj"])
            self.assertTrue(view["can_control"])
            self.assertFalse(view["can_assign_dj"])

    def test_cinema_guest_cannot_assign_dj(self):
        with self.sessions() as db:
            with self.assertRaises(HTTPException) as e:
                dj.set_dj(
                    db, ROOM_ID,
                    db.get(User, GUEST_ID),
                    OWNER_ID,
                )
            self.assertEqual(e.exception.status_code, 403)

    def test_cinema_dj_cannot_revoke_grant(self):
        self.assign_dj()
        with self.sessions() as db:
            with self.assertRaises(HTTPException) as e:
                dj.set_dj(
                    db, ROOM_ID,
                    db.get(User, GUEST_ID), None
                )
            self.assertEqual(e.exception.status_code, 403)
        self.assertEqual(self.read_dj(), GUEST_ID)

    def test_cinema_owner_revokes_dj(self):
        self.assign_dj()
        with self.sessions.begin() as db:
            result = dj.set_dj(
                db, ROOM_ID,
                db.get(User, OWNER_ID), None
            )
            self.assertIsNone(result["dj_user_id"])
        self.test_cinema_listener_not_controller()

    def test_cinema_revoke_idempotent(self):
        with self.sessions.begin() as db:
            for _ in range(2):
                result = dj.set_dj(
                    db, ROOM_ID,
                    db.get(User, OWNER_ID), None
                )
                self.assertIsNone(result["dj_user_id"])

    def test_cinema_owner_cannot_assign_self(self):
        with self.sessions() as db:
            with self.assertRaises(HTTPException) as e:
                dj.set_dj(
                    db, ROOM_ID,
                    db.get(User, OWNER_ID), OWNER_ID
                )
            self.assertEqual(e.exception.status_code, 409)

    def test_cinema_dj_departure_invalidates_grant(self):
        self.assign_dj()
        with self.sessions.begin() as db:
            db.delete(self.member(db))
        self.assertIsNone(self.read_dj())

    def test_cinema_dj_rejoin_requires_new_grant(self):
        self.assign_dj()
        with self.sessions.begin() as db:
            old = self.member(db)
            joined = old.joined_at
            db.delete(old)
            db.flush()
            db.add(RoomMember(
                room_id=ROOM_ID,
                user_id=GUEST_ID,
                ghost=False,
                joined_at=joined + timedelta(seconds=2),
            ))
        self.assertIsNone(self.read_dj())
        self.test_cinema_listener_not_controller()
        self.assign_dj()
        self.assertEqual(self.read_dj(), GUEST_ID)

    def test_cinema_dj_stale_presence_denied(self):
        self.assign_dj()
        with self.sessions.begin() as db:
            row = db.get(
                RoomLivePresence, (ROOM_ID, GUEST_ID)
            )
            row.last_seen_at = (
                self.now - timedelta(seconds=120)
            )
        self.assertIsNone(self.read_dj())

    def test_cinema_dj_ban_invalidates_access(self):
        self.assign_dj()
        self.add(RoomBan(
            room_id=ROOM_ID,
            user_id=GUEST_ID,
            banned_by=OWNER_ID,
        ))
        self.assertIsNone(self.read_dj())

    def test_cinema_dj_ghost_invalidates_access(self):
        self.assign_dj()
        self.add(AdminRole(
            user_id=GUEST_ID,
            role="DA",
            ghost_mode=True,
        ))
        self.assertIsNone(self.read_dj())

    def test_cinema_dj_ownership_change_invalidates(self):
        self.assign_dj()
        with self.sessions.begin() as db:
            db.get(Room, ROOM_ID).owner_id = GUEST_ID
        self.assertIsNone(self.read_dj())

    def test_cinema_dj_reassignment_single_row(self):
        self.assign_dj()
        self.assign_dj()
        with self.sessions() as db:
            self.assertEqual(
                db.query(RoomCinemaDJ).count(), 1
            )

    def test_cinema_nonmember_cannot_be_dj(self):
        with self.sessions.begin() as db:
            db.delete(self.member(db))
        with self.sessions() as db:
            with self.assertRaises(HTTPException) as e:
                dj.set_dj(
                    db, ROOM_ID,
                    db.get(User, OWNER_ID), GUEST_ID
                )
            self.assertEqual(e.exception.status_code, 403)


    def make_dj_client(self, actor_id):
        app = FastAPI()

        def session_dependency():
            with self.sessions() as db:
                yield db

        def authenticated(
            db=Depends(api.get_db),
        ):
            user = db.get(User, actor_id)

            if user is None:
                raise HTTPException(
                    401, "authentication_required"
                )

            return user

        app.dependency_overrides[
            api.get_db
        ] = session_dependency

        app.include_router(
            api.register_auth(authenticated)
        )

        client = TestClient(app)
        self.addCleanup(client.close)

        return client

    def dj_path(self, action):
        return (
            f"/v1/rooms/{ROOM_ID}/cinema/"
            + action
        )

    def test_dj_http_owner_roles(self):
        client = self.make_dj_client(OWNER_ID)

        result = client.get(
            self.dj_path("roles")
        )

        self.assertEqual(result.status_code, 200)

        data = result.json()

        self.assertTrue(data["is_owner"])
        self.assertTrue(data["can_control"])
        self.assertTrue(data["can_assign_dj"])
        self.assertIsNone(data["dj_user_id"])

        self.assertIn(
            "no-store",
            result.headers["Cache-Control"],
        )

    def test_dj_http_listener_roles(self):
        client = self.make_dj_client(GUEST_ID)

        result = client.get(
            self.dj_path("roles")
        )

        self.assertEqual(result.status_code, 200)
        self.assertFalse(
            result.json()["can_control"]
        )
        self.assertFalse(
            result.json()["can_assign_dj"]
        )

    def test_dj_http_owner_assignment(self):
        client = self.make_dj_client(OWNER_ID)

        result = client.put(
            self.dj_path("dj"),
            json={"user_id": GUEST_ID},
        )

        self.assertEqual(result.status_code, 200)

        self.assertEqual(
            result.json()["dj_user_id"],
            GUEST_ID,
        )

        self.assertEqual(self.read_dj(), GUEST_ID)

    def test_dj_http_granted_permissions(self):
        self.assign_dj()

        client = self.make_dj_client(GUEST_ID)

        result = client.get(
            self.dj_path("roles")
        )

        self.assertEqual(result.status_code, 200)

        self.assertTrue(result.json()["is_dj"])
        self.assertTrue(result.json()["can_control"])
        self.assertFalse(
            result.json()["can_assign_dj"]
        )

    def test_dj_http_guest_assignment_denied(self):
        client = self.make_dj_client(GUEST_ID)

        result = client.put(
            self.dj_path("dj"),
            json={"user_id": GUEST_ID},
        )

        self.assertEqual(result.status_code, 403)
        self.assertIsNone(self.read_dj())

    def test_dj_http_revoke(self):
        self.assign_dj()

        client = self.make_dj_client(OWNER_ID)

        result = client.put(
            self.dj_path("dj"),
            json={"user_id": None},
        )

        self.assertEqual(result.status_code, 200)
        self.assertIsNone(self.read_dj())

    def test_dj_http_dj_cannot_revoke(self):
        self.assign_dj()

        client = self.make_dj_client(GUEST_ID)

        result = client.put(
            self.dj_path("dj"),
            json={"user_id": None},
        )

        self.assertEqual(result.status_code, 403)
        self.assertEqual(self.read_dj(), GUEST_ID)

    def test_dj_http_missing_field_rejected(self):
        self.assign_dj()

        client = self.make_dj_client(OWNER_ID)

        result = client.put(
            self.dj_path("dj"),
            json={},
        )

        self.assertEqual(result.status_code, 422)
        self.assertEqual(self.read_dj(), GUEST_ID)

    def test_dj_http_invalid_target_rejected(self):
        client = self.make_dj_client(OWNER_ID)

        for value in (
            "",
            123,
            True,
            [],
            {},
            "x" * 65,
        ):
            with self.subTest(value=value):
                result = client.put(
                    self.dj_path("dj"),
                    json={"user_id": value},
                )

                self.assertEqual(
                    result.status_code,
                    422,
                )

        self.assertIsNone(self.read_dj())

    def test_dj_http_actor_spoofing_rejected(self):
        client = self.make_dj_client(GUEST_ID)

        result = client.put(
            self.dj_path("dj"),
            json={
                "user_id": GUEST_ID,
                "actor_id": OWNER_ID,
            },
        )

        self.assertEqual(result.status_code, 422)
        self.assertIsNone(self.read_dj())

    def test_dj_http_missing_identity_denied(self):
        client = self.make_dj_client("unknown-user")

        result = client.get(
            self.dj_path("roles")
        )

        self.assertEqual(result.status_code, 401)

    def test_dj_http_nonmember_denied(self):
        with self.sessions.begin() as db:
            db.delete(self.member(db))

        client = self.make_dj_client(GUEST_ID)

        result = client.get(
            self.dj_path("roles")
        )

        self.assertEqual(result.status_code, 403)

    def test_dj_http_departed_target_denied(self):
        with self.sessions.begin() as db:
            db.delete(self.member(db))

        client = self.make_dj_client(OWNER_ID)

        result = client.put(
            self.dj_path("dj"),
            json={"user_id": GUEST_ID},
        )

        self.assertEqual(result.status_code, 403)
        self.assertIsNone(self.read_dj())

    def test_dj_http_disabled_feature(self):
        client = self.make_dj_client(OWNER_ID)

        with patch.dict(os.environ, {
            "ROOM_CINEMA_ENABLED": "false",
        }):
            result = client.put(
                self.dj_path("dj"),
                json={"user_id": GUEST_ID},
            )

            self.assertEqual(
                result.status_code,
                404,
            )

            result = client.get(
                self.dj_path("roles")
            )

            self.assertEqual(
                result.status_code,
                404,
            )

        self.assertIsNone(self.read_dj())

    def test_dj_http_failed_assignment_preserves_grant(self):
        self.assign_dj()

        client = self.make_dj_client(OWNER_ID)

        result = client.put(
            self.dj_path("dj"),
            json={"user_id": "unknown-user"},
        )

        self.assertEqual(result.status_code, 403)
        self.assertEqual(self.read_dj(), GUEST_ID)

    def test_dj_http_revoked_controller_permissions(self):
        self.assign_dj()

        owner = self.make_dj_client(OWNER_ID)
        guest = self.make_dj_client(GUEST_ID)

        result = owner.put(
            self.dj_path("dj"),
            json={"user_id": None},
        )

        self.assertEqual(result.status_code, 200)

        result = guest.get(
            self.dj_path("roles")
        )

        self.assertEqual(result.status_code, 200)
        self.assertFalse(result.json()["is_dj"])
        self.assertFalse(result.json()["can_control"])


    def test_dj_lifecycle_fresh_heartbeat(self):
        from app import room_cinema_lifecycle as life

        self.assign_dj()

        with self.sessions.begin() as db:
            with patch.object(life, "lock_room") as lock:
                row = life.prepare_presence_touch(
                    db, ROOM_ID, GUEST_ID, self.now
                )

                self.assertIsNotNone(row)
                lock.assert_not_called()

        self.assertEqual(self.read_dj(), GUEST_ID)

    def test_dj_lifecycle_stale_reconnect_revoked(self):
        from app import room_cinema_lifecycle as life

        self.assign_dj()

        with self.sessions.begin() as db:
            row = db.get(
                RoomLivePresence,
                (ROOM_ID, GUEST_ID),
            )

            row.last_seen_at = (
                self.now - timedelta(seconds=120)
            )

        with self.sessions.begin() as db:
            row = life.prepare_presence_touch(
                db, ROOM_ID, GUEST_ID, self.now
            )

            row.last_seen_at = self.now

        self.assertIsNone(self.read_dj())

        with self.sessions() as db:
            self.assertEqual(
                db.query(RoomCinemaDJ).count(), 0
            )

        self.test_cinema_listener_not_controller()

    def test_dj_lifecycle_missing_presence_revoked(self):
        from app import room_cinema_lifecycle as life

        self.assign_dj()

        with self.sessions.begin() as db:
            db.delete(db.get(
                RoomLivePresence,
                (ROOM_ID, GUEST_ID),
            ))

        with self.sessions.begin() as db:
            row = life.prepare_presence_touch(
                db, ROOM_ID, GUEST_ID, self.now
            )

            self.assertIsNone(row)

            db.add(RoomLivePresence(
                room_id=ROOM_ID,
                user_id=GUEST_ID,
                last_seen_at=self.now,
            ))

        self.assertIsNone(self.read_dj())

    def test_dj_lifecycle_other_user_preserved(self):
        from app import room_cinema_lifecycle as life

        self.assign_dj()

        with self.sessions.begin() as db:
            life.revoke_dj(
                db, ROOM_ID, OWNER_ID
            )

        self.assertEqual(self.read_dj(), GUEST_ID)

    def test_dj_lifecycle_other_room_preserved(self):
        from app import room_cinema_lifecycle as life

        self.assign_dj()

        with self.sessions.begin() as db:
            life.revoke_dj(
                db, "different-room", GUEST_ID
            )

        self.assertEqual(self.read_dj(), GUEST_ID)

    def test_dj_lifecycle_reassignment_allowed(self):
        from app import room_cinema_lifecycle as life

        self.assign_dj()

        with self.sessions.begin() as db:
            life.revoke_dj(
                db, ROOM_ID, GUEST_ID
            )

        self.assertIsNone(self.read_dj())

        self.assign_dj()

        self.assertEqual(self.read_dj(), GUEST_ID)

    def test_dj_lifecycle_grace_boundary(self):
        from types import SimpleNamespace
        from app import room_cinema_lifecycle as life

        for seconds, expired in (
            (0, False),
            (47, False),
            (48, False),
            (49, True),
            (120, True),
        ):
            with self.subTest(seconds=seconds):
                row = SimpleNamespace(
                    last_seen_at=(
                        self.now
                        - timedelta(seconds=seconds)
                    )
                )

                self.assertEqual(
                    life.presence_expired(row, self.now),
                    expired,
                )

    def test_dj_lifecycle_revoke_idempotent(self):
        from app import room_cinema_lifecycle as life

        self.assign_dj()

        with self.sessions.begin() as db:
            self.assertTrue(
                life.revoke_dj(
                    db, ROOM_ID, GUEST_ID
                )
            )

            self.assertFalse(
                life.revoke_dj(
                    db, ROOM_ID, GUEST_ID
                )
            )

        self.assertIsNone(self.read_dj())

    def test_dj_lifecycle_transaction_rollback(self):
        from app import room_cinema_lifecycle as life

        self.assign_dj()

        with self.sessions() as db:
            life.revoke_dj(
                db, ROOM_ID, GUEST_ID
            )

            db.rollback()

        self.assertEqual(self.read_dj(), GUEST_ID)

    def test_dj_lifecycle_presence_cascade_schema(self):
        constraints = (
            RoomCinemaDJ.__table__.foreign_key_constraints
        )

        matches = [
            fk for fk in constraints
            if fk.name == "fk_cinema_dj_live_presence"
        ]

        self.assertEqual(len(matches), 1)
        self.assertEqual(
            matches[0].ondelete, "CASCADE"
        )

        self.assertEqual(
            {c.name for c in matches[0].columns},
            {"room_id", "user_id"},
        )


    def dj_history_time(self):
        with self.sessions() as db:
            grant = db.get(RoomCinemaDJ, ROOM_ID)
            return dj.utc_time(grant.granted_at)

    def test_dj_history_lifted_room_ban(self):
        self.assign_dj()
        at = self.dj_history_time()

        self.add(RoomUserBan(
            room_id=ROOM_ID,
            user_id=GUEST_ID,
            banned_by=OWNER_ID,
            active=False,
            reason="Cinema test",
            created_at=at + timedelta(microseconds=1),
            expires_at=at + timedelta(hours=1),
        ))

        self.assertIsNone(self.read_dj())
        self.test_cinema_listener_not_controller()

    def test_dj_history_lifted_account_ban(self):
        self.assign_dj()
        at = self.dj_history_time()

        self.add(UserBan(
            user_id=GUEST_ID,
            banned_by=OWNER_ID,
            ban_type="account",
            active=False,
            reason="Cinema test",
            created_at=at + timedelta(microseconds=1),
            expires_at=at + timedelta(hours=1),
        ))

        self.assertIsNone(self.read_dj())
        self.test_cinema_listener_not_controller()

    def test_dj_history_lifted_room_wide_ban(self):
        self.assign_dj()
        at = self.dj_history_time()

        self.add(RoomAdminBan(
            room_id=ROOM_ID,
            banned_by=OWNER_ID,
            active=False,
            reason="Cinema test",
            created_at=at + timedelta(microseconds=1),
            expires_at=at + timedelta(hours=1),
        ))

        self.assertIsNone(self.read_dj())

    def test_dj_history_expired_room_ban(self):
        self.assign_dj()
        at = self.dj_history_time()

        self.add(RoomUserBan(
            room_id=ROOM_ID,
            user_id=GUEST_ID,
            banned_by=OWNER_ID,
            active=True,
            reason="Cinema test",
            created_at=at,
            expires_at=at,
        ))

        self.assertIsNone(self.read_dj())

    def test_dj_history_old_ban_preserves_grant(self):
        self.assign_dj()
        at = self.dj_history_time()

        self.add(RoomUserBan(
            room_id=ROOM_ID,
            user_id=GUEST_ID,
            banned_by=OWNER_ID,
            active=False,
            reason="Historical test ban",
            created_at=at - timedelta(days=2),
            expires_at=at - timedelta(days=1),
        ))

        self.assertEqual(self.read_dj(), GUEST_ID)

    def test_dj_history_other_user_preserves_grant(self):
        self.assign_dj()
        at = self.dj_history_time()

        self.add(UserBan(
            user_id=OWNER_ID,
            banned_by=OWNER_ID,
            ban_type="account",
            active=False,
            reason="Other account test",
            created_at=at + timedelta(microseconds=1),
            expires_at=at + timedelta(hours=1),
        ))

        self.assertEqual(self.read_dj(), GUEST_ID)

    def test_dj_history_new_assignment_allowed(self):
        self.assign_dj()
        at = self.dj_history_time()

        self.add(RoomUserBan(
            room_id=ROOM_ID,
            user_id=GUEST_ID,
            banned_by=OWNER_ID,
            active=False,
            reason="Lifted ban",
            created_at=at,
            expires_at=at,
        ))

        self.assertIsNone(self.read_dj())

        self.assign_dj()

        self.assertEqual(self.read_dj(), GUEST_ID)

    def test_dj_history_active_ban_blocks_assignment(self):
        self.add(RoomUserBan(
            room_id=ROOM_ID,
            user_id=GUEST_ID,
            banned_by=OWNER_ID,
            active=True,
            reason="Active test ban",
            expires_at=self.now + timedelta(hours=1),
        ))

        with self.assertRaises(HTTPException) as exc:
            self.assign_dj()

        self.assertEqual(exc.exception.status_code, 403)
        self.assertIsNone(self.read_dj())


    def test_dj_epoch_rotation_invalidates(self):
        self.assign_dj()

        self.assertEqual(
            self.read_dj(), GUEST_ID
        )

        with patch.dict(os.environ, {
            "ROOM_CINEMA_ACTIVATION_EPOCH":
                "cinema-test-epoch-002",
        }):
            self.assertIsNone(self.read_dj())

            self.test_cinema_listener_not_controller()

    def test_dj_epoch_new_assignment_allowed(self):
        self.assign_dj()

        with patch.dict(os.environ, {
            "ROOM_CINEMA_ACTIVATION_EPOCH":
                "cinema-test-epoch-002",
        }):
            self.assertIsNone(self.read_dj())

            self.assign_dj()

            self.assertEqual(
                self.read_dj(), GUEST_ID
            )

            with self.sessions() as db:
                grant = db.get(
                    RoomCinemaDJ, ROOM_ID
                )

                self.assertEqual(
                    grant.activation_epoch,
                    "cinema-test-epoch-002",
                )

    def test_dj_epoch_missing_assignment_denied(self):
        with patch.dict(os.environ, {
            "ROOM_CINEMA_ACTIVATION_EPOCH": "",
        }):
            with self.assertRaises(HTTPException) as exc:
                self.assign_dj()

            self.assertEqual(
                exc.exception.status_code,
                503,
            )

            self.assertIsNone(self.read_dj())

    def test_dj_epoch_missing_existing_grant_denied(self):
        self.assign_dj()

        with patch.dict(os.environ, {
            "ROOM_CINEMA_ACTIVATION_EPOCH": "",
        }):
            self.assertIsNone(self.read_dj())

            self.test_cinema_listener_not_controller()

    def test_dj_rtc_disabled_original_path(self):
        from app import room_cinema_lifecycle as life

        with patch.dict(os.environ, {
            "ROOM_CINEMA_ENABLED": "false",
        }):
            with self.sessions() as db:
                with patch.object(
                    life,
                    "prepare_presence_touch",
                ) as prepare:

                    row = life.presence_for_touch(
                        db,
                        ROOM_ID,
                        GUEST_ID,
                        self.now,
                    )

                    self.assertIsNotNone(row)

                    prepare.assert_not_called()

    def test_dj_rtc_enabled_lifecycle_path(self):
        from app import room_cinema_lifecycle as life

        with self.sessions() as db:
            with patch.object(
                life,
                "prepare_presence_touch",
                wraps=life.prepare_presence_touch,
            ) as prepare:

                row = life.presence_for_touch(
                    db,
                    ROOM_ID,
                    GUEST_ID,
                    self.now,
                )

                self.assertIsNotNone(row)

                prepare.assert_called_once()

    def test_dj_disabled_reactivation_new_epoch(self):
        self.assign_dj()

        with patch.dict(os.environ, {
            "ROOM_CINEMA_ENABLED": "false",
        }):
            self.assertIsNone(self.read_dj())

        with patch.dict(os.environ, {
            "ROOM_CINEMA_ENABLED": "true",
            "ROOM_CINEMA_ACTIVATION_EPOCH":
                "cinema-test-epoch-003",
        }):
            self.assertIsNone(self.read_dj())

            self.test_cinema_listener_not_controller()

            self.assign_dj()

            self.assertEqual(
                self.read_dj(), GUEST_ID
            )







    def cinema_playback_command(
        self, action, revision, uid=OWNER_ID, **fields
    ):
        if action == "load":
            fields.setdefault("duration_seconds", 300)

        from app.room_cinema_playback_store import apply_playback
        from app.room_cinema_activation import activation_epoch

        with self.sessions.begin() as db:
            return apply_playback(
                db, ROOM_ID, db.get(User, uid),
                action=action,
                expected_epoch=activation_epoch(),
                expected_revision=revision,
                **fields,
            )

    def cinema_playback_read(self, uid=GUEST_ID):
        from app.room_cinema_playback_store import read_playback

        with self.sessions() as db:
            return read_playback(
                db, ROOM_ID, db.get(User, uid)
            )

    def test_playback_initial_read_no_write(self):
        state = self.cinema_playback_read()

        self.assertIsNone(state["video_id"])
        self.assertEqual(state["revision"], 0)

        with self.sessions() as db:
            self.assertEqual(
                db.query(RoomCinemaPlayback).count(), 0
            )

    def test_playback_persistent_load(self):
        self.cinema_playback_command(
            "load", 0, video_id="abcdefghijk"
        )

        state = self.cinema_playback_read()

        self.assertEqual(
            state["video_id"], "abcdefghijk"
        )
        self.assertEqual(state["revision"], 1)
        self.assertFalse(state["playing"])

    def test_playback_persistent_seek(self):
        self.cinema_playback_command(
            "load", 0, video_id="abcdefghijk"
        )

        self.cinema_playback_command(
            "seek", 1, position=150
        )

        state = self.cinema_playback_read()

        self.assertEqual(state["position"], 150)
        self.assertEqual(state["revision"], 2)

    def test_playback_listener_cannot_mutate(self):
        with self.assertRaises(HTTPException):
            self.cinema_playback_command(
                "load", 0, uid=GUEST_ID,
                video_id="abcdefghijk",
            )

        self.assertEqual(
            self.cinema_playback_read()["revision"], 0
        )

    def test_playback_dj_can_mutate(self):
        self.assign_dj()

        state = self.cinema_playback_command(
            "load", 0, uid=GUEST_ID,
            video_id="abcdefghijk",
        )

        self.assertEqual(state["revision"], 1)

    def test_playback_revoked_dj_denied(self):
        self.assign_dj()

        self.cinema_playback_command(
            "load", 0, uid=GUEST_ID,
            video_id="abcdefghijk",
        )

        with self.sessions.begin() as db:
            db.delete(db.get(RoomCinemaDJ, ROOM_ID))

        with self.assertRaises(HTTPException):
            self.cinema_playback_command(
                "play", 1, uid=GUEST_ID
            )

        self.assertFalse(
            self.cinema_playback_read()["playing"]
        )

    def test_playback_stale_revision_no_mutation(self):
        self.cinema_playback_command(
            "load", 0, video_id="abcdefghijk"
        )

        with self.assertRaisesRegex(
            ValueError, "cinema_stale_revision"
        ):
            self.cinema_playback_command("play", 0)

        state = self.cinema_playback_read()

        self.assertFalse(state["playing"])
        self.assertEqual(state["revision"], 1)

    def test_playback_new_epoch_hides_old_state(self):
        self.cinema_playback_command(
            "load", 0, video_id="abcdefghijk"
        )

        with patch.dict(os.environ, {
            "ROOM_CINEMA_ACTIVATION_EPOCH":
                "cinema-playback-new-epoch",
        }):
            state = self.cinema_playback_read()

            self.assertIsNone(state["video_id"])
            self.assertEqual(state["revision"], 0)

            self.cinema_playback_command(
                "load", 0, video_id="ABCDEFGHIJK"
            )

            self.assertEqual(
                self.cinema_playback_read()["video_id"],
                "ABCDEFGHIJK",
            )

    def test_playback_old_epoch_command_denied(self):
        from app.room_cinema_playback_store import apply_playback

        with self.sessions.begin() as db:
            with self.assertRaisesRegex(
                ValueError, "cinema_stale_activation"
            ):
                apply_playback(
                    db, ROOM_ID,
                    db.get(User, OWNER_ID),
                    action="load",
                    expected_epoch="old-cinema-epoch",
                    expected_revision=0,
                    video_id="abcdefghijk",
                )

    def test_playback_disabled(self):
        with patch.dict(os.environ, {
            "ROOM_CINEMA_ENABLED": "false",
        }):
            with self.assertRaisesRegex(
                ValueError,
                "cinema_activation_unavailable",
            ):
                self.cinema_playback_read()

    def test_playback_rollback(self):
        from app.room_cinema_playback_store import apply_playback
        from app.room_cinema_activation import activation_epoch

        with self.sessions() as db:
            apply_playback(
                db, ROOM_ID,
                db.get(User, OWNER_ID),
                action="load",
                expected_epoch=activation_epoch(),
                expected_revision=0,
                video_id="abcdefghijk",
                duration_seconds=300,
            )

            db.rollback()

        self.assertEqual(
            self.cinema_playback_read()["revision"], 0
        )


    def test_playback_duration_persisted(self):
        self.cinema_playback_command(
            "load", 0,
            video_id="abcdefghijk",
            duration_seconds=120,
        )

        self.assertEqual(
            self.cinema_playback_read()["duration_seconds"],
            120,
        )

    def test_playback_invalid_seek_preserves_state(self):
        self.cinema_playback_command(
            "load", 0,
            video_id="abcdefghijk",
            duration_seconds=120,
        )

        with self.assertRaisesRegex(
            ValueError, "cinema_position_past_end"
        ):
            self.cinema_playback_command(
                "seek", 1, position=121
            )

        state = self.cinema_playback_read()

        self.assertEqual(state["position"], 0)
        self.assertEqual(state["revision"], 1)

    def test_playback_database_duration_constraint(self):
        from sqlalchemy.exc import IntegrityError

        self.cinema_playback_command(
            "load", 0,
            video_id="abcdefghijk",
            duration_seconds=120,
        )

        with self.assertRaises(IntegrityError):
            with self.sessions.begin() as db:
                row = db.get(RoomCinemaPlayback, ROOM_ID)
                row.position = 121
                db.flush()

        self.assertEqual(
            self.cinema_playback_read()["position"], 0
        )


    def capture_playback_stamp(self, uid):
        from app.room_cinema_playback_auth import authorize_playback

        with self.sessions.begin() as db:
            _, stamp = authorize_playback(
                db, ROOM_ID, db.get(User, uid)
            )
            return stamp

    def test_playback_valid_controller_stamp(self):
        stamp = self.capture_playback_stamp(
            OWNER_ID
        )

        state = self.cinema_playback_command(
            "load", 0,
            video_id="abcdefghijk",
            expected_controller=stamp,
        )

        self.assertEqual(state["revision"], 1)

    def test_playback_old_grant_cannot_resume(self):
        self.assign_dj()

        stamp = self.capture_playback_stamp(
            GUEST_ID
        )

        with self.sessions.begin() as db:
            dj.set_dj(
                db, ROOM_ID,
                db.get(User, OWNER_ID),
                None,
            )

        self.assign_dj()

        with self.assertRaisesRegex(
            ValueError, "cinema_stale_controller"
        ):
            self.cinema_playback_command(
                "load", 0,
                uid=GUEST_ID,
                video_id="abcdefghijk",
                expected_controller=stamp,
            )

        self.assertEqual(
            self.cinema_playback_read()["revision"], 0
        )

    def test_playback_owner_revision_change(self):
        stamp = self.capture_playback_stamp(
            OWNER_ID
        )

        with self.sessions.begin() as db:
            db.add(RoomCinemaRevocation(
                key="u:" + OWNER_ID,
                room_id=None,
                user_id=OWNER_ID,
                revision=1,
            ))

        with self.assertRaisesRegex(
            ValueError, "cinema_stale_controller"
        ):
            self.cinema_playback_command(
                "load", 0,
                video_id="abcdefghijk",
                expected_controller=stamp,
            )

        self.assertEqual(
            self.cinema_playback_read()["revision"], 0
        )


    def cinema_socket_read(self, uid=GUEST_ID):
        from app.room_cinema_socket import read_socket_state

        return read_socket_state(
            ROOM_ID,
            uid,
            sessions=self.sessions,
        )

    def test_socket_initial_state(self):
        result = self.cinema_socket_read()

        self.assertEqual(
            result["type"], "cinema_state"
        )

        self.assertEqual(
            result["state"]["revision"], 0
        )

    def test_socket_shared_persistent_state(self):
        self.cinema_playback_command(
            "load", 0,
            video_id="abcdefghijk",
            duration_seconds=300,
        )

        owner = self.cinema_socket_read(
            OWNER_ID
        )

        guest = self.cinema_socket_read()

        for result in (owner, guest):
            self.assertEqual(
                result["state"]["video_id"],
                "abcdefghijk",
            )
            self.assertEqual(
                result["state"]["revision"], 1
            )
            self.assertEqual(
                result["state"]["duration_seconds"], 300
            )

    def test_socket_nonmember_denied(self):
        with self.sessions.begin() as db:
            db.delete(self.member(db))

        result = self.cinema_socket_read()

        self.assertEqual(
            result["code"], "cinema_access_denied"
        )
        self.assertNotIn("state", result)

    def test_socket_ghost_denied(self):
        with self.sessions.begin() as db:
            self.member(db).ghost = True

        result = self.cinema_socket_read()

        self.assertEqual(
            result["code"], "cinema_access_denied"
        )
        self.assertNotIn("state", result)

    def test_socket_missing_account_denied(self):
        result = self.cinema_socket_read(
            "nonexistent-account"
        )

        self.assertEqual(
            result["code"], "cinema_access_denied"
        )

    def test_socket_stale_presence_denied(self):
        with self.sessions.begin() as db:
            presence = db.get(
                RoomLivePresence,
                (ROOM_ID, GUEST_ID),
            )

            presence.last_seen_at = (
                self.now - timedelta(seconds=120)
            )

        result = self.cinema_socket_read()

        self.assertEqual(
            result["code"], "cinema_access_denied"
        )
        self.assertNotIn("state", result)


    def cinema_revision_feed(self):
        from app.room_cinema_revision_feed import read_versions

        return read_versions(
            [ROOM_ID],
            sessions=self.sessions,
        )

    def test_revision_feed_initial_state(self):
        from app.room_cinema_activation import activation_epoch

        self.assertEqual(
            self.cinema_revision_feed(),
            {ROOM_ID: (activation_epoch(), 0)},
        )

    def test_revision_feed_persistent_state(self):
        from app.room_cinema_activation import activation_epoch

        self.cinema_playback_command(
            "load", 0,
            video_id="abcdefghijk",
            duration_seconds=300,
        )

        self.assertEqual(
            self.cinema_revision_feed(),
            {ROOM_ID: (activation_epoch(), 1)},
        )

    def test_revision_feed_new_epoch(self):
        self.cinema_playback_command(
            "load", 0,
            video_id="abcdefghijk",
            duration_seconds=300,
        )

        epoch = "cinema-new-feed-epoch"

        with patch.dict(os.environ, {
            "ROOM_CINEMA_ACTIVATION_EPOCH": epoch,
        }):
            self.assertEqual(
                self.cinema_revision_feed(),
                {ROOM_ID: (epoch, 0)},
            )


if __name__ == "__main__":
    unittest.main()
