import os
import unittest

from datetime import datetime, timedelta, timezone
from uuid import uuid4
from unittest.mock import patch

from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.db import Base
from app.system_data import LidyaLedger
from app.relationship_models import Couple, CoupleRoom
from app import room_routes
from app.models import User
from app.platform_models import UserBlock
from app.admin_models import (
    AdminRole, UserBan, RoomAdminBan,
)
from app.room_ban_models import RoomUserBan
from app.room_models import (
    Room, RoomMember, RoomInvitation,
    RoomLivePresence, RoomModerator,
    RoomBan, RoomFollow, RoomSeat, RoomGiftEvent,
)
from app.room_fire_models import (
    RoomFireState, RoomFireCampaign,
    RoomFireDelivery, RoomPermanentMembership,
    RoomMembershipSettings,
)
from app.room_fire_answers import answer_invitation
from app.room_fire_arrivals import record_arrival
from fastapi import HTTPException


URL = os.getenv("ROOM_FIRE_TEST_DATABASE_URL", "")


@unittest.skipUnless(URL, "PostgreSQL test database required")
class FireLifecycleTest(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        url = make_url(URL)
        assert url.host in ("127.0.0.1", "localhost", "::1")
        assert url.database == "roomfire_test"

        cls.schema = "fire_" + uuid4().hex
        cls.admin = create_engine(URL)

        with cls.admin.begin() as conn:
            conn.execute(text(
                "CREATE SCHEMA " + cls.schema
            ))

        cls.engine = create_engine(
            URL,
            connect_args={
                "options": "-c search_path=" + cls.schema
            }
        )

        tables = [
            User, Room, RoomMember, RoomInvitation,
            RoomLivePresence, RoomModerator,
            RoomBan, RoomFollow, RoomSeat,
            RoomGiftEvent, UserBlock,
            AdminRole, UserBan, RoomAdminBan,
            RoomUserBan, RoomFireState,
            RoomFireCampaign, RoomFireDelivery,
            RoomPermanentMembership,
            RoomMembershipSettings,
            LidyaLedger,
            Couple,
            CoupleRoom,
        ]

        Base.metadata.create_all(
            cls.engine,
            tables=[m.__table__ for m in tables],
        )

        from fastapi import FastAPI, Depends, Header
        from fastapi.testclient import TestClient

        def test_db():
            with Session(
                cls.engine,
                autoflush=False,
                expire_on_commit=False,
            ) as db:
                yield db

        def test_user(
            db=Depends(room_routes.get_db),
            uid=Header(None,alias="X-Fire-Test-User"),
        ):
            user=db.get(User,uid) if uid else None

            if not user:
                raise HTTPException(401,"Test authentication")

            return user

        room_routes.register_room_auth(test_user)

        api=FastAPI()
        api.dependency_overrides[
            room_routes.get_db
        ]=test_db

        api.include_router(room_routes.router)

        cls.client=TestClient(api)

    @classmethod
    def tearDownClass(cls):
        cls.client.close()
        cls.engine.dispose()

        with cls.admin.begin() as conn:
            conn.execute(text(
                "DROP SCHEMA " + cls.schema + " CASCADE"
            ))

        cls.admin.dispose()

    def setUp(self):
        self.db = Session(self.engine)

        # Reset only this suite's isolated test schema.
        assert self.db.scalar(
            text("SELECT current_schema()")
        ) == self.schema

        self.db.execute(text(
            'TRUNCATE TABLE "' + self.schema +
            '".users CASCADE'
        ))
        self.db.commit()

        self.addCleanup(self.db.close)

        # Keep SQL accounting enabled while preventing
        # synthetic test users from polluting real log files.
        log_guard = patch("app.system_data.record")
        log_guard.start()
        self.addCleanup(log_guard.stop)

        self.flags = patch.dict(os.environ,{
            "ROOM_FIRE_ENABLED":"true",
            "ROOM_MEMBERSHIP_PAID_ENABLED":"false",
            "ROOM_FIRE_START_ENABLED":"true",
            "ROOM_FIRE_DISPATCH_ENABLED":"true",
        })
        self.flags.start()
        self.addCleanup(self.flags.stop)

        self.owner = uuid4().hex
        self.uid = uuid4().hex
        self.rid = uuid4().hex
        self.cid = uuid4().hex

        for uid in (self.owner,self.uid):
            self.db.add(User(
                id=uid,
                public_id=uid,
                _nickname="FireTest",
                _avatar="X",
                is_active=True,
                notifications_enabled=True,
            ))

        self.db.flush()

        self.db.add(Room(
            id=self.rid,
            public_id=self.rid[:12],
            owner_id=self.owner,
            name="Fire Test",
        ))

        self.db.flush()

        now=datetime.now(timezone.utc)

        self.db.add(RoomFireCampaign(
            id=self.cid,
            room_id=self.rid,
            actor_id=self.owner,
            kind="normal",
            status="active",
            arrived=0,
            target=10,
            created_at=now,
            next_dispatch_at=now,
        ))

        invite=RoomInvitation(
            room_id=self.rid,
            sender_id=self.owner,
            recipient_id=self.uid,
            status="pending",
            expires_at=now+timedelta(minutes=15),
        )

        self.db.add(invite)
        self.db.flush()

        self.iid=invite.id

        self.db.add(RoomFireDelivery(
            campaign_id=self.cid,
            user_id=self.uid,
            invitation_id=self.iid,
            audience="general",
            status="sent",
            sent_at=now,
        ))

        self.db.commit()

    def answer(self,accept=True):
        return answer_invitation(
            self.db,self.iid,
            self.db.get(User,self.uid),
            accept,
        )

    def campaign(self):
        self.db.expire_all()
        return self.db.get(
            RoomFireCampaign,self.cid
        )

    def presence(self,ghost=False):
        self.db.add(RoomMember(
            room_id=self.rid,
            user_id=self.uid,
            ghost=ghost,
        ))

        self.db.add(RoomLivePresence(
            room_id=self.rid,
            user_id=self.uid,
            last_seen_at=datetime.now(timezone.utc),
        ))

        self.db.commit()

    def test_accept_without_arrival(self):
        self.answer()
        self.assertEqual(self.campaign().arrived,0)
        self.assertFalse(record_arrival(
            self.db,self.rid,self.uid
        ))

    def test_rejected_not_counted(self):
        self.answer(False)
        self.presence()

        self.assertFalse(record_arrival(
            self.db,self.rid,self.uid
        ))
        self.assertEqual(self.campaign().arrived,0)

    def test_join_and_duplicate(self):
        self.answer()
        self.presence()

        self.assertTrue(record_arrival(
            self.db,self.rid,self.uid
        ))
        self.assertFalse(record_arrival(
            self.db,self.rid,self.uid
        ))
        self.assertEqual(self.campaign().arrived,1)

    def test_ghost_not_counted(self):
        self.answer()
        self.presence(ghost=True)

        self.assertFalse(record_arrival(
            self.db,self.rid,self.uid
        ))
        self.assertEqual(self.campaign().arrived,0)

    def test_expired_invitation(self):
        invite=self.db.get(RoomInvitation,self.iid)
        invite.expires_at=(
            datetime.now(timezone.utc)
            -timedelta(seconds=1)
        )
        self.db.commit()

        with self.assertRaises(HTTPException):
            self.answer()

        self.db.rollback()
        self.assertEqual(self.campaign().arrived,0)

    def test_target_completion(self):
        campaign=self.campaign()
        campaign.arrived=9
        self.db.commit()

        self.answer()
        self.presence()

        self.assertTrue(record_arrival(
            self.db,self.rid,self.uid
        ))

        campaign=self.campaign()
        self.assertEqual(campaign.arrived,10)
        self.assertEqual(campaign.status,"completed")
        self.assertIsNone(campaign.next_dispatch_at)

    def test_disabled_fire(self):
        with patch.dict(os.environ,{
            "ROOM_FIRE_DISPATCH_ENABLED":"false"
        }):
            with self.assertRaises(HTTPException):
                self.answer()

        self.db.rollback()
        self.assertEqual(self.campaign().arrived,0)

    def test_concurrent_duplicate_arrival(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier

        self.answer()
        self.presence()

        barrier=Barrier(8)

        def arrive(_):
            with Session(self.engine) as db:
                barrier.wait(timeout=15)
                return record_arrival(
                    db,self.rid,self.uid
                )

        with ThreadPoolExecutor(max_workers=8) as pool:
            results=list(pool.map(arrive,range(8)))

        self.assertEqual(results.count(True),1)
        self.assertEqual(self.campaign().arrived,1)

    def test_concurrent_target_completion(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier

        campaign=self.campaign()
        campaign.arrived=8
        self.db.commit()

        self.answer()
        self.presence()

        second=uuid4().hex
        now=datetime.now(timezone.utc)

        self.db.add(User(
            id=second,
            public_id=second,
            _nickname="FireTest2",
            _avatar="X",
            is_active=True,
            notifications_enabled=True,
        ))
        self.db.flush()

        invite=RoomInvitation(
            room_id=self.rid,
            sender_id=self.owner,
            recipient_id=second,
            status="accepted",
            expires_at=now+timedelta(minutes=15),
        )
        self.db.add(invite)
        self.db.flush()

        self.db.add(RoomFireDelivery(
            campaign_id=self.cid,
            user_id=second,
            invitation_id=invite.id,
            audience="general",
            status="accepted",
            sent_at=now,
            answered_at=now,
        ))

        self.db.add(RoomMember(
            room_id=self.rid,
            user_id=second,
            ghost=False,
        ))

        self.db.add(RoomLivePresence(
            room_id=self.rid,
            user_id=second,
            last_seen_at=now,
        ))

        self.db.commit()

        barrier=Barrier(2)

        def arrive(uid):
            with Session(self.engine) as db:
                barrier.wait(timeout=15)
                return record_arrival(
                    db,self.rid,uid
                )

        with ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(
                arrive,[self.uid,second]
            ))

        self.assertEqual(results.count(True),2)

        campaign=self.campaign()
        self.assertEqual(campaign.arrived,10)
        self.assertEqual(campaign.status,"completed")
        self.assertIsNone(campaign.next_dispatch_at)

    def candidate(self,notifications=True):
        uid=uuid4().hex

        self.db.add(User(
            id=uid,
            public_id=uid,
            _nickname="DispatchTest",
            _avatar="X",
            is_active=True,
            notifications_enabled=notifications,
        ))

        self.db.flush()
        return uid

    def dispatch(self):
        from app.room_fire_dispatch import dispatch_batch

        sent=dispatch_batch(
            self.db,self.cid,
            self.db.get(Room,self.rid)
        )

        self.db.commit()
        return sent

    def recipients(self):
        return set(self.db.scalars(
            select(RoomFireDelivery.user_id).where(
                RoomFireDelivery.campaign_id==self.cid
            )
        ))

    def test_dispatch_batch_limit(self):
        candidates={self.candidate() for _ in range(8)}
        self.db.commit()

        self.assertEqual(self.dispatch(),5)

        recipients=self.recipients()-{self.uid}

        self.assertEqual(len(recipients),5)
        self.assertTrue(recipients<=candidates)

        # Immediate repeat cannot send another batch.
        self.assertEqual(self.dispatch(),0)

    def test_dispatch_target_headroom(self):
        self.campaign().arrived=8

        for _ in range(5):
            self.candidate()

        self.db.commit()

        # Existing outstanding invitation reserves one slot.
        self.assertEqual(self.dispatch(),1)
        self.assertEqual(len(self.recipients()),2)

    def test_dispatch_exclusions(self):
        eligible=self.candidate()
        muted=self.candidate(False)
        blocked=self.candidate()
        inside=self.candidate()
        pending=self.candidate()

        self.db.add(UserBlock(
            blocker_id=blocked,
            blocked_id=self.owner,
        ))

        self.db.add(RoomMember(
            room_id=self.rid,
            user_id=inside,
            ghost=False,
        ))

        self.db.add(RoomInvitation(
            room_id=self.rid,
            sender_id=self.owner,
            recipient_id=pending,
            status="pending",
            expires_at=datetime.now(timezone.utc)
                +timedelta(minutes=10),
        ))

        self.db.commit()

        self.assertEqual(self.dispatch(),1)

        recipients=self.recipients()
        self.assertIn(eligible,recipients)

        for uid in (
            muted,blocked,inside,pending,self.owner
        ):
            self.assertNotIn(uid,recipients)

    def test_dispatch_followers_priority(self):
        campaign=self.campaign()
        campaign.kind="followers"
        campaign.target=0

        member=self.candidate()
        follower=self.candidate()
        outsider=self.candidate()

        self.db.add(RoomPermanentMembership(
            room_id=self.rid,
            user_id=member,
            paid_lidya=0,
        ))

        for uid in (member,follower):
            self.db.add(RoomFollow(
                room_id=self.rid,
                user_id=uid,
            ))

        self.db.commit()

        self.assertEqual(self.dispatch(),2)

        first=self.db.get(
            RoomFireDelivery,(self.cid,member)
        )

        second=self.db.get(
            RoomFireDelivery,(self.cid,follower)
        )

        self.assertEqual(first.audience,"member")
        self.assertEqual(second.audience,"follower")
        self.assertNotIn(outsider,self.recipients())

    def owner_presence(self):
        self.db.add(RoomMember(
            room_id=self.rid,
            user_id=self.owner,
            ghost=False,
        ))
        self.db.commit()

    def test_worker_closes_missing_actor(self):
        self.assertEqual(self.worker_tick(),0)
        campaign=self.campaign()

        self.assertEqual(campaign.status,"closed")
        self.assertEqual(campaign.close_reason,"actor_left")
        self.assertIsNone(campaign.next_dispatch_at)

        self.assertEqual(
            self.db.get(RoomInvitation,self.iid).status,
            "cancelled",
        )

    def test_explicit_actor_leave_closes_fire(self):
        self.owner_presence()
        self.presence()

        with patch.object(
            room_routes,
            "cleanup_sfu_departure",
            return_value="legacy",
        ):
            for _ in range(2):
                self.assert_status(
                    self.api("POST","/leave",uid=self.owner),
                    200,
                )

        campaign=self.campaign()

        self.assertEqual(campaign.status,"closed")
        self.assertEqual(campaign.close_reason,"actor_left")
        self.assertIsNone(campaign.next_dispatch_at)
        self.assertEqual(campaign.refunded_rights,0)

        self.assertEqual(
            self.db.get(RoomInvitation,self.iid).status,
            "cancelled",
        )

        self.assertEqual(
            self.db.get(
                RoomFireDelivery,(self.cid,self.uid)
            ).status,
            "cancelled",
        )

    def test_guest_leave_preserves_owners_fire(self):
        self.owner_presence()
        self.presence()

        with patch.object(
            room_routes,
            "cleanup_sfu_departure",
            return_value="legacy",
        ):
            self.assert_status(
                self.api("POST","/leave",uid=self.uid),
                200,
            )

        self.assertEqual(self.campaign().status,"active")

        self.assertEqual(
            self.db.get(RoomInvitation,self.iid).status,
            "pending",
        )

    def worker_tick(self):
        from app import room_fire_worker

        with patch.object(
            room_fire_worker,
            "SessionLocal",
            lambda: Session(self.engine)
        ):
            result=room_fire_worker.dispatch_tick()

        self.db.expire_all()
        return result

    def test_worker_dispatch(self):
        self.owner_presence()
        uid=self.candidate()
        self.db.commit()

        self.assertEqual(self.worker_tick(),1)
        self.assertIn(uid,self.recipients())

        delivery=self.db.get(
            RoomFireDelivery,(self.cid,uid)
        )

        self.assertEqual(delivery.status,"sent")

    def test_worker_locked_room(self):
        self.owner_presence()
        uid=self.candidate()

        room=self.db.get(Room,self.rid)
        room.locked=True
        self.db.commit()

        self.assertEqual(self.worker_tick(),0)
        self.assertNotIn(uid,self.recipients())
        self.assertEqual(
            self.campaign().status,"active"
        )

    def test_worker_revoked_staff(self):
        self.campaign().actor_id=self.uid
        self.db.commit()

        self.assertEqual(self.worker_tick(),0)

        campaign=self.campaign()

        self.assertEqual(campaign.status,"closed")
        self.assertIsNone(campaign.next_dispatch_at)

        delivery=self.db.get(
            RoomFireDelivery,(self.cid,self.uid)
        )

        invite=self.db.get(
            RoomInvitation,self.iid
        )

        self.assertEqual(delivery.status,"cancelled")
        self.assertEqual(invite.status,"cancelled")

    def test_worker_expired_delivery(self):
        self.owner_presence()
        invite=self.db.get(
            RoomInvitation,self.iid
        )

        invite.expires_at=(
            datetime.now(timezone.utc)
            -timedelta(seconds=10)
        )

        self.db.commit()

        self.worker_tick()

        delivery=self.db.get(
            RoomFireDelivery,(self.cid,self.uid)
        )

        self.assertEqual(delivery.status,"expired")
        self.assertEqual(self.campaign().arrived,0)

    def test_worker_disabled(self):
        uid=self.candidate()
        self.db.commit()

        with patch.dict(os.environ,{
            "ROOM_FIRE_DISPATCH_ENABLED":"false"
        }):
            self.assertEqual(self.worker_tick(),0)

        self.assertNotIn(uid,self.recipients())
        self.assertEqual(self.campaign().arrived,0)

    def api(self,method,path,uid=None,**kwargs):
        response=self.client.request(
            method,
            "/v1/rooms/"+self.rid+path,
            headers={
                "X-Fire-Test-User":uid or self.uid
            },
            **kwargs,
        )

        self.db.expire_all()
        return response

    def assert_status(self,response,expected):
        self.assertEqual(
            response.status_code,
            expected,
            response.text,
        )

    def follow(self):
        self.db.add(RoomFollow(
            room_id=self.rid,
            user_id=self.uid,
        ))
        self.db.commit()

    def prepare_start(self):
        campaign=self.campaign()
        campaign.status="closed"
        campaign.next_dispatch_at=None

        self.db.add(RoomMember(
            room_id=self.rid,
            user_id=self.owner,
            ghost=False,
        ))

        self.db.commit()

    def test_membership_v122_roster_leave(self):
        self.presence()
        self.follow()

        other = self.candidate()
        moderator = self.candidate()

        self.db.add(RoomModerator(
            room_id=self.rid,
            user_id=moderator,
        ))

        self.db.add(RoomPermanentMembership(
            room_id=self.rid,
            user_id=other,
            paid_lidya=500,
        ))

        self.db.commit()

        for uid in (self.uid,self.owner,moderator):
            response=self.api(
                "GET","/membership/members",uid=uid
            )
            self.assert_status(response,200)
            ids={r["user_id"]
                 for r in response.json()["members"]}
            self.assertIn(other,ids)

        response=self.api(
            "POST","/membership/join",
            json={"expected_price":0}
        )
        self.assert_status(response,200)

        response=self.api(
            "GET","/membership/members"
        )
        self.assert_status(response,200)
        self.assertIn(self.uid,{
            r["user_id"]
            for r in response.json()["members"]
        })

        balance=self.db.get(User,self.uid).lidya
        owner_balance=self.db.get(User,self.owner).lidya

        for expected in (False,True):
            response=self.api(
                "POST","/membership/leave",json={}
            )
            self.assert_status(response,200)
            self.assertEqual(
                response.json()["already_left"],expected
            )

        self.assertIsNone(self.db.get(
            RoomPermanentMembership,
            (self.rid,self.uid)
        ))

        self.assertIsNotNone(self.db.get(
            RoomPermanentMembership,
            (self.rid,other)
        ))

        self.assertEqual(
            self.db.get(User,self.uid).lidya,balance
        )
        self.assertEqual(
            self.db.get(User,self.owner).lidya,
            owner_balance
        )

        self.assertTrue(room_routes.is_member(
            self.db,self.rid,self.uid
        ))

        response=self.api("GET","/membership/status")
        self.assert_status(response,200)
        self.assertFalse(response.json()["is_permanent_member"])
        self.assertTrue(response.json()["is_following"])
        self.assertTrue(response.json()["can_subscribe"])

    def test_api_free_membership(self):
        self.follow()

        status=self.api(
            "GET","/membership/status"
        )
        self.assert_status(status,200)
        self.assertTrue(
            status.json()["can_subscribe"]
        )

        for _ in range(2):
            response=self.api(
                "POST","/membership/join",
                json={"expected_price":0},
            )
            self.assert_status(response,200)

        rows=list(self.db.scalars(
            select(RoomPermanentMembership).where(
                RoomPermanentMembership.room_id
                    ==self.rid
            )
        ))

        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0].user_id,self.uid)
        self.assertEqual(rows[0].paid_lidya,0)

    def test_api_nonfollower_denied(self):
        response=self.api(
            "POST","/membership/join",
            json={"expected_price":0},
        )

        self.assertGreaterEqual(
            response.status_code,400
        )
        self.assertLess(response.status_code,500)

        self.assertIsNone(self.db.get(
            RoomPermanentMembership,
            (self.rid,self.uid)
        ))

    def test_api_owner_price(self):
        response=self.api(
            "PUT","/membership/price",
            json={"price_lidya":1500},
        )
        self.assert_status(response,403)

        response=self.api(
            "PUT","/membership/price",
            uid=self.owner,
            json={"price_lidya":1500},
        )
        self.assert_status(response,200)

        settings=self.db.get(
            RoomMembershipSettings,self.rid
        )
        self.assertEqual(settings.price_lidya,1500)

    def test_api_paid_membership_disabled(self):
        self.follow()

        self.db.add(RoomMembershipSettings(
            room_id=self.rid,
            price_lidya=1500,
        ))

        user=self.db.get(User,self.uid)
        user.lidya=5000
        self.db.commit()

        response=self.api(
            "POST","/membership/join",
            json={"expected_price":1500},
        )
        self.assert_status(response,503)

        self.assertEqual(
            self.db.get(User,self.uid).lidya,5000
        )

        self.assertIsNone(self.db.get(
            RoomPermanentMembership,
            (self.rid,self.uid)
        ))

    def test_api_start_disabled(self):
        self.prepare_start()

        with patch.dict(os.environ,{
            "ROOM_FIRE_DISPATCH_ENABLED":"false"
        }):
            response=self.api(
                "POST","/fire/start/normal",
                uid=self.owner,
            )

        self.assertIn(
            response.status_code,(403,404,503)
        )

        self.assertFalse(list(self.db.scalars(
            select(RoomFireCampaign).where(
                RoomFireCampaign.room_id==self.rid,
                RoomFireCampaign.status=="active",
            )
        )))

    def test_api_normal_start(self):
        self.prepare_start()

        response=self.api(
            "POST","/fire/start/normal"
        )
        self.assert_status(response,403)

        response=self.api(
            "POST","/fire/start/normal",
            uid=self.owner,
        )
        self.assert_status(response,200)

        response=self.api(
            "POST","/fire/start/normal",
            uid=self.owner,
        )

        self.assertGreaterEqual(
            response.status_code,400
        )
        self.assertLess(response.status_code,500)

        rows=list(self.db.scalars(
            select(RoomFireCampaign).where(
                RoomFireCampaign.room_id==self.rid,
                RoomFireCampaign.status=="active",
            )
        ))

        self.assertEqual(len(rows),1)
        self.assertEqual(rows[0].target,10)

    def test_api_purple_start(self):
        self.prepare_start()

        self.db.add(RoomFireState(
            room_id=self.rid,
            gift_progress=750,
            purple_rights=3,
        ))

        self.db.commit()

        response=self.api(
            "POST","/fire/start/purple",
            uid=self.owner,
        )
        self.assert_status(response,200)

        state=self.db.get(
            RoomFireState,self.rid
        )

        self.assertEqual(state.purple_rights,2)
        self.assertEqual(state.gift_progress,750)

        response=self.api(
            "POST","/fire/start/purple",
            uid=self.owner,
        )

        self.assertGreaterEqual(
            response.status_code,400
        )
        self.assertLess(response.status_code,500)

        self.assertEqual(
            self.db.get(
                RoomFireState,self.rid
            ).purple_rights,2
        )

    def test_security_expired_pending(self):
        uid=self.candidate()

        self.db.add(RoomInvitation(
            room_id=self.rid,
            sender_id=self.owner,
            recipient_id=uid,
            status="pending",
            expires_at=datetime.now(timezone.utc)
                -timedelta(minutes=20),
        ))

        self.db.commit()

        self.assertEqual(self.dispatch(),1)
        self.assertIn(uid,self.recipients())

    def test_security_normal_cooldown(self):
        self.prepare_start()

        response=self.api(
            "POST","/fire/start/normal",
            uid=self.owner,
        )
        self.assert_status(response,200)

        campaign=self.db.scalar(
            select(RoomFireCampaign).where(
                RoomFireCampaign.room_id==self.rid,
                RoomFireCampaign.status=="active",
            )
        )

        campaign.status="completed"
        campaign.completed_at=datetime.now(timezone.utc)
        campaign.next_dispatch_at=None

        self.db.commit()

        response=self.api(
            "POST","/fire/start/normal",
            uid=self.owner,
        )

        self.assertGreaterEqual(response.status_code,400)
        self.assertLess(response.status_code,500)

    def test_security_purple_without_right(self):
        self.prepare_start()

        response=self.api(
            "POST","/fire/start/purple",
            uid=self.owner,
        )

        self.assertGreaterEqual(response.status_code,400)
        self.assertLess(response.status_code,500)

        self.assertFalse(list(self.db.scalars(
            select(RoomFireCampaign).where(
                RoomFireCampaign.room_id==self.rid,
                RoomFireCampaign.status=="active",
            )
        )))

    def test_security_stale_price(self):
        self.follow()

        self.db.add(RoomMembershipSettings(
            room_id=self.rid,
            price_lidya=1500,
        ))
        self.db.commit()

        response=self.api(
            "POST","/membership/join",
            json={"expected_price":0},
        )

        self.assertGreaterEqual(response.status_code,400)
        self.assertLess(response.status_code,500)

        self.assertIsNone(self.db.get(
            RoomPermanentMembership,
            (self.rid,self.uid)
        ))

    def test_security_blocked_membership(self):
        self.follow()

        self.db.add(UserBlock(
            blocker_id=self.owner,
            blocked_id=self.uid,
        ))
        self.db.commit()

        response=self.api(
            "POST","/membership/join",
            json={"expected_price":0},
        )
        self.assert_status(response,403)

        self.assertIsNone(self.db.get(
            RoomPermanentMembership,
            (self.rid,self.uid)
        ))

    def test_security_unauthenticated(self):
        response=self.client.get(
            "/v1/rooms/"+self.rid+"/membership/status"
        )
        self.assert_status(response,401)

        response=self.client.post(
            "/v1/rooms/"+self.rid+"/fire/start/normal"
        )
        self.assert_status(response,401)

    def setup_paid(self,price=1000,balance=5000):
        self.follow()

        self.db.add(RoomMembershipSettings(
            room_id=self.rid,
            price_lidya=price,
        ))

        self.db.get(User,self.uid).lidya=balance
        self.db.commit()

    def purchase(self,price=1000):
        with patch.dict(os.environ,{
            "ROOM_MEMBERSHIP_PAID_ENABLED":"true"
        }):
            return self.api(
                "POST","/membership/join",
                json={"expected_price":price},
            )

    def test_paid_membership_split(self):
        self.setup_paid()

        response=self.purchase()
        self.assert_status(response,200)

        result=response.json()
        self.assertEqual(result["owner_share"],500)
        self.assertEqual(result["system_share"],500)

        self.assertEqual(
            self.db.get(User,self.uid).lidya,4000
        )
        self.assertEqual(
            self.db.get(User,self.owner).lidya,500
        )
        self.assertEqual(
            self.db.get(
                RoomPermanentMembership,
                (self.rid,self.uid)
            ).paid_lidya,1000
        )

        ledger=list(self.db.scalars(
            select(LidyaLedger).where(
                LidyaLedger.operation==
                    "room_membership_purchase"
            )
        ))

        self.assertEqual(len(ledger),2)
        self.assertEqual(
            sorted(row.delta for row in ledger),
            [-1000,500]
        )
        self.assertEqual(
            len({row.reference_id for row in ledger}),1
        )

    def test_paid_membership_duplicate(self):
        self.setup_paid()

        self.assert_status(self.purchase(),200)

        response=self.purchase()
        self.assert_status(response,200)
        self.assertTrue(response.json()["already_member"])

        self.assertEqual(
            self.db.get(User,self.uid).lidya,4000
        )
        self.assertEqual(
            self.db.get(User,self.owner).lidya,500
        )

    def test_paid_membership_insufficient(self):
        self.setup_paid(balance=999)

        self.assert_status(self.purchase(),402)

        self.assertEqual(
            self.db.get(User,self.uid).lidya,999
        )
        self.assertEqual(
            self.db.get(User,self.owner).lidya,0
        )
        self.assertIsNone(self.db.get(
            RoomPermanentMembership,
            (self.rid,self.uid)
        ))

    def test_paid_membership_odd_price(self):
        self.setup_paid(price=1001)

        response=self.purchase(1001)
        self.assert_status(response,200)

        self.assertEqual(
            response.json()["owner_share"],500
        )
        self.assertEqual(
            response.json()["system_share"],501
        )
        self.assertEqual(
            self.db.get(User,self.uid).lidya,3999
        )
        self.assertEqual(
            self.db.get(User,self.owner).lidya,500
        )

    def test_paid_membership_price_change(self):
        self.setup_paid(price=1500)

        self.assert_status(self.purchase(1000),409)

        self.assertEqual(
            self.db.get(User,self.uid).lidya,5000
        )
        self.assertEqual(
            self.db.get(User,self.owner).lidya,0
        )
        self.assertIsNone(self.db.get(
            RoomPermanentMembership,
            (self.rid,self.uid)
        ))

    def concurrent_purchases(self,rooms,price):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier

        barrier=Barrier(len(rooms))

        def purchase_room(rid):
            barrier.wait(timeout=20)

            return self.client.post(
                "/v1/rooms/"+rid+"/membership/join",
                headers={
                    "X-Fire-Test-User":self.uid
                },
                json={"expected_price":price},
            )

        with patch.dict(os.environ,{
            "ROOM_MEMBERSHIP_PAID_ENABLED":"true"
        }):
            with ThreadPoolExecutor(
                max_workers=len(rooms)
            ) as pool:
                responses=list(pool.map(
                    purchase_room,rooms
                ))

        self.db.expire_all()
        return responses

    def test_paid_membership_concurrent(self):
        self.setup_paid()

        responses=self.concurrent_purchases(
            [self.rid]*8,1000
        )

        for response in responses:
            self.assert_status(response,200)

        self.assertEqual(sum(
            not r.json()["already_member"]
            for r in responses
        ),1)

        self.assertEqual(
            self.db.get(User,self.uid).lidya,4000
        )

        self.assertEqual(
            self.db.get(User,self.owner).lidya,500
        )

        ledger=list(self.db.scalars(
            select(LidyaLedger).where(
                LidyaLedger.operation==
                    "room_membership_purchase"
            )
        ))

        self.assertEqual(len(ledger),2)

    def test_paid_membership_concurrent_balance(self):
        self.setup_paid(balance=1500)

        second=uuid4().hex

        self.db.add(Room(
            id=second,
            public_id=second[:12],
            owner_id=self.owner,
            name="Second Fire Test",
        ))

        self.db.flush()

        self.db.add(RoomFollow(
            room_id=second,
            user_id=self.uid,
        ))

        self.db.add(RoomMembershipSettings(
            room_id=second,
            price_lidya=1000,
        ))

        self.db.commit()

        responses=self.concurrent_purchases(
            [self.rid,second],1000
        )

        self.assertEqual(
            sorted(r.status_code for r in responses),
            [200,402]
        )

        self.assertEqual(
            self.db.get(User,self.uid).lidya,500
        )

        self.assertEqual(
            self.db.get(User,self.owner).lidya,500
        )

        rows=list(self.db.scalars(
            select(RoomPermanentMembership).where(
                RoomPermanentMembership.user_id==
                    self.uid
            )
        ))

        self.assertEqual(len(rows),1)

    def test_paid_membership_rollback(self):
        self.setup_paid()

        def fail_commit(db):
            db.flush()
            db.flush()

            raise HTTPException(
                503,"Simulated transaction failure"
            )

        with patch.object(
            Session,"commit",fail_commit
        ):
            response=self.purchase()

        self.assert_status(response,503)

        self.db.expire_all()

        self.assertEqual(
            self.db.get(User,self.uid).lidya,5000
        )

        self.assertEqual(
            self.db.get(User,self.owner).lidya,0
        )

        self.assertIsNone(self.db.get(
            RoomPermanentMembership,
            (self.rid,self.uid)
        ))

        ledger=list(self.db.scalars(
            select(LidyaLedger).where(
                LidyaLedger.operation==
                    "room_membership_purchase"
            )
        ))

        self.assertEqual(len(ledger),0)

    def refund_fixture(self):
        self.prepare_start()

        self.db.add(RoomFireState(
            room_id=self.rid,
            gift_progress=750,
            purple_rights=3,
        ))

        self.db.commit()

        response=self.api(
            "POST","/fire/start/purple",
            uid=self.owner,
        )

        self.assert_status(response,200)

        self.cid=response.json()["campaign_id"]

        self.assertEqual(self.rights(),2)

    def rights(self):
        self.db.expire_all()

        return self.db.get(
            RoomFireState,self.rid
        ).purple_rights

    def system_cancel(self):
        from app.room_fire_service import cancel_system_campaign

        result=cancel_system_campaign(
            self.db,self.cid,"INC-FIRE-001"
        )

        self.db.commit()
        return result

    def test_refund_system_once(self):
        self.refund_fixture()

        self.assertTrue(self.system_cancel())
        self.assertFalse(self.system_cancel())

        self.assertEqual(self.rights(),3)

        campaign=self.campaign()

        self.assertEqual(campaign.status,"closed")
        self.assertEqual(campaign.refunded_rights,1)
        self.assertEqual(
            campaign.close_reason,"system_incident"
        )
        self.assertEqual(
            campaign.refund_incident,"INC-FIRE-001"
        )

        self.assertEqual(
            self.db.get(
                RoomFireState,self.rid
            ).gift_progress,750
        )

    def test_refund_completed_denied(self):
        self.refund_fixture()

        campaign=self.campaign()
        campaign.arrived=30
        campaign.status="completed"
        campaign.next_dispatch_at=None
        self.db.commit()

        self.assertFalse(self.system_cancel())
        self.assertEqual(self.rights(),2)

    def test_refund_normal_no_credit(self):
        self.assertTrue(self.system_cancel())

        self.assertEqual(
            self.campaign().refunded_rights,0
        )

        self.assertIsNone(self.db.get(
            RoomFireState,self.rid
        ))

    def test_refund_revoked_staff_denied(self):
        self.refund_fixture()

        self.campaign().actor_id=self.uid
        self.db.commit()

        self.worker_tick()

        self.assertEqual(
            self.campaign().status,"closed"
        )
        self.assertEqual(
            self.campaign().close_reason,
            "eligibility_lost"
        )
        self.assertFalse(self.system_cancel())
        self.assertEqual(self.rights(),2)

    def test_refund_rollback(self):
        from app.room_fire_service import cancel_system_campaign

        self.refund_fixture()

        self.assertTrue(cancel_system_campaign(
            self.db,self.cid,"INC-ROLLBACK"
        ))

        self.db.rollback()

        self.assertEqual(self.rights(),2)
        self.assertEqual(
            self.campaign().status,"active"
        )

    def test_refund_concurrent(self):
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier
        from app.room_fire_service import cancel_system_campaign

        self.refund_fixture()

        barrier=Barrier(8)

        def cancel(_):
            with Session(self.engine) as db:
                barrier.wait(timeout=20)

                result=cancel_system_campaign(
                    db,self.cid,"INC-CONCURRENT"
                )

                db.commit()
                return result

        with ThreadPoolExecutor(max_workers=8) as pool:
            results=list(pool.map(cancel,range(8)))

        self.assertEqual(results.count(True),1)
        self.assertEqual(self.rights(),3)

    def test_refund_invalid_incident(self):
        from app.room_fire_service import cancel_system_campaign

        self.refund_fixture()

        with self.assertRaises(ValueError):
            cancel_system_campaign(
                self.db,self.cid,""
            )

        self.assertEqual(self.rights(),2)
        self.assertEqual(
            self.campaign().status,"active"
        )

    def assert_arrival_denied(self):
        self.assertFalse(record_arrival(
            self.db,self.rid,self.uid
        ))

        self.assertEqual(
            self.campaign().arrived,0
        )

    def test_arrival_new_block(self):
        self.answer()
        self.presence()

        self.db.add(UserBlock(
            blocker_id=self.owner,
            blocked_id=self.uid,
        ))
        self.db.commit()

        self.assert_arrival_denied()

    def test_arrival_new_room_ban(self):
        self.answer()
        self.presence()

        self.db.add(RoomBan(
            room_id=self.rid,
            user_id=self.uid,
            banned_by=self.owner,
        ))
        self.db.commit()

        self.assert_arrival_denied()

    def test_arrival_notifications_disabled(self):
        self.answer()
        self.presence()

        self.db.get(
            User,self.uid
        ).notifications_enabled=False

        self.db.commit()

        self.assert_arrival_denied()

    def test_arrival_revoked_staff(self):
        self.answer()
        self.presence()

        self.campaign().actor_id=self.candidate()
        self.db.commit()

        self.assert_arrival_denied()

    def test_dispatch_real_member_priority(self):
        campaign=self.campaign()
        campaign.kind="followers"
        campaign.target=0

        ids=[
            "a"+str(i).zfill(31)
            for i in range(6)
        ]

        member="f"*32

        for uid in ids+[member]:
            self.db.add(User(
                id=uid,
                public_id=uid,
                _nickname="PriorityTest",
                _avatar="X",
                is_active=True,
                notifications_enabled=True,
            ))

        self.db.flush()

        for uid in ids:
            self.db.add(RoomFollow(
                room_id=self.rid,
                user_id=uid,
            ))

        self.db.add(RoomPermanentMembership(
            room_id=self.rid,
            user_id=member,
            paid_lidya=0,
        ))

        self.db.commit()

        self.assertEqual(self.dispatch(),5)

        recipients=self.recipients()-{self.uid}

        self.assertIn(member,recipients)
        self.assertEqual(len(recipients),5)
        self.assertEqual(
            recipients-{member},set(ids[:4])
        )
