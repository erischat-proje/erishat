"""Test real referral HTTP endpoints with concurrent PostgreSQL transactions."""
import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from backend.app import referral_routes as routes
from backend.app.admin_models import AdminRole, AdminAuditLog
from backend.app.db import Base, get_db
from backend.app.models import User
from backend.app.room_models import Room
from backend.app.referral_models import ReferralCode, CustomReferralReward, ReferralRedemption
from backend.app.system_data import LidyaLedger

from backend.app.referral_models import (
    ReferralAssignmentV15,
    ReferralAssignmentUseV15,
)
from backend.app.dealer_routes import (
    DealerInventory,
    DealerDesignation,
)



@pytest.fixture
def pg_api(monkeypatch):
    raw = os.environ.get('SECURITY_TEST_DATABASE_URL', '')
    if not raw:
        if os.environ.get('CUSTOM_REFERRAL_PG_CONFIRM') == 'YES':
            pytest.fail('CI PostgreSQL test URL missing')
        pytest.skip('Isolated PostgreSQL environment not configured')
    url = make_url(raw)
    assert url.drivername.startswith('postgresql')
    assert url.host in ('localhost', '127.0.0.1', '::1')
    assert url.database == 'lidyachat_security_test'
    assert os.environ.get('CUSTOM_REFERRAL_PG_CONFIRM') == 'YES'
    engine = create_engine(raw, pool_size=6, max_overflow=0)
    schema = 'customref_' + uuid.uuid4().hex[:12]
    created = False
    try:
        with engine.begin() as conn:
            conn.execute(text(f'CREATE SCHEMA "{schema}"'))
        created = True
        scoped = engine.execution_options(schema_translate_map={None: schema})
        Base.metadata.create_all(scoped, tables=[m.__table__ for m in (
            User, Room, AdminRole, AdminAuditLog, ReferralCode, CustomReferralReward,
            ReferralRedemption, LidyaLedger,
            ReferralAssignmentV15,
            ReferralAssignmentUseV15,
            DealerInventory, DealerDesignation)])
        with Session(scoped) as db:
            db.add_all([User(id=uid, public_id=str(9900000000+i), _nickname=uid,
                             lidya=0, is_active=True)
                        for i, uid in enumerate(('da','u1','u2','u3','u4'))])
            db.flush()
            db.add(AdminRole(user_id='da', role='DA'))
            db.commit()
        def test_db():
            with Session(scoped) as db:
                yield db
        def auth(db: Session = Depends(get_db), authorization: str = Header(default='')):
            if not authorization.startswith('Bearer '):
                raise HTTPException(401)
            user = db.get(User, authorization[7:])
            if not user:
                raise HTTPException(401)
            return user
        monkeypatch.setattr(routes, 'router', APIRouter(prefix='/v1'))
        routes.install_routes(auth)
        app = FastAPI()
        app.include_router(routes.router)
        app.dependency_overrides[get_db] = test_db
        yield app, scoped
    finally:
        if created:
            with engine.begin() as conn:
                conn.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        engine.dispose()


def headers(uid):
    return {'Authorization': 'Bearer '+uid}


def race(app, calls):
    barrier = Barrier(len(calls))
    def run(call):
        uid, path, payload = call
        with TestClient(app) as client:
            barrier.wait(timeout=15)
            response = client.post(path, headers=headers(uid), json=payload)
            return response.status_code
    with ThreadPoolExecutor(max_workers=len(calls)) as pool:
        futures = [pool.submit(run, c) for c in calls]
        return sorted(f.result(timeout=40) for f in futures)


def create(app, code, count):
    with TestClient(app) as client:
        res = client.post('/v1/admin/referrals', headers=headers('da'),
                          json=dict(kind='CUSTOM', code=code, reward=7500, max_uses=count))
    assert res.status_code == 200, res.text
    return res.json()['id']


