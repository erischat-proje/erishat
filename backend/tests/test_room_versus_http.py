"""Isolated HTTP route authorization regression."""

import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import httpx
from fastapi import FastAPI, Header, HTTPException

from app import room_versus_api as api
from app.db import get_db
from app.room_versus_policy import VersusError


class RoomVersusHTTPTests(unittest.IsolatedAsyncioTestCase):

    async def asyncSetUp(self):
        self.db = MagicMock()
        self.app = FastAPI()

        def auth(authorization: str = Header(default="")):
            if authorization != "Bearer test-token":
                raise HTTPException(401,"unauthorized")
            return SimpleNamespace(id="actor",is_active=True)

        self.app.include_router(api.register_auth(auth))

        self.app.dependency_overrides[get_db] = (
            lambda:self.db
        )

        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app),
            base_url="http://test",
        )

        self.headers={"Authorization":"Bearer test-token"}
        self.path="/v1/rooms/r1/versus"

        for p in (
            patch.object(api,"enabled",return_value=True),
            patch.object(
                api,"room_for",
                return_value=SimpleNamespace(id="r1")
            ),
        ):
            p.start()
            self.addCleanup(p.stop)

    async def asyncTearDown(self):
        await self.client.aclose()

    async def test_authentication_required(self):
        response=await self.client.get(self.path)

        self.assertEqual(response.status_code,401)

    async def test_disabled_feature(self):
        with patch.object(api,"enabled",return_value=False):
            response=await self.client.get(
                self.path,headers=self.headers
            )

        self.assertEqual(response.status_code,200)
        self.assertFalse(response.json()["enabled"])

    async def test_forged_score_rejected(self):
        response=await self.client.post(
            self.path+"/invite",
            headers=self.headers,
            json={
                "rival_room_id":"r2",
                "duration":180,
                "left_score":900000,
            },
        )

        self.assertEqual(response.status_code,422)

    async def test_unauthorized_invite_no_lock(self):
        with patch.object(
            api.v,"require_manager",
            side_effect=VersusError("versus_forbidden")
        ),patch.object(api,"lock_rooms") as lock:

            response=await self.client.post(
                self.path+"/invite",
                headers=self.headers,
                json={
                    "rival_room_id":"r2",
                    "duration":180,
                },
            )

        self.assertEqual(response.status_code,403)
        lock.assert_not_called()
        self.db.rollback.assert_called()

    async def test_cross_room_decision_no_lock(self):
        self.db.scalar.return_value=None

        with patch.object(
            api.v,"require_manager"
        ),patch.object(api.v,"locked_battle") as lock:

            response=await self.client.post(
                self.path+"/foreign-battle/decision",
                headers=self.headers,
                json={"accept":True},
            )

        self.assertEqual(response.status_code,403)
        lock.assert_not_called()
