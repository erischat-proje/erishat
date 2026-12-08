import unittest
from datetime import timedelta

from sqlalchemy import (
    Boolean, Column, DateTime, Integer,
    MetaData, String, Table, create_engine,
    event, insert, select,
)
from sqlalchemy.orm import Session

from app import room_versus_service as v
from app import room_versus_credit as credit
from app.room_versus_policy import VersusError
from app.room_versus_models import (
    RoomVersusBattle,
    RoomVersusReservation,
    RoomVersusCredit,
    RoomVersusModeratorPermission,
)


class RoomVersusTests(unittest.TestCase):

    def setUp(self):
        m = MetaData()

        users = Table(
            "users", m,
            Column("id", String, primary_key=True),
            Column("is_active", Boolean),
        )

        rooms = Table(
            "rooms", m,
            Column("id", String, primary_key=True),
            Column("owner_id", String),
            Column("is_active", Boolean),
            Column("seat_count", Integer),
        )

        self.mods = Table(
            "room_moderators", m,
            Column("id", Integer, primary_key=True),
            Column("room_id", String),
            Column("user_id", String),
        )

        members = Table(
            "room_members", m,
            Column("room_id", String),
            Column("user_id", String),
            Column("ghost", Boolean),
        )

        presence = Table(
            "room_live_presence_v2", m,
            Column("room_id", String),
            Column("user_id", String),
            Column("last_seen_at", DateTime(timezone=True)),
        )

        self.gifts = Table(
            "room_gift_events", m,
            Column("room_id", String),
            Column("sender_id", String),
            Column("recipient_id", String),
            Column("total_price", Integer),
            Column("created_at", DateTime(timezone=True)),
            Column("id", Integer, primary_key=True),
        )

        for model in (
            RoomVersusBattle,
            RoomVersusReservation,
            RoomVersusCredit,
            RoomVersusModeratorPermission,
        ):
            model.__table__.to_metadata(m)

        self.engine = create_engine("sqlite://")

        if self.engine.dialect.name == "sqlite":
            @event.listens_for(self.engine, "connect")
            def foreign_keys(conn, record):
                conn.execute("PRAGMA foreign_keys=ON")

        m.create_all(self.engine)
        self.db = Session(self.engine)

        self.db.execute(insert(users), [
            {"id": u, "is_active": True}
            for u in ("a", "b", "c", "mod", "normal")
        ])

        self.db.execute(insert(rooms), [
            {
                "id": r, "owner_id": u,
                "is_active": True, "seat_count": n,
            }
            for r,u,n in (
                ("r1","a",16),
                ("r2","b",12),
                ("r3","c",12),
            )
        ])

        for r,u in (
            ("r1","a"), ("r2","b"), ("r3","c"),
            ("r1","mod"), ("r1","normal"),
        ):
            self.db.execute(insert(members), {
                "room_id":r, "user_id":u, "ghost":False,
            })

            self.db.execute(insert(presence), {
                "room_id":r,
                "user_id":u,
                "last_seen_at":v.now(),
            })

        self.db.execute(insert(self.mods), {
            "id":1, "room_id":"r1", "user_id":"mod",
        })

        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def invite(self):
        return v.invite(
            self.db,"r1","r2","a",180
        )

    def reservations(self):
        return list(self.db.scalars(
            select(RoomVersusReservation)
        ))

    def test_invitation(self):
        battle = self.invite()

        self.assertEqual(battle.status,"pending")
        self.assertEqual(len(self.reservations()),2)
        self.assertIsNone(battle.starts_at)

    def test_accept(self):
        battle = self.invite()

        result = v.decide(
            self.db,battle.id,"r2","b",True
        )

        self.assertEqual(result.status,"running")
        self.assertEqual(result.accepted_by,"b")
        self.assertEqual(
            result.ends_at-result.starts_at,
            timedelta(seconds=180),
        )
        self.assertEqual(len(self.reservations()),2)

    def test_decline(self):
        battle = self.invite()

        v.decide(self.db,battle.id,"r2","b",False)

        self.assertEqual(battle.status,"declined")
        self.assertEqual(self.reservations(),[])

    def test_cancel(self):
        battle = self.invite()

        v.cancel(self.db,battle.id,"r1","a")

        self.assertEqual(battle.status,"cancelled")
        self.assertEqual(self.reservations(),[])

    def test_expiration(self):
        battle = self.invite()

        battle.invite_expires_at = (
            v.now()-timedelta(seconds=1)
        )
        self.db.flush()

        v.decide(self.db,battle.id,"r2","b",True)

        self.assertEqual(battle.status,"expired")
        self.assertEqual(self.reservations(),[])

    def test_room_busy(self):
        self.invite()

        with self.assertRaisesRegex(
            VersusError,"room_versus_busy"
        ):
            v.invite(
                self.db,"r2","r3","b",90
            )

    def test_wrong_room(self):
        battle = self.invite()

        with self.assertRaisesRegex(
            VersusError,"versus_forbidden"
        ):
            v.decide(
                self.db,battle.id,"r1","a",True
            )

    def test_normal_member(self):
        with self.assertRaisesRegex(
            VersusError,"versus_forbidden"
        ):
            v.invite(
                self.db,"r1","r2","normal",90
            )

    def test_default_moderator_denied(self):
        with self.assertRaisesRegex(
            VersusError,"versus_forbidden"
        ):
            v.invite(
                self.db,"r1","r2","mod",90
            )

    def test_authorized_moderator(self):
        self.db.add(
            RoomVersusModeratorPermission(
                moderator_id=1
            )
        )
        self.db.flush()

        battle = v.invite(
            self.db,"r1","r2","mod",90
        )

        self.assertEqual(battle.invited_by,"mod")

    def test_repeated_accept_denied(self):
        battle = self.invite()

        v.decide(self.db,battle.id,"r2","b",True)

        with self.assertRaisesRegex(
            VersusError,"invitation_not_pending"
        ):
            v.decide(
                self.db,battle.id,"r2","b",True
            )

    def running(self):
        battle = self.invite()

        v.decide(
            self.db,battle.id,"r2","b",True
        )

        battle.starts_at = v.now()-timedelta(seconds=10)

        battle.ends_at = (
            battle.starts_at+timedelta(seconds=180)
        )

        self.db.flush()

        return battle

    def gift(self,event_id,room,sender,recipient,
             amount=29,at=None):

        self.db.execute(insert(self.gifts),{
            "id":event_id,
            "room_id":room,
            "sender_id":sender,
            "recipient_id":recipient,
            "total_price":amount,
            "created_at":at or v.now(),
        })

    def test_left_team_credit(self):
        battle = self.running()

        self.gift(1,"r1","normal","a")

        result = credit.credit_room_gift(
            self.db,"r1",1
        )

        self.assertEqual(result["side"],"left")
        self.assertEqual(result["score"],"29")
        self.assertEqual(battle.left_score,29)
        self.assertEqual(battle.right_score,0)

    def test_right_team_credit(self):
        battle = self.running()

        self.gift(1,"r2","c","b",500)

        credit.credit_room_gift(self.db,"r2",1)

        self.assertEqual(battle.right_score,500)
        self.assertEqual(battle.left_score,0)

    def test_duplicate_credit(self):
        battle = self.running()
        self.gift(1,"r1","normal","a")

        credit.credit_room_gift(self.db,"r1",1)

        self.assertIsNone(
            credit.credit_room_gift(self.db,"r1",1)
        )

        self.assertEqual(battle.left_score,29)

    def test_wrong_room_credit(self):
        battle = self.running()
        self.gift(1,"r1","normal","a")

        self.assertIsNone(
            credit.credit_room_gift(self.db,"r2",1)
        )

        self.assertEqual(battle.right_score,0)

    def test_self_gift_excluded(self):
        battle = self.running()
        self.gift(1,"r1","a","a")

        self.assertIsNone(
            credit.credit_room_gift(self.db,"r1",1)
        )

        self.assertEqual(battle.left_score,0)

    def test_before_start_excluded(self):
        battle = self.running()

        self.gift(
            1,"r1","normal","a",
            at=battle.starts_at-timedelta(seconds=1)
        )

        self.assertIsNone(
            credit.credit_room_gift(self.db,"r1",1)
        )

    def test_after_end_excluded(self):
        battle = self.running()

        self.gift(
            1,"r1","normal","a",
            at=battle.ends_at
        )

        self.assertIsNone(
            credit.credit_room_gift(self.db,"r1",1)
        )

    def test_pending_credit_denied(self):
        self.invite()
        self.gift(1,"r1","normal","a")

        self.assertIsNone(
            credit.credit_room_gift(self.db,"r1",1)
        )

    def test_nonmember_recipient_denied(self):
        self.running()
        self.gift(1,"r1","normal","b")

        self.assertIsNone(
            credit.credit_room_gift(self.db,"r1",1)
        )

    def expire_running(self,battle):
        battle.starts_at = v.now()-timedelta(seconds=181)
        battle.ends_at = (
            battle.starts_at+timedelta(seconds=180)
        )
        self.db.flush()

    def test_settle_winner(self):
        battle = self.running()

        self.gift(1,"r1","normal","a",100)
        credit.credit_room_gift(self.db,"r1",1)

        self.expire_running(battle)

        result = v.settle(self.db,battle.id)

        self.assertEqual(result.status,"finished")
        self.assertEqual(result.result,"left")
        self.assertEqual(self.reservations(),[])

    def test_settle_draw(self):
        battle = self.running()

        battle.left_score = 100
        battle.right_score = 100

        self.expire_running(battle)

        result = v.settle(self.db,battle.id)

        self.assertEqual(result.result,"draw")

    def test_settle_no_contest(self):
        battle = self.running()

        self.expire_running(battle)

        result = v.settle(self.db,battle.id)

        self.assertEqual(result.result,"no_contest")

    def test_early_settle_denied(self):
        battle = self.running()

        result = v.settle(self.db,battle.id)

        self.assertEqual(result.status,"running")
        self.assertEqual(len(self.reservations()),2)

    def test_expired_invite_released(self):
        battle = self.invite()

        battle.invite_expires_at = (
            v.now()-timedelta(seconds=1)
        )
        self.db.flush()

        result = v.settle(self.db,battle.id)

        self.assertEqual(result.status,"expired")
        self.assertEqual(self.reservations(),[])

    def test_settle_idempotent(self):
        battle = self.running()
        self.expire_running(battle)

        first = v.settle(self.db,battle.id)
        second = v.settle(self.db,battle.id)

        self.assertEqual(first.result,second.result)
        self.assertEqual(second.status,"finished")
        self.assertEqual(self.reservations(),[])

    def recover(self):
        from sqlalchemy.orm import sessionmaker
        from app.room_versus_recovery import recover_once

        self.db.commit()

        result = recover_once(
            sessionmaker(bind=self.engine)
        )

        self.db.expire_all()

        return result

    def test_recovery_expired_invite(self):
        battle = self.invite()

        battle.invite_expires_at = (
            v.now()-timedelta(seconds=1)
        )

        self.assertEqual(self.recover(),1)
        self.assertEqual(battle.status,"expired")
        self.assertEqual(self.reservations(),[])

    def test_recovery_finished_battle(self):
        battle = self.running()
        battle.right_score = 500

        self.expire_running(battle)

        self.assertEqual(self.recover(),1)
        self.assertEqual(battle.status,"finished")
        self.assertEqual(battle.result,"right")
        self.assertEqual(self.reservations(),[])

    def test_recovery_keeps_live_battle(self):
        battle = self.running()

        self.assertEqual(self.recover(),0)
        self.assertEqual(battle.status,"running")
        self.assertEqual(len(self.reservations()),2)

    def test_recovery_inactive_room(self):
        from sqlalchemy import update
        from app.room_models import Room

        battle = self.running()

        self.db.execute(
            update(Room.__table__)
            .where(Room.id == "r2")
            .values(is_active=False)
        )

        self.assertEqual(self.recover(),1)
        self.assertEqual(battle.status,"cancelled")
        self.assertEqual(self.reservations(),[])

    def test_recovery_repeat_safe(self):
        battle = self.running()
        self.expire_running(battle)

        self.assertEqual(self.recover(),1)
        self.assertEqual(self.recover(),0)
        self.assertEqual(battle.status,"finished")

    def test_new_invitation_after_recovery(self):
        battle = self.invite()

        battle.invite_expires_at = (
            v.now()-timedelta(seconds=1)
        )

        self.assertEqual(self.recover(),1)

        second = v.invite(
            self.db,"r1","r3","a",90
        )

        self.assertNotEqual(second.id,battle.id)
        self.assertEqual(second.status,"pending")
        self.assertEqual(len(self.reservations()),2)

    def test_permission_grant_revoke(self):
        self.assertEqual(
            v.permissions(self.db,"r1","a"),
            {"mod":False},
        )

        v.set_permission(
            self.db,"r1","a","mod",True
        )

        self.assertEqual(
            v.permissions(self.db,"r1","a"),
            {"mod":True},
        )

        v.set_permission(
            self.db,"r1","a","mod",False
        )

        self.assertEqual(
            v.permissions(self.db,"r1","a"),
            {"mod":False},
        )

        with self.assertRaisesRegex(
            VersusError,"versus_forbidden"
        ):
            v.invite(
                self.db,"r1","r2","mod",90
            )

    def test_permission_owner_only(self):
        v.set_permission(
            self.db,"r1","a","mod",True
        )

        with self.assertRaisesRegex(
            VersusError,"owner_required"
        ):
            v.set_permission(
                self.db,"r1","mod","mod",False
            )

    def test_permission_nonmoderator(self):
        with self.assertRaisesRegex(
            VersusError,"moderator_not_found"
        ):
            v.set_permission(
                self.db,"r1","a","normal",True
            )

    def test_permission_strict_boolean(self):
        with self.assertRaisesRegex(
            VersusError,"invalid_permission"
        ):
            v.set_permission(
                self.db,"r1","a","mod","true"
            )

    def test_permission_idempotent(self):
        for enabled in (True,True,False,False):
            v.set_permission(
                self.db,"r1","a","mod",enabled
            )

            self.assertEqual(
                v.permissions(self.db,"r1","a"),
                {"mod":enabled},
            )

    def test_cross_room_scope(self):
        from app.room_versus_api import require_battle_side

        battle = self.invite()

        require_battle_side(
            self.db,battle.id,"r1","left"
        )

        require_battle_side(
            self.db,battle.id,"r2","right"
        )

        for rid,side in (
            ("r3","left"),
            ("r3","right"),
            ("r1","right"),
            ("r2","left"),
        ):
            with self.assertRaisesRegex(
                VersusError,"versus_forbidden"
            ):
                require_battle_side(
                    self.db,battle.id,rid,side
                )

    def test_revoked_inviter_permission(self):
        v.set_permission(
            self.db,"r1","a","mod",True
        )

        battle = v.invite(
            self.db,"r1","r2","mod",180
        )

        v.set_permission(
            self.db,"r1","a","mod",False
        )

        result = v.decide(
            self.db,battle.id,"r2","b",True
        )

        self.assertEqual(result.status,"cancelled")
        self.assertEqual(self.reservations(),[])

    def test_stale_manager_presence(self):
        from sqlalchemy import update
        from app.room_models import RoomLivePresence

        self.db.execute(
            update(RoomLivePresence.__table__)
            .where(RoomLivePresence.user_id=="a")
            .values(
                last_seen_at=v.now()-timedelta(seconds=120)
            )
        )

        with self.assertRaisesRegex(
            VersusError,"versus_forbidden"
        ):
            self.invite()