@pytest.mark.parametrize('users,limit,expected', [
    (['u1','u1','u1','u1'], 4, [200,409,409,409]),
    (['u1','u2','u3','u4'], 2, [200,200,409,409]),
])
def test_concurrent_redemption(pg_api, users, limit, expected):
    app, engine = pg_api
    code_id = create(app, 'VUSAL75', limit)
    assert race(app, [(uid, '/v1/referrals/redeem', {'code':'VUSAL75'})
                      for uid in users]) == expected
    wins = expected.count(200)
    with Session(engine) as db:
        code = db.get(ReferralCode, code_id)
        rows = db.scalars(select(ReferralRedemption).where(ReferralRedemption.code_id==code_id)).all()
        assert code.uses == wins == len(rows)
        assert code.active == (wins < limit)
        assert len({r.user_id for r in rows}) == wins
        assert all(r.amount == 7500 for r in rows)
        balances = {u.id:u.lidya for u in db.scalars(select(User))}
        assert sum(balances.values()) == wins*7500
        assert all(balances[r.user_id] == 7500 for r in rows)
        ledger = db.scalars(select(LidyaLedger).where(LidyaLedger.operation=='referral_reward')).all()
        assert len(ledger) == wins and sum(r.delta for r in ledger) == wins*7500


def test_duplicate_code_race(pg_api):
    app, engine = pg_api
    payload = dict(kind='CUSTOM', code='VUSAL75', reward=7500, max_uses=2)
    calls = [('da','/v1/admin/referrals', dict(payload, code=c)) for c in ('VUSAL75','vusal75')]
    assert race(app, calls) == [200,409]
    with Session(engine) as db:
        codes = db.scalars(select(ReferralCode)).all()
        assert len(codes) == 1 and codes[0].code == 'VUSAL75'
        assert db.get(CustomReferralReward, codes[0].id).amount == 7500
        assert len(db.scalars(select(AdminAuditLog).where(AdminAuditLog.action=='referral_create')).all()) == 1


def test_widen_existing_referral_column_and_unicode_roundtrip(pg_api):
    from backend.app.referral_models import widen_referral_code_column
    app,engine=pg_api
    schema=engine.get_execution_options()['schema_translate_map'][None]
    with engine.begin() as conn:
        conn.execute(text(f'SET LOCAL search_path TO "{schema}"'))
        conn.execute(text('ALTER TABLE referral_codes ALTER COLUMN code TYPE VARCHAR(48)'))
    legacy_id=create(app,'VUSAL75',1)
    with engine.begin() as conn:
        conn.execute(text(f'SET LOCAL search_path TO "{schema}"'))
        widen_referral_code_column(conn)
        widen_referral_code_column(conn)
    code='👑'*256
    cid=create(app,code,2)
    with TestClient(app) as client:
        assert client.post('/v1/referrals/redeem',headers=headers('u1'),json={'code':'vusal75'}).status_code==200
        result=client.post('/v1/referrals/redeem',headers=headers('u1'),json={'code':code})
        assert result.status_code==200,result.text
        assert result.json()['amount']==7500
        assert client.patch(f'/v1/admin/referrals/{cid}/state',headers=headers('da'),json={'active':False}).status_code==200
        assert client.delete(f'/v1/admin/referrals/{cid}',headers=headers('da')).status_code==200
    with Session(engine) as db:
        assert db.get(ReferralCode,legacy_id).code=='VUSAL75'
        assert db.get(ReferralCode,cid).code==code
        assert db.get(ReferralCode,cid).uses==1



def test_assignment_race_v15(pg_api):
    app, engine = pg_api

    cid = create(app, "LIDYA-V15", 20)

    with Session(engine) as db:
        db.add_all([
            DealerInventory(user_id="u1", stock=50000),
            DealerInventory(user_id="u2", stock=50000)
        ])
        db.add(DealerDesignation(
            user_id="u2", kind="support"
        ))
        db.commit()

        candidates = [
            (db.get(User,"u1").public_id,"dealer"),
            (db.get(User,"u2").public_id,"support")
        ]

    barrier = Barrier(2)

    path = f"/v1/admin/referrals/{cid}/assignment"

    def assign(candidate):
        public_id, kind = candidate

        with TestClient(app) as client:
            barrier.wait(timeout=15)

            response = client.put(
                path,
                headers=headers("da"),
                json={
                    "public_id": public_id,
                    "owner_kind": kind,
                    "expected_assignment_id": None
                }
            )

            return response.status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = [pool.submit(assign, c) for c in candidates]
        results = sorted(
            job.result(timeout=40) for job in jobs
        )

    assert results == [200,409]

    with Session(engine) as db:
        assignments = db.scalars(
            select(ReferralAssignmentV15)
        ).all()

        assert len(assignments) == 1

        owner = assignments[0].owner_id
        assignment_id = assignments[0].id

    results = race(app, [
        ("u3","/v1/referrals/redeem",{"code":"LIDYA-V15"}),
        ("u3","/v1/referrals/redeem",{"code":"LIDYA-V15"}),
        ("u4","/v1/referrals/redeem",{"code":"LIDYA-V15"})
    ])

    assert results == [200,200,409]

    with Session(engine) as db:
        links = db.scalars(
            select(ReferralAssignmentUseV15)
        ).all()

        assert len(links) == 2

        assert {
            row.assignment_id for row in links
        } == {assignment_id}

        assert db.get(ReferralCode,cid).uses == 2

        assert db.get(User,"u3").lidya == 7500
        assert db.get(User,"u4").lidya == 7500

        for uid in ("u1","u2"):
            assert db.get(
                DealerInventory,uid
            ).stock == 50000

        ledger = db.scalars(
            select(LidyaLedger).where(
                LidyaLedger.operation=="referral_reward"
            )
        ).all()

        assert len(ledger) == 2
        assert sum(row.delta for row in ledger) == 15000

    with TestClient(app) as client:
        url = f"/v1/referrals/assigned/me/{cid}/uses"

        other = "u1" if owner=="u2" else "u2"

        response = client.get(
            url, headers=headers(owner)
        )

        assert response.status_code == 200, response.text
        assert len(response.json()["items"]) == 2

        assert client.get(
            url, headers=headers(other)
        ).status_code == 404



