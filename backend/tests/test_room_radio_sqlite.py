import os
import json
import unittest

from datetime import datetime, timezone
from unittest.mock import patch

assert os.environ.get("DATABASE_URL") == "sqlite://"

from fastapi import HTTPException

from sqlalchemy import (
    create_engine, select, event, Integer
)

from sqlalchemy.orm import sessionmaker

from app.db import Base
from app.models import User

from app.room_models import (
    Room, RoomMember, RoomLivePresence
)

from app.room_camera_models import (
    RoomCameraSettings
)

from app.room_radio_models import (
    RoomRadioMode, RoomRadioDJ
)

from app.room_radio_queue_models import (
    RoomRadioRequest
)

from app.room_radio_playback_models import (
    RoomRadioPlayback
)

from app import room_routes

from datetime import timedelta

from app import room_radio_dj as dj

from app import room_radio_lifecycle as lifecycle

from app.room_stage_models import RoomStageMode
from app.room_cinema_models import RoomCinemaMode

from app import room_camera_settings as camera
from app import room_stage_mode as stage
from app import room_cinema_mode as cinema

from app.admin_models import (
    UserBan, RoomAdminBan
)

from app.room_ban_models import RoomUserBan
from app.ban_workflow_models import UserBrowserDevice
from app.room_models import RoomBan

from app.room_cinema_models import RoomCinemaRevocation
from app import couple_gifts

from app import room_radio_api as api
from app import room_radio_mode as modes
from app import room_radio_queue as queue
from app import room_radio_playback as player

from app.room_radio_access import require_room


EPOCH = "radio_test_epoch_123"

CATALOG = [
    {
        "id": "track1",
        "kind": "finite",
        "title": "Test song",
        "artist": "Test artist",
        "duration_ms": 180000,
        "url": "https://media.example.org/a.mp3",
        "approved": True,
        "rights_ref": "test_only"
    },
    {
        "id": "station1",
        "kind": "live",
        "title": "Test station",
        "url": "https://media.example.org/radio",
        "approved": True,
        "rights_ref": "test_only"
    }
]


