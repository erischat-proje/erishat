import unittest

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    BigInteger,
    Integer,
    MetaData,
    String,
    Table,
    create_engine,
    delete,
    event,
    func,
    insert,
    select,
    update,
)

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import room_charisma_service as ch

from app.room_charisma_models import (
    RoomCharismaState,
    RoomCharismaScore,
    RoomCharismaModeratorPermission,
    RoomCharismaGiftCredit,
)

from app.room_charisma_policy import CharismaError


class RoomCharismaServiceTests(unittest.TestCase):

    def setUp(self):
        m = MetaData()

        self.rooms = Table(
            "rooms", m,
            Column("id", String, primary_key=True),
            Column("owner_id", String, nullable=False),
            Column("is_active", Boolean, nullable=False),
        )

        self.users = Table(
            "users", m,
            Column("id", String, primary_key=True),
        )

        self.moderators = Table(
            "room_moderators", m,
            Column("id", Integer, primary_key=True),
            Column("room_id", String),
            Column("user_id", String),
        )

        self.members = Table(
            "room_members", m,
            Column("room_id", String),
            Column("user_id", String),
            Column("ghost", Boolean),
        )


        self.gifts = Table(
            "room_gift_events", m,
            Column("id", Integer, primary_key=True),
            Column("room_id", String),
            Column("sender_id", String),
            Column("recipient_id", String),
            Column("total_price", BigInteger),
            Column("created_at", DateTime(timezone=True)),
        )

        for model in (
            RoomCharismaState,
            RoomCharismaScore,
            RoomCharismaModeratorPermission,
            RoomCharismaGiftCredit,
        ):
            model.__table__.to_metadata(m)

        self.engine = create_engine("sqlite://")

        if self.engine.dialect.name == "sqlite":
            @event.listens_for(self.engine, "connect")
            def enable_foreign_keys(conn, record):
                conn.execute("PRAGMA foreign_keys=ON")

        m.create_all(self.engine)
        self.db = Session(self.engine)

        self.db.execute(
            insert(self.users),
            [{"id": u} for u in (
                "owner", "mod", "normal",
                "ghost", "other"
            )]
        )

        self.db.execute(
            insert(self.rooms),
            [
                {
                    "id": "r",
                    "owner_id": "owner",
                    "is_active": True,
                },
                {
                    "id": "r2",
                    "owner_id": "other",
                    "is_active": True,
                },
            ],
        )

        self.db.execute(
            insert(self.moderators),
            [
                {
                    "id": 1,
                    "room_id": "r",
                    "user_id": "mod",
                },
                {
                    "id": 2,
                    "room_id": "r",
                    "user_id": "ghost",
                },
            ],
        )

        self.db.execute(
            insert(self.members),
            [
                {
                    "room_id": "r",
                    "user_id": u,
                    "ghost": u == "ghost",
                }
                for u in (
                    "owner", "mod",
                    "normal", "ghost"
                )
            ],
        )

        self.db.commit()

        self.now = datetime(
            2026, 12, 8,
            tzinfo=timezone.utc
        )

        self.clock = patch.object(
            ch, "_now", return_value=self.now
        )

        self.mock_now = self.clock.start()
        self.addCleanup(self.clock.stop)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def start(self, minutes=15, actor="owner"):
        row = ch.start(
            self.db, "r", actor, minutes
        )
        rid = row.round_id
        self.db.commit()
        return rid

    def score(self, points=100, uid="normal",
              room="r"):
        self.db.add(
            RoomCharismaScore(
                room_id=room,
                user_id=uid,
                points=points,
            )
        )
        self.db.commit()

    def count(self, model):
        return self.db.scalar(
            select(func.count()).select_from(model)
        )

    def grant(self, uid="mod", enabled=True):
        ch.set_moderator_permission(
            self.db, "r", "owner", uid, enabled
        )
        self.db.commit()

    def test_default_closed(self):
        state = ch.snapshot(self.db, "r")
        self.assertFalse(state["active"])
        self.assertEqual(state["scores"], {})
        self.assertEqual(
            state["remaining_seconds"], 0
        )

    def test_owner_start(self):
        rid = self.start()
        state = ch.snapshot(self.db, "r")
        self.assertTrue(state["active"])
        self.assertEqual(state["round_id"], rid)
        self.assertEqual(state["scores"], {})
        self.assertEqual(
            state["remaining_seconds"], 900
        )
        self.assertTrue(
            state["ends_at"].endswith("+00:00")
        )

    def test_normal_user_forbidden(self):
        with self.assertRaisesRegex(
            CharismaError, "charisma_forbidden"
        ):
            ch.start(
                self.db, "r", "normal", 15
            )

    def test_moderator_default_denied(self):
        self.assertFalse(
            ch.can_manage(self.db, "r", "mod")
        )

        with self.assertRaises(CharismaError):
            ch.start(self.db, "r", "mod", 15)

    def test_granted_moderator(self):
        self.grant()

        self.assertTrue(
            ch.can_manage(self.db, "r", "mod")
        )

        rid = self.start(actor="mod")

        self.assertTrue(
            ch.stop(self.db, "r", "mod", rid)
        )

    def test_only_owner_grants(self):
        self.grant()

        for actor in ("mod", "normal", "other"):
            with self.subTest(actor=actor):
                with self.assertRaisesRegex(
                    CharismaError, "owner_required"
                ):
                    ch.set_moderator_permission(
                        self.db, "r",
                        actor, "mod", True
                    )

    def test_non_moderator_cannot_receive_permission(self):
        with self.assertRaisesRegex(
            CharismaError, "moderator_required"
        ):
            self.grant(uid="normal")

    def test_permission_revoked_immediately(self):
        self.grant()
        rid = self.start(actor="mod")
        self.grant(enabled=False)

        self.assertFalse(
            ch.can_manage(self.db, "r", "mod")
        )

        with self.assertRaises(CharismaError):
            ch.stop(self.db, "r", "mod", rid)

        self.assertTrue(
            ch.snapshot(self.db, "r")["active"]
        )

    def test_removed_moderator_loses_permission(self):
        self.grant()

        self.db.execute(
            delete(self.moderators).where(
                self.moderators.c.id == 1
            )
        )
        self.db.commit()

        self.assertEqual(
            self.count(
                RoomCharismaModeratorPermission
            ), 0
        )

        self.db.execute(
            insert(self.moderators),
            [{
                "id": 3,
                "room_id": "r",
                "user_id": "mod",
            }]
        )
        self.db.commit()

        self.assertFalse(
            ch.can_manage(self.db, "r", "mod")
        )

    def test_ghost_moderator_denied(self):
        self.grant(uid="ghost")

        self.assertFalse(
            ch.can_manage(
                self.db, "r", "ghost"
            )
        )

    def test_moderator_outside_room_denied(self):
        self.grant()

        self.db.execute(
            delete(self.members).where(
                self.members.c.user_id == "mod"
            )
        )
        self.db.commit()

        self.assertFalse(
            ch.can_manage(self.db, "r", "mod")
        )

    def test_one_active_round(self):
        self.start()

        with self.assertRaisesRegex(
            CharismaError,
            "charisma_already_active"
        ):
            self.start(30)

        self.assertEqual(
            self.count(RoomCharismaState), 1
        )

    def test_exact_deadline_resets_every_score(self):
        self.start()
        self.score(100)
        self.score(500, uid="mod")

        self.mock_now.return_value = (
            self.now + timedelta(minutes=15)
        )

        state = ch.snapshot(self.db, "r")
        self.db.commit()

        self.assertFalse(state["active"])
        self.assertEqual(state["scores"], {})
        self.assertEqual(
            self.count(RoomCharismaScore), 0
        )
        self.assertEqual(
            self.count(RoomCharismaState), 0
        )

    def test_manual_stop_clears_scores(self):
        rid = self.start()
        self.score(1000)

        self.assertTrue(
            ch.stop(
                self.db, "r", "owner", rid
            )
        )
        self.db.commit()

        self.assertEqual(
            self.count(RoomCharismaScore), 0
        )
        self.assertEqual(
            self.count(RoomCharismaState), 0
        )

    def test_new_round_starts_from_zero(self):
        first = self.start()
        self.score(100000)

        ch.stop(self.db, "r", "owner", first)
        self.db.commit()

        second = self.start(30)

        self.assertNotEqual(first, second)
        self.assertEqual(
            ch.snapshot(
                self.db, "r"
            )["scores"], {}
        )

    def test_expired_round_replaced_from_zero(self):
        first = self.start()
        self.score(100000)

        self.mock_now.return_value = (
            self.now + timedelta(minutes=15)
        )

        second = self.start(30)

        self.assertNotEqual(first, second)
        self.assertEqual(
            ch.snapshot(
                self.db, "r"
            )["scores"], {}
        )

    def test_stale_stop_cannot_end_new_round(self):
        old = self.start()

        ch.stop(self.db, "r", "owner", old)
        self.db.commit()

        new = self.start()

        with self.assertRaisesRegex(
            CharismaError,
            "charisma_round_conflict"
        ):
            ch.stop(self.db, "r", "owner", old)

        self.assertEqual(
            ch.snapshot(
                self.db, "r"
            )["round_id"], new
        )

    def test_unlimited_round(self):
        self.start(0)
        self.score(100)

        self.mock_now.return_value = (
            self.now + timedelta(days=365)
        )

        state = ch.snapshot(self.db, "r")

        self.assertTrue(state["active"])
        self.assertIsNone(
            state["remaining_seconds"]
        )
        self.assertEqual(
            state["scores"]["normal"], "100"
        )

    def test_room_isolation(self):
        self.start()
        self.score(500)

        ch.start(self.db, "r2", "other", 60)
        self.db.commit()

        self.score(
            900, uid="other", room="r2"
        )

        self.assertEqual(
            ch.snapshot(
                self.db, "r"
            )["scores"], {"normal": "500"}
        )

        self.assertEqual(
            ch.snapshot(
                self.db, "r2"
            )["scores"], {"other": "900"}
        )

    def test_final_departure_clears_only_user(self):
        self.start()
        self.score(100)
        self.score(500, uid="mod")

        ch.clear_user(
            self.db, "r", "normal"
        )
        self.db.commit()

        self.assertEqual(
            ch.snapshot(
                self.db, "r"
            )["scores"], {"mod": "500"}
        )

    def test_big_integer_serialization(self):
        self.start()
        self.score(9007199254740993)

        self.assertEqual(
            ch.snapshot(
                self.db, "r"
            )["scores"]["normal"],
            "9007199254740993"
        )

    def test_inactive_room_clears_round(self):
        self.start()
        self.score(100)

        self.db.execute(
            update(self.rooms).where(
                self.rooms.c.id == "r"
            ).values(is_active=False)
        )
        self.db.commit()

        self.assertFalse(
            ch.snapshot(self.db, "r")["active"]
        )

        self.assertEqual(
            self.count(RoomCharismaScore), 0
        )

        with self.assertRaises(CharismaError):
            self.start()

    def test_rollback_does_not_start_round(self):
        ch.start(
            self.db, "r", "owner", 15
        )

        self.db.rollback()

        self.assertEqual(
            self.count(RoomCharismaState), 0
        )

    def test_rollback_stop_preserves_scores(self):
        rid = self.start()
        self.score(500)

        ch.stop(
            self.db, "r", "owner", rid
        )

        self.db.rollback()

        state = ch.snapshot(self.db, "r")

        self.assertTrue(state["active"])
        self.assertEqual(
            state["scores"]["normal"], "500"
        )

    def test_schema_rejects_missing_deadline(self):
        self.db.add(
            RoomCharismaState(
                room_id="r",
                round_id="invalid",
                duration_minutes=15,
                starts_at=self.now,
                ends_at=None,
            )
        )

        with self.assertRaises(IntegrityError):
            self.db.flush()

        self.db.rollback()

    def test_schema_rejects_negative_points(self):
        self.start()

        self.db.add(
            RoomCharismaScore(
                room_id="r",
                user_id="normal",
                points=-1,
            )
        )

        with self.assertRaises(IntegrityError):
            self.db.flush()

        self.db.rollback()


    def gift(
        self, eid=1, points=100,
        sender="owner", recipient="normal",
        room="r", at=None
    ):
        self.db.execute(
            insert(self.gifts),
            [{
                "id": eid,
                "room_id": room,
                "sender_id": sender,
                "recipient_id": recipient,
                "total_price": points,
                "created_at": (
                    self.now if at is None else at
                ),
            }]
        )
        self.db.flush()

    def credit(self, eid=1, room="r"):
        return ch.credit_room_gift(
            self.db, room, eid
        )

    def test_gift_without_active_round(self):
        self.gift()

        self.assertIsNone(self.credit())
        self.assertEqual(
            self.count(RoomCharismaScore), 0
        )

    def test_gift_increments_recipient(self):
        self.start()

        self.gift(points=100)
        result = self.credit()

        self.assertEqual(result["points"], "100")
        self.assertEqual(
            result["user_id"], "normal"
        )

        self.gift(eid=2, points=900)
        result = self.credit(2)

        self.assertEqual(result["points"], "1000")
        self.assertEqual(
            ch.snapshot(self.db, "r")["scores"],
            {"normal": "1000"},
        )

    def test_same_gift_cannot_credit_twice(self):
        self.start()
        self.gift(points=1000)

        self.credit()
        self.db.commit()

        self.assertIsNone(self.credit())

        self.assertEqual(
            ch.snapshot(
                self.db, "r"
            )["scores"]["normal"],
            "1000",
        )

    def test_multiple_recipients_are_independent(self):
        self.start()

        self.gift(
            eid=1, points=100, recipient="normal"
        )

        self.gift(
            eid=2, points=100, recipient="mod"
        )

        self.credit(1)
        self.credit(2)

        self.assertEqual(
            ch.snapshot(self.db, "r")["scores"],
            {"normal": "100", "mod": "100"},
        )

    def test_self_gift_does_not_increase_charisma(self):
        self.start()

        self.gift(
            sender="normal", recipient="normal"
        )

        self.assertIsNone(self.credit())

        self.assertEqual(
            self.count(RoomCharismaScore), 0
        )

    def test_ghost_recipient_excluded(self):
        self.start()
        self.gift(recipient="ghost")

        self.assertIsNone(self.credit())

    def test_absent_recipient_excluded(self):
        self.start()
        self.gift(recipient="other")

        self.assertIsNone(self.credit())

    def test_other_room_gift_excluded(self):
        self.start()

        self.gift(room="r2")

        self.assertIsNone(self.credit())

    def test_missing_gift_excluded(self):
        self.start()

        self.assertIsNone(
            self.credit(eid=99999)
        )

    def test_gift_before_round_excluded(self):
        self.start()

        self.gift(
            at=self.now - timedelta(seconds=1)
        )

        self.assertIsNone(self.credit())

    def test_future_gift_excluded(self):
        self.start()

        self.gift(
            at=self.now + timedelta(seconds=1)
        )

        self.assertIsNone(self.credit())

    def test_deadline_gift_excluded_and_scores_reset(self):
        self.start()
        self.gift()
        self.credit()

        self.mock_now.return_value = (
            self.now + timedelta(minutes=15)
        )

        self.gift(
            eid=2,
            at=self.mock_now.return_value,
        )

        self.assertIsNone(self.credit(2))

        self.assertEqual(
            self.count(RoomCharismaScore), 0
        )

        self.assertEqual(
            self.count(RoomCharismaGiftCredit), 0
        )

    def test_manual_stop_removes_gift_identities(self):
        rid = self.start()
        self.gift()
        self.credit()

        ch.stop(
            self.db, "r", "owner", rid
        )

        self.assertEqual(
            self.count(RoomCharismaGiftCredit), 0
        )

        self.assertEqual(
            self.count(RoomCharismaScore), 0
        )

    def test_old_gift_cannot_credit_new_round(self):
        rid = self.start()
        self.gift()
        self.credit()
        self.db.commit()

        ch.stop(
            self.db, "r", "owner", rid
        )
        self.db.commit()

        self.mock_now.return_value = (
            self.now + timedelta(seconds=1)
        )

        self.start()

        self.assertIsNone(self.credit())

        self.assertEqual(
            self.count(RoomCharismaScore), 0
        )

    def test_departure_does_not_allow_gift_replay(self):
        self.start()
        self.gift()
        self.credit()

        ch.clear_user(
            self.db, "r", "normal"
        )

        self.assertIsNone(self.credit())

        self.assertEqual(
            self.count(RoomCharismaScore), 0
        )

        self.assertEqual(
            self.count(RoomCharismaGiftCredit), 1
        )

    def test_credit_rollback_is_atomic(self):
        self.start()
        self.gift()
        self.db.commit()

        self.credit()
        self.db.rollback()

        self.assertEqual(
            self.count(RoomCharismaScore), 0
        )

        self.assertEqual(
            self.count(RoomCharismaGiftCredit), 0
        )

        self.assertEqual(
            self.credit()["points"], "100"
        )

    def test_credit_exact_large_integer(self):
        self.start()

        self.gift(
            points=9007199254740993
        )

        self.credit()

        self.gift(eid=2, points=1)

        self.assertEqual(
            self.credit(2)["points"],
            "9007199254740994",
        )

    def test_invalid_event_identity(self):
        self.start()

        for eid in (0, -1, True, "1", None):
            with self.subTest(eid=eid):
                with self.assertRaises(CharismaError):
                    self.credit(eid)



    def test_departure_preserves_other_scores(self):
        self.start()
        self.score(100)
        self.score(500, uid="mod")

        ch.on_departure(
            self.db, "r", "normal",
            room_empty=False,
        )

        state = ch.snapshot(self.db, "r")

        self.assertTrue(state["active"])
        self.assertEqual(
            state["scores"], {"mod": "500"}
        )

    def test_empty_room_removes_entire_round(self):
        self.start(0)
        self.gift()
        self.credit()

        ch.on_departure(
            self.db, "r", "owner",
            room_empty=True,
        )

        self.assertEqual(
            self.count(RoomCharismaState), 0
        )

        self.assertEqual(
            self.count(RoomCharismaScore), 0
        )

        self.assertEqual(
            self.count(RoomCharismaGiftCredit), 0
        )

    def test_owner_departure_preserves_running_round(self):
        self.start()
        self.score(500)

        ch.on_departure(
            self.db, "r", "owner",
            room_empty=False,
        )

        self.assertTrue(
            ch.snapshot(self.db, "r")["active"]
        )

        self.assertEqual(
            ch.snapshot(self.db, "r")["scores"],
            {"normal": "500"},
        )

    def test_worker_clears_expired_round(self):
        from sqlalchemy.orm import sessionmaker
        from app.room_charisma_recovery import (
            recover_once,
        )

        self.start()
        self.gift()
        self.credit()
        self.db.commit()

        self.mock_now.return_value = (
            self.now + timedelta(minutes=15)
        )

        factory = sessionmaker(
            bind=self.engine
        )

        self.assertEqual(
            recover_once(factory), 1
        )

        self.db.expire_all()

        self.assertEqual(
            self.count(RoomCharismaState), 0
        )

        self.assertEqual(
            self.count(RoomCharismaScore), 0
        )

        self.assertEqual(
            self.count(RoomCharismaGiftCredit), 0
        )

        self.db.commit()

        self.assertEqual(
            recover_once(factory), 0
        )

    def test_worker_preserves_unlimited_active_round(self):
        from sqlalchemy.orm import sessionmaker
        from app.room_charisma_recovery import (
            recover_once,
        )

        self.start(0)
        self.score(100)

        factory = sessionmaker(
            bind=self.engine
        )

        self.assertEqual(
            recover_once(factory), 0
        )

        self.assertTrue(
            ch.snapshot(self.db, "r")["active"]
        )

    def test_worker_cleans_closed_unlimited_room(self):
        from sqlalchemy.orm import sessionmaker
        from app.room_charisma_recovery import (
            recover_once,
        )

        self.start(0)
        self.score(100)

        self.db.execute(
            update(self.rooms).where(
                self.rooms.c.id == "r"
            ).values(is_active=False)
        )

        self.db.commit()

        factory = sessionmaker(
            bind=self.engine
        )

        self.assertEqual(
            recover_once(factory), 1
        )

        self.db.expire_all()

        self.assertEqual(
            self.count(RoomCharismaState), 0
        )

        self.assertEqual(
            self.count(RoomCharismaScore), 0
        )



if __name__ == "__main__":
    unittest.main()