def test_reassignment_redemption_race_v15(pg_api):
    app, engine = pg_api

    cid = create(app, "RACE-V15", 20)

    with Session(engine) as db:
        db.add_all([
            DealerInventory(
                user_id="u1", stock=50000
            ),
            DealerInventory(
                user_id="u2", stock=50000
            )
        ])

        db.add(DealerDesignation(
            user_id="u2", kind="support"
        ))

        db.commit()

        first_public_id = db.get(User,"u1").public_id
        second_public_id = db.get(User,"u2").public_id

    path = f"/v1/admin/referrals/{cid}/assignment"

    with TestClient(app) as client:
        result = client.put(
            path,
            headers=headers("da"),
            json={
                "public_id":first_public_id,
                "owner_kind":"dealer",
                "expected_assignment_id":None
            }
        )

        assert result.status_code == 200, result.text

        first = result.json()["assignment"]["assignment_id"]

    barrier = Barrier(2)

    def reassign():
        with TestClient(app) as client:
            barrier.wait(timeout=15)

            response = client.put(
                path,
                headers=headers("da"),
                json={
                    "public_id":second_public_id,
                    "owner_kind":"support",
                    "expected_assignment_id":first
                }
            )

            assert response.status_code == 200, response.text

            return response.json()["assignment"]["assignment_id"]

    def redeem():
        with TestClient(app) as client:
            barrier.wait(timeout=15)

            response = client.post(
                "/v1/referrals/redeem",
                headers=headers("u3"),
                json={"code":"RACE-V15"}
            )

            assert response.status_code == 200, response.text

    with ThreadPoolExecutor(max_workers=2) as pool:
        assignment_job = pool.submit(reassign)
        redemption_job = pool.submit(redeem)

        second = assignment_job.result(timeout=40)
        redemption_job.result(timeout=40)

    assert first != second

    with Session(engine) as db:
        links = db.scalars(
            select(ReferralAssignmentUseV15)
        ).all()

        assert len(links) == 1

        assert links[0].assignment_id in {
            first,second
        }

        assert db.get(ReferralCode,cid).uses == 1

        assert db.get(User,"u3").lidya == 7500

        assert db.get(
            DealerInventory,"u1"
        ).stock == 50000

        assert db.get(
            DealerInventory,"u2"
        ).stock == 50000

        old = db.get(ReferralAssignmentV15,first)
        new = db.get(ReferralAssignmentV15,second)

        assert old.closed_at is not None
        assert new.closed_at is None

        attributed = links[0].assignment_id

    url = f"/v1/referrals/assigned/me/{cid}/uses"

    with TestClient(app) as client:
        old = client.get(url,headers=headers("u1"))
        new = client.get(url,headers=headers("u2"))

        assert old.status_code == 200,old.text
        assert new.status_code == 200,new.text

        old_items = old.json()["items"]
        new_items = new.json()["items"]

        assert len(old_items)+len(new_items) == 1

        assert len(old_items) == int(attributed==first)
        assert len(new_items) == int(attributed==second)
