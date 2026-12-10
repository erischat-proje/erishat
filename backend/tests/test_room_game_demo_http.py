"""HTTP route security with isolated SQLite and fixture authentication."""

import os
import sys
import unittest

from pathlib import Path
from types import SimpleNamespace

os.environ["DATABASE_URL"]="sqlite:///:memory:"

sys.path.insert(
    0,str(Path(__file__).resolve().parents[1])
)

from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from sqlalchemy import (
    create_engine,select,insert,update
)
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.models import User
from app.admin_models import AdminRole
from app.db import get_db

from app.room_game_demo_api import (
    register_auth,store
)


BASE="/v1/admin/game-demo"


class DemoHTTPTests(unittest.TestCase):

    def setUp(self):

        self.engine=create_engine(
            "sqlite://",
            connect_args={
                "check_same_thread":False
            },
            poolclass=StaticPool
        )

        users=User.__table__
        roles=AdminRole.__table__

        users.create(self.engine)
        roles.create(self.engine)

        self.roles=roles

        with self.engine.begin() as conn:

            for uid,role in [
                ("da1","DA"),
                ("da2","DA"),
                ("sa","SA"),
                ("ua","UA"),
                ("fa","FA"),
                ("normal",None)
            ]:

                conn.execute(
                    insert(users).values(
                        id=uid,
                        public_id=uid,
                        nickname=uid,
                        avatar="test",
                        is_active=True,
                        lidya=123456
                    )
                )

                if role:
                    conn.execute(
                        insert(roles).values(
                            user_id=uid,
                            role=role,
                            ghost_mode=False
                        )
                    )

        def db():
            with Session(self.engine) as session:
                yield session

        def auth(
            authorization:str|None=Header(default=None)
        ):

            if not authorization:
                raise HTTPException(401)

            uid=authorization.removeprefix("Bearer ")

            if uid not in (
                "da1","da2","sa",
                "ua","fa","normal"
            ):
                raise HTTPException(401)

            return SimpleNamespace(
                id=uid,is_active=True
            )

        app=FastAPI()

        app.include_router(register_auth(auth))

        app.dependency_overrides[get_db]=db

        self.client=TestClient(app)

        with store.lock:
            store.sessions.clear()

    def tearDown(self):
        self.client.close()
        self.engine.dispose()

        with store.lock:
            store.sessions.clear()

    def headers(self,uid="da1"):
        return {"Authorization":"Bearer "+uid}

    def create(self,game="ludo",uid="da1"):
        r=self.client.post(
            BASE+"/sessions",
            headers=self.headers(uid),
            json={"game":game}
        )

        self.assertEqual(
            r.status_code,200,r.text
        )

        return r.json()

    def test_no_authentication(self):
        r=self.client.get(BASE+"/catalog")
        self.assertEqual(r.status_code,401)

    def test_all_lower_roles_denied(self):

        v=self.create()
        path=BASE+"/sessions/"+v["demo_id"]

        for uid in ("sa","ua","fa","normal"):

            headers=self.headers(uid)

            requests=[
                ("GET",BASE+"/catalog",None),
                ("POST",BASE+"/sessions",{
                    "game":"uno"
                }),
                ("GET",path,None),
                ("POST",path+"/action",{
                    "action":"roll","version":1
                }),
                ("POST",path+"/bots",{
                    "version":1
                }),
                ("DELETE",path,None)
            ]

            for method,url,body in requests:

                r=self.client.request(
                    method,url,
                    headers=headers,
                    json=body
                )

                self.assertEqual(
                    r.status_code,403,
                    (uid,method,url,r.text)
                )

    def test_da_catalog(self):

        r=self.client.get(
            BASE+"/catalog",
            headers=self.headers()
        )

        self.assertEqual(r.status_code,200)
        self.assertEqual(
            r.headers["cache-control"],"no-store"
        )

        self.assertFalse(r.json()["real_currency"])

    def test_cross_account_denied(self):

        v=self.create()
        path=BASE+"/sessions/"+v["demo_id"]

        for method,suffix,body in [
            ("GET","",None),
            ("POST","/action",{
                "action":"roll",
                "version":v["state"]["version"]
            }),
            ("POST","/bots",{
                "version":v["state"]["version"]
            }),
            ("DELETE","",None)
        ]:

            r=self.client.request(
                method,path+suffix,
                headers=self.headers("da2"),
                json=body
            )

            self.assertEqual(
                r.status_code,404,r.text
            )

    def test_role_revocation(self):

        v=self.create()

        with self.engine.begin() as conn:
            conn.execute(
                update(self.roles)
                .where(self.roles.c.user_id=="da1")
                .values(role="SA")
            )

        r=self.client.get(
            BASE+"/sessions/"+v["demo_id"],
            headers=self.headers()
        )

        self.assertEqual(r.status_code,403)
        self.assertNotIn("da1",store.sessions)

    def test_wallet_unchanged(self):

        v=self.create()
        path=BASE+"/sessions/"+v["demo_id"]

        r=self.client.post(
            path+"/action",
            headers=self.headers(),
            json={
                "action":"roll",
                "version":v["state"]["version"]
            }
        )

        self.assertEqual(
            r.status_code,200,r.text
        )

        self.assertEqual(r.json()["balance"],0)

        with self.engine.connect() as conn:
            values=conn.execute(
                select(User.__table__.c.lidya)
            ).scalars().all()

        self.assertEqual(
            values,[123456]*6
        )

    def test_financial_payload_rejected(self):

        r=self.client.post(
            BASE+"/sessions",
            headers=self.headers(),
            json={
                "game":"uno",
                "stake":300
            }
        )

        self.assertEqual(r.status_code,422)

    def test_invalid_scenario_rejected(self):

        r=self.client.post(
            BASE+"/sessions",
            headers=self.headers(),
            json={
                "game":"uno",
                "scenario":"ludo_finish"
            }
        )

        self.assertEqual(r.status_code,400)

    def test_stale_version(self):

        v=self.create()

        r=self.client.post(
            BASE+"/sessions/"+v["demo_id"]+"/action",
            headers=self.headers(),
            json={
                "action":"roll",
                "version":v["state"]["version"]-1
            }
        )

        self.assertEqual(r.status_code,409)


if __name__=="__main__":
    unittest.main(verbosity=2)