class RadioSQLiteTests(unittest.TestCase):

    def create_test_engine(self):
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)

        @event.listens_for(engine, "connect")
        def foreign_keys(connection, record):
            cursor = connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

        return engine

    def create_test_tables(self, tables):
        ledger = Base.metadata.tables[
            "system_lidya_ledger"
        ]

        ledger_id = ledger.c.id

        original_type = ledger_id.type

        print(
            "LEDGER ORIGINAL ID TYPE:",
            original_type
        )

        assert ledger_id.primary_key

        # SQLite requires INTEGER PRIMARY KEY
        # for automatic row ID generation.
        # Production metadata is restored after DDL.
        with patch.object(
            ledger_id,
            "type",
            original_type.with_variant(
                Integer(), "sqlite"
            ),
        ):
            Base.metadata.create_all(
                self.engine,
                tables=list(tables),
            )

        assert ledger_id.type is original_type

        with self.engine.connect() as conn:
            columns = conn.exec_driver_sql(
                "PRAGMA table_info(system_lidya_ledger)"
            ).mappings().all()

            id_column = next(
                c for c in columns
                if c["name"] == "id"
            )

            assert id_column["type"].upper() == "INTEGER"
            assert id_column["pk"] == 1

        print("PASS: SQLite ledger automatic ID")
        print("PASS: Original model type preserved")

    def setUp(self):
        env = patch.dict(os.environ, {
            "ROOM_RADIO_ENABLED": "true",
            "ROOM_RADIO_EPOCH": EPOCH,
            "ROOM_RADIO_MEDIA_HOSTS":
                "media.example.org",
            "ROOM_RADIO_CATALOG_JSON":
                json.dumps(CATALOG),
            "ROOM_STAGE_ENABLED": "false",
            "ROOM_CINEMA_ENABLED": "false",
            "ROOM_CINEMA_ROOM_MODE_ENABLED": "false",
        })

        env.start()
        self.addCleanup(env.stop)

        # Existing external authorization boundary.
        # Actual Radio membership and presence
        # checks remain active.
        for target, name in (
            (room_routes, "require_sfu_member"),
            (couple_gifts, "room_house"),
        ):
            guard = patch.object(
                target, name, return_value=None
            )

            guard.start()
            self.addCleanup(guard.stop)

        self.engine = self.create_test_engine()

        tables = {
            model.__table__
            for model in (
                User, Room,
                RoomMember, RoomLivePresence,
                RoomCameraSettings,
                RoomRadioMode, RoomRadioDJ,
                RoomRadioRequest,
                RoomRadioPlayback,
            )
        }

        # User creation also writes an initial
        # balance entry through existing ORM events.
        tables.add(
            Base.metadata.tables["system_lidya_ledger"]
        )

        # Existing staff identity events query
        # admin_roles when users are refreshed
        # after a transaction rollback.
        tables.add(
            Base.metadata.tables["admin_roles"]
        )

        # DJ authorization uses existing moderation
        # and durable revocation records.
        tables.update({
            model.__table__
            for model in (
                UserBan, RoomAdminBan,
                RoomUserBan, RoomBan,
                UserBrowserDevice,
                RoomCinemaRevocation,
                room_routes.UserBlock,
            )
        })

        tables.update({
            RoomStageMode.__table__,
            RoomCinemaMode.__table__,
        })

        # Include referenced tables automatically.
        while True:
            dependencies = {
                fk.column.table
                for table in tables
                for fk in table.foreign_keys
            }

            if dependencies <= tables:
                break

            tables.update(dependencies)

        self.create_test_tables(tables)

        Session = sessionmaker(
            bind=self.engine,
            autoflush=False,
            expire_on_commit=False,
        )

        self.db = Session()
        self.addCleanup(self.db.close)

        self.owner = User(
            id="owner1",
            public_id="10000001",
            _nickname="Owner",
        )

        self.listener = User(
            id="listener1",
            public_id="10000002",
            _nickname="Listener",
        )

        self.db.add_all([
            self.owner, self.listener
        ])

        self.db.flush()

        self.room = Room(
            id="room1",
            public_id="100001",
            owner_id=self.owner.id,
            name="Radio Test",
            is_active=True,
        )

        self.db.add(self.room)
        self.db.flush()

        for user in (
            self.owner, self.listener
        ):
            self.db.add(RoomMember(
                room_id=self.room.id,
                user_id=user.id,
                ghost=False,
            ))

            self.db.add(RoomLivePresence(
                room_id=self.room.id,
                user_id=user.id,
                last_seen_at=datetime.now(
                    timezone.utc
                ),
            ))

        self.db.commit()

    def transaction(self, action):
        return api.execute(
            self.db, action
        )

    def mode(self):
        return self.db.get(
            RoomRadioMode,
            self.room.id,
            populate_existing=True,
        )

    def activate(self):
        return self.transaction(
            lambda: modes.set_mode(
                self.db,
                require_room(
                    self.db, self.room.id,
                    self.owner, lock=True
                ),
                self.owner,
                True,
                EPOCH,
                0,
            )
        )

    def submit(self, title="Requested song"):
        m = self.mode()

        self.transaction(
            lambda: queue.request_song(
                self.db,
                self.room.id,
                self.listener,
                m.session_id,
                m.revision,
                title,
                "Artist",
            )
        )

        return self.db.scalar(
            select(RoomRadioRequest)
            .where(
                RoomRadioRequest.title == title
            )
        )

    def approve(self, row):
        m = self.mode()

        return self.transaction(
            lambda: queue.change_request(
                self.db,
                self.room.id,
                self.owner,
                m.session_id,
                m.revision,
                row.id,
                "approve",
            )
        )

    def play(
        self, source="track1",
        request_id=None,
        user=None,
        revision=None,
    ):
        m = self.mode()

        return self.transaction(
            lambda: player.change_playback(
                self.db,
                self.room.id,
                user or self.owner,
                m.session_id,
                m.revision
                    if revision is None
                    else revision,
                "start",
                source_id=source,
                request_id=request_id,
            )
        )

    def playback(self):
        return self.db.get(
            RoomRadioPlayback,
            self.room.id,
            populate_existing=True,
        )

    def request(self, request_id):
        return self.db.get(
            RoomRadioRequest,
            request_id,
            populate_existing=True,
        )

    def denied(self, action, expected=None):
        with self.assertRaises(
            HTTPException
        ) as ctx:
            action()

        self.assertIn(
            ctx.exception.status_code,
            (403, 404, 409, 422),
        )

        if expected is not None:
            self.assertEqual(
                ctx.exception.status_code,
                expected,
            )

    def test_mode_activation_persisted(self):
        self.activate()

        row = self.mode()

        self.assertTrue(row.active)
        self.assertEqual(
            row.activation_epoch, EPOCH
        )
        self.assertEqual(
            len(row.session_id), 32
        )

    def test_listener_cannot_activate(self):
        self.denied(
            lambda: self.transaction(
                lambda: modes.set_mode(
                    self.db,
                    self.room,
                    self.listener,
                    True,
                    EPOCH,
                    0,
                )
            ),
            403,
        )

        self.assertIsNone(self.mode())

    def test_real_presence_required(self):
        presence = self.db.get(
            RoomLivePresence,
            (
                self.room.id,
                self.listener.id,
            )
        )

        self.db.delete(presence)
        self.db.commit()

        self.denied(
            lambda: require_room(
                self.db,
                self.room.id,
                self.listener,
            ),
            403,
        )

    def test_request_and_approval_persisted(self):
        self.activate()

        row = self.submit()

        self.assertEqual(
            row.status, "pending"
        )

        self.approve(row)

        self.assertEqual(
            self.request(row.id).status,
            "queued",
        )

        self.assertIsNotNone(
            self.request(row.id).queue_order
        )

    def test_dispatch_updates_both_records(self):
        self.activate()

        row = self.submit()
        self.approve(row)

        revision = self.mode().revision

        self.play(request_id=row.id)

        self.assertEqual(
            self.request(row.id).status,
            "played"
        )

        self.assertEqual(
            self.playback().source_id,
            "track1"
        )

        self.assertEqual(
            self.playback().state,
            "playing"
        )

        self.assertEqual(
            self.mode().revision,
            revision + 1,
        )

    def test_invalid_source_keeps_queue(self):
        self.activate()

        row = self.submit()
        self.approve(row)

        revision = self.mode().revision

        self.denied(
            lambda: self.play(
                source="missing_track",
                request_id=row.id,
            )
        )

        self.assertEqual(
            self.request(row.id).status,
            "queued"
        )

        self.assertIsNone(
            self.playback()
        )

        self.assertEqual(
            self.mode().revision,
            revision,
        )

    def test_duplicate_dispatch_denied(self):
        self.activate()

        row = self.submit()
        self.approve(row)
        self.play(request_id=row.id)

        revision = self.mode().revision

        self.denied(
            lambda: self.play(
                request_id=row.id
            ),
            409,
        )

        self.assertEqual(
            self.mode().revision,
            revision
        )

    def test_fifo_order_enforced(self):
        self.activate()

        first = self.submit("First")
        self.approve(first)

        second = self.submit("Second")
        self.approve(second)

        self.denied(
            lambda: self.play(
                request_id=second.id
            ),
            409,
        )

        self.play(request_id=first.id)

        self.assertEqual(
            self.request(second.id).status,
            "queued"
        )

    def test_stale_revision_denied(self):
        self.activate()

        old = self.mode().revision

        self.submit()

        self.denied(
            lambda: self.play(revision=old),
            409,
        )

        self.assertIsNone(
            self.playback()
        )

    def test_live_replaces_finite(self):
        self.activate()

        self.play()
        self.play(source="station1")

        row = self.playback()

        self.assertEqual(
            row.kind, "live"
        )

        self.assertIsNone(
            row.duration_ms
        )

        self.assertEqual(
            row.position_ms, 0
        )

    def test_listener_cannot_control_playback(self):
        self.activate()

        self.denied(
            lambda: self.play(
                user=self.listener
            ),
            403,
        )

        self.assertIsNone(
            self.playback()
        )

    def test_mode_close_clears_session(self):
        self.activate()

        self.submit()
        self.play()

        revision = self.mode().revision

        self.transaction(
            lambda: modes.set_mode(
                self.db,
                self.room,
                self.owner,
                False,
                EPOCH,
                revision,
            )
        )

        self.assertFalse(
            self.mode().active
        )

        self.assertIsNone(
            self.mode().session_id
        )

        self.assertIsNone(
            self.playback()
        )

        self.assertEqual(
            len(list(self.db.scalars(
                select(RoomRadioRequest)
            ))),
            0,
        )

    def test_state_contains_approved_media(self):
        self.activate()
        self.play()

        result = self.transaction(
            lambda: api.build_state(
                self.db,
                self.room,
                self.listener,
            )
        )

        self.assertTrue(
            result["active"]
        )

        self.assertFalse(
            result["can_control"]
        )

        self.assertEqual(
            result["media"]["id"],
            "track1"
        )

        self.assertNotIn(
            "rights_ref",
            result["media"]
        )

        for source in result["sources"]:
            self.assertNotIn("url", source)
            self.assertNotIn(
                "rights_ref", source
            )


    def assign_dj(self, target="listener1",
                  actor=None):
        m = self.mode()

        return self.transaction(
            lambda: dj.set_dj(
                self.db,
                self.room.id,
                actor or self.owner,
                m.session_id,
                m.revision,
                target,
            )
        )

    def member(self):
        return self.db.scalar(
            select(RoomMember).where(
                RoomMember.room_id == self.room.id,
                RoomMember.user_id == self.listener.id,
            )
        )

    def presence(self):
        return self.db.get(
            RoomLivePresence,
            (
                self.room.id,
                self.listener.id,
            ),
        )

    def test_owner_can_assign_dj(self):
        self.activate()
        self.assign_dj()

        grant = self.db.get(
            RoomRadioDJ, self.room.id
        )

        self.assertEqual(
            grant.user_id,
            self.listener.id,
        )

        self.play(user=self.listener)

        self.assertEqual(
            self.playback().state,
            "playing",
        )

    def test_listener_cannot_assign_dj(self):
        self.activate()

        self.denied(
            lambda: self.assign_dj(
                actor=self.listener,
            ),
            403,
        )

        self.assertIsNone(
            self.db.get(
                RoomRadioDJ,
                self.room.id,
            )
        )

    def test_removed_dj_cannot_control(self):
        self.activate()
        self.assign_dj()
        self.assign_dj(target=None)

        self.denied(
            lambda: self.play(
                user=self.listener,
            ),
            403,
        )

        self.assertIsNone(
            self.playback()
        )

    def test_dj_expired_presence_denied(self):
        self.activate()
        self.assign_dj()

        self.presence().last_seen_at = (
            datetime.now(timezone.utc)
            - timedelta(seconds=120)
        )

        self.db.commit()

        self.denied(
            lambda: self.play(
                user=self.listener,
            ),
            403,
        )

    def test_dj_ghost_membership_denied(self):
        self.activate()
        self.assign_dj()

        self.member().ghost = True
        self.db.commit()

        self.denied(
            lambda: self.play(
                user=self.listener,
            ),
            403,
        )

    def test_dj_rejoin_does_not_restore_grant(self):
        self.activate()
        self.assign_dj()

        old = self.member()

        self.db.delete(old)
        self.db.flush()

        self.db.add(RoomMember(
            room_id=self.room.id,
            user_id=self.listener.id,
            ghost=False,
            joined_at=(
                datetime.now(timezone.utc)
                + timedelta(seconds=1)
            ),
        ))

        self.db.commit()

        self.denied(
            lambda: self.play(
                user=self.listener,
            ),
            403,
        )

    def test_durable_revision_invalidates_dj(self):
        self.activate()
        self.assign_dj()

        self.db.add(RoomCinemaRevocation(
            key="u:"+self.listener.id,
            user_id=self.listener.id,
            room_id=None,
            revision=1,
        ))

        self.db.commit()

        self.denied(
            lambda: self.play(
                user=self.listener,
            ),
            403,
        )

        self.assertIsNone(
            self.playback()
        )

    def test_blocked_dj_cannot_control(self):
        self.activate()
        self.assign_dj()

        self.db.add(room_routes.UserBlock(
            blocker_id=self.owner.id,
            blocked_id=self.listener.id,
        ))

        self.db.commit()

        self.denied(
            lambda: self.play(
                user=self.listener,
            ),
            403,
        )

    def test_previous_session_command_denied(self):
        self.activate()

        old = self.mode().session_id
        revision = self.mode().revision

        self.transaction(
            lambda: modes.set_mode(
                self.db,
                self.room,
                self.owner,
                False,
                EPOCH,
                revision,
            )
        )

        revision = self.mode().revision

        self.transaction(
            lambda: modes.set_mode(
                self.db,
                self.room,
                self.owner,
                True,
                EPOCH,
                revision,
            )
        )

        m = self.mode()

        self.assertNotEqual(
            old, m.session_id
        )

        current_revision = m.revision

        self.denied(
            lambda: self.transaction(
                lambda: player.change_playback(
                    self.db,
                    self.room.id,
                    self.owner,
                    old,
                    current_revision,
                    "start",
                    source_id="track1",
                )
            ),
            409,
        )

        self.assertIsNone(
            self.playback()
        )


    def test_camera_blocks_radio_activation(self):
        self.db.add(RoomCameraSettings(
            room_id=self.room.id,
            enabled=True,
        ))

        self.db.commit()

        self.denied(self.activate, 409)
        self.assertIsNone(self.mode())

    def test_stage_blocks_radio_activation(self):
        with patch.dict(os.environ, {
            "ROOM_STAGE_ENABLED": "true",
            "ROOM_STAGE_EPOCH": EPOCH,
        }):
            self.db.add(RoomStageMode(
                room_id=self.room.id,
                active=True,
                activation_epoch=EPOCH,
                session_id="stage-session",
                revision=1,
                duration_seconds=180,
            ))

            self.db.commit()

            self.denied(self.activate, 409)
            self.assertIsNone(self.mode())

    def test_cinema_blocks_radio_activation(self):
        with patch.dict(os.environ, {
            "ROOM_CINEMA_ENABLED": "true",
            "ROOM_CINEMA_ROOM_MODE_ENABLED": "true",
            "ROOM_CINEMA_ACTIVATION_EPOCH": EPOCH,
        }):
            self.db.add(RoomCinemaMode(
                room_id=self.room.id,
                active=True,
                activation_epoch=EPOCH,
                revision=1,
            ))

            self.db.commit()

            self.denied(self.activate, 409)
            self.assertIsNone(self.mode())

    def test_radio_blocks_camera_activation(self):
        self.activate()

        with self.assertRaises(
            camera.CameraSettingsError
        ) as ctx:
            self.transaction(
                lambda: camera.set_mode(
                    self.db,
                    self.room,
                    self.owner.id,
                    "camera",
                )
            )

        self.assertIn(
            "radio",
            str(ctx.exception),
        )

        self.assertTrue(self.mode().active)

    def test_radio_blocks_stage_activation(self):
        self.activate()

        with patch.dict(os.environ, {
            "ROOM_STAGE_ENABLED": "true",
            "ROOM_STAGE_EPOCH": EPOCH,
        }):
            self.denied(
                lambda: self.transaction(
                    lambda: stage.set_mode(
                        self.db,
                        self.room,
                        self.owner,
                        True,
                        EPOCH,
                        0,
                    )
                ),
                409,
            )

        self.assertTrue(self.mode().active)

    def test_radio_blocks_cinema_activation(self):
        self.activate()

        with patch.dict(os.environ, {
            "ROOM_CINEMA_ENABLED": "true",
            "ROOM_CINEMA_ROOM_MODE_ENABLED": "true",
            "ROOM_CINEMA_ACTIVATION_EPOCH": EPOCH,
        }):
            self.denied(
                lambda: self.transaction(
                    lambda: cinema.set_mode(
                        self.db,
                        self.room,
                        self.owner,
                        True,
                        EPOCH,
                        0,
                    )
                ),
                409,
            )

        self.assertTrue(self.mode().active)

    def test_nonempty_room_preserves_radio(self):
        self.activate()
        self.play()

        sid = self.mode().session_id
        revision = self.mode().revision

        result = self.transaction(
            lambda: modes.close_empty_room_mode(
                self.db,
                self.room.id,
                1,
            )
        )

        self.assertFalse(result)
        self.assertTrue(self.mode().active)
        self.assertEqual(
            self.mode().session_id, sid
        )
        self.assertEqual(
            self.mode().revision, revision
        )

        self.assertIsNotNone(
            self.playback()
        )

    def test_empty_room_cleans_radio_session(self):
        self.activate()
        self.assign_dj()
        self.submit()
        self.play()

        revision = self.mode().revision

        result = self.transaction(
            lambda: modes.close_empty_room_mode(
                self.db,
                self.room.id,
                0,
            )
        )

        self.assertTrue(result)
        self.assertFalse(self.mode().active)
        self.assertIsNone(self.mode().session_id)
        self.assertIsNone(self.playback())

        self.assertEqual(
            self.mode().revision,
            revision + 1,
        )

        self.assertIsNone(
            self.db.get(
                RoomRadioDJ,
                self.room.id,
            )
        )

        self.assertEqual(
            len(list(self.db.scalars(
                select(RoomRadioRequest)
            ))),
            0,
        )

    def test_old_activation_epoch_invalidated(self):
        self.activate()
        self.assign_dj()
        self.submit()
        self.play()

        old_session = self.mode().session_id

        new_epoch = "radio_test_epoch_456"

        with patch.dict(os.environ, {
            "ROOM_RADIO_EPOCH": new_epoch,
        }):
            self.assertFalse(
                modes.radio_mode_requested(
                    self.db, self.room.id
                )
            )

            state = modes.mode_view(
                self.db,
                self.room,
                self.owner,
            )

            self.assertFalse(state["active"])
            self.assertEqual(state["revision"], 0)
            self.assertIsNone(state["session_id"])

            self.transaction(
                lambda: modes.set_mode(
                    self.db,
                    self.room,
                    self.owner,
                    True,
                    new_epoch,
                    0,
                )
            )

            self.assertNotEqual(
                self.mode().session_id,
                old_session,
            )

            self.assertIsNone(self.playback())

            self.assertIsNone(
                self.db.get(
                    RoomRadioDJ,
                    self.room.id,
                )
            )

            self.assertEqual(
                len(list(self.db.scalars(
                    select(RoomRadioRequest)
                ))),
                0,
            )

    def test_disabled_radio_rejects_access(self):
        self.activate()
        self.play()

        with patch.dict(os.environ, {
            "ROOM_RADIO_ENABLED": "false",
        }):
            self.assertFalse(
                modes.radio_mode_requested(
                    self.db, self.room.id
                )
            )

            self.denied(
                lambda: require_room(
                    self.db,
                    self.room.id,
                    self.owner,
                ),
                404,
            )


    def test_expired_dj_heartbeat_revokes_grant(self):
        self.activate()
        self.assign_dj()

        now = datetime.now(timezone.utc)

        row = self.presence()

        row.last_seen_at = (
            now - timedelta(seconds=120)
        )

        self.db.commit()

        row = lifecycle.prepare_presence_touch(
            self.db,
            self.room.id,
            self.listener.id,
            now,
            row,
        )

        row.last_seen_at = now
        self.db.commit()

        self.assertTrue(self.mode().active)

        self.assertIsNone(
            self.db.get(
                RoomRadioDJ,
                self.room.id,
            )
        )

        self.denied(
            lambda: self.play(
                user=self.listener,
            ),
            403,
        )

    def test_fresh_dj_heartbeat_preserves_grant(self):
        self.activate()
        self.assign_dj()

        now = datetime.now(timezone.utc)

        row = lifecycle.prepare_presence_touch(
            self.db,
            self.room.id,
            self.listener.id,
            now,
            self.presence(),
        )

        row.last_seen_at = now
        self.db.commit()

        self.assertIsNotNone(
            self.db.get(
                RoomRadioDJ,
                self.room.id,
            )
        )

        self.play(user=self.listener)

    def test_all_expired_presence_closes_radio(self):
        self.activate()
        self.assign_dj()
        self.submit()
        self.play()

        now = datetime.now(timezone.utc)

        rows = list(self.db.scalars(
            select(RoomLivePresence)
        ))

        for row in rows:
            row.last_seen_at = (
                now - timedelta(seconds=120)
            )

        self.db.commit()

        row = lifecycle.prepare_presence_touch(
            self.db,
            self.room.id,
            self.listener.id,
            now,
            self.presence(),
        )

        row.last_seen_at = now
        self.db.commit()

        self.assertFalse(self.mode().active)
        self.assertIsNone(self.playback())
        self.assertIsNone(self.mode().session_id)

        self.assertIsNone(
            self.db.get(
                RoomRadioDJ,
                self.room.id,
            )
        )

        self.assertEqual(
            len(list(self.db.scalars(
                select(RoomRadioRequest)
            ))),
            0,
        )

    def test_departing_dj_revoked_room_stays_active(self):
        self.activate()
        self.assign_dj()
        self.play()

        self.transaction(
            lambda: lifecycle.on_departure(
                self.db,
                self.room.id,
                self.listener.id,
                1,
            )
        )

        self.assertTrue(self.mode().active)
        self.assertIsNotNone(self.playback())

        self.assertIsNone(
            self.db.get(
                RoomRadioDJ,
                self.room.id,
            )
        )

    def test_final_departure_closes_radio(self):
        self.activate()
        self.play()

        self.transaction(
            lambda: lifecycle.on_departure(
                self.db,
                self.room.id,
                self.owner.id,
                0,
            )
        )

        self.assertFalse(self.mode().active)
        self.assertIsNone(self.playback())


    def test_forced_dj_removal_revokes_grant(self):
        self.activate()
        self.assign_dj()
        self.play()

        self.db.delete(self.member())

        self.transaction(
            lambda: lifecycle.after_member_removal(
                self.db,
                self.room.id,
                self.listener.id,
            )
        )

        self.assertTrue(self.mode().active)
        self.assertIsNotNone(self.playback())

        self.assertIsNone(
            self.db.get(
                RoomRadioDJ,
                self.room.id,
            )
        )

        self.denied(
            lambda: self.play(
                user=self.listener,
            ),
            403,
        )

    def test_forced_last_member_closes_session(self):
        self.activate()
        self.assign_dj()
        self.submit()
        self.play()

        for member in self.db.scalars(
            select(RoomMember)
        ):
            self.db.delete(member)

        self.transaction(
            lambda: lifecycle.after_member_removal(
                self.db,
                self.room.id,
                self.listener.id,
            )
        )

        self.assertFalse(self.mode().active)
        self.assertIsNone(self.playback())

        self.assertIsNone(
            self.db.get(
                RoomRadioDJ,
                self.room.id,
            )
        )

        self.assertEqual(
            len(list(self.db.scalars(
                select(RoomRadioRequest)
            ))),
            0,
        )

    def test_ghost_only_room_closes_radio(self):
        self.activate()
        self.play()

        self.member().ghost = True

        owner_member = self.db.scalar(
            select(RoomMember).where(
                RoomMember.user_id == self.owner.id,
                RoomMember.room_id == self.room.id,
            )
        )

        self.db.delete(owner_member)

        self.transaction(
            lambda: lifecycle.after_member_removal(
                self.db,
                self.room.id,
                self.owner.id,
            )
        )

        self.assertFalse(self.mode().active)
        self.assertIsNone(self.playback())


    def test_rejoin_after_admin_removal_closes_radio(self):
        self.activate()
        self.assign_dj()
        self.submit()
        self.play()

        for member in self.db.scalars(
            select(RoomMember)
        ):
            self.db.delete(member)

        self.db.commit()

        # Presence may still exist after
        # administrative membership removal.
        result = self.transaction(
            lambda: lifecycle.before_member_join(
                self.db,
                self.room.id,
                self.owner.id,
                datetime.now(timezone.utc),
            )
        )

        self.assertTrue(result)
        self.assertFalse(self.mode().active)
        self.assertIsNone(self.playback())
        self.assertIsNone(self.mode().session_id)

        self.assertIsNone(
            self.db.get(
                RoomRadioDJ,
                self.room.id,
            )
        )

        self.assertEqual(
            len(list(self.db.scalars(
                select(RoomRadioRequest)
            ))),
            0,
        )

    def test_rejoin_preserves_active_room(self):
        self.activate()
        self.assign_dj()
        self.play()

        sid = self.mode().session_id

        self.db.delete(self.member())
        self.db.commit()

        result = self.transaction(
            lambda: lifecycle.before_member_join(
                self.db,
                self.room.id,
                self.listener.id,
                datetime.now(timezone.utc),
            )
        )

        self.assertFalse(result)
        self.assertTrue(self.mode().active)

        self.assertEqual(
            self.mode().session_id, sid
        )

        self.assertIsNotNone(self.playback())

        self.assertIsNone(
            self.db.get(
                RoomRadioDJ,
                self.room.id,
            )
        )

    def test_rejoin_after_all_presence_expired(self):
        self.activate()
        self.play()

        now = datetime.now(timezone.utc)

        for row in self.db.scalars(
            select(RoomLivePresence)
        ):
            row.last_seen_at = (
                now - timedelta(seconds=120)
            )

        self.db.commit()

        result = self.transaction(
            lambda: lifecycle.before_member_join(
                self.db,
                self.room.id,
                self.owner.id,
                now,
            )
        )

        self.assertTrue(result)
        self.assertFalse(self.mode().active)
        self.assertIsNone(self.playback())

    def test_disabled_radio_rejoin_unchanged(self):
        self.activate()
        self.play()

        sid = self.mode().session_id

        with patch.dict(os.environ, {
            "ROOM_RADIO_ENABLED": "false",
        }):
            result = self.transaction(
                lambda: lifecycle.before_member_join(
                    self.db,
                    self.room.id,
                    self.owner.id,
                    datetime.now(timezone.utc),
                )
            )

        self.assertFalse(result)

        self.assertEqual(
            self.mode().session_id, sid
        )

        self.assertIsNotNone(self.playback())


if __name__ == "__main__":
    unittest.main(verbosity=2)
