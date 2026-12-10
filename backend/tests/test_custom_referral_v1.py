from fastapi import HTTPException
import pytest
from backend.app.referral_routes import NewCode, CodeState, reward_amount
from types import SimpleNamespace
from pydantic import ValidationError


def test_custom_request():
    p=NewCode(kind='CUSTOM', code='VUSAL75', reward=7500, max_uses=75, active=False)
    assert p.reward==7500 and p.active is False


@pytest.mark.parametrize('value',[0,-1,1000001,1.5,True,'7500'])
def test_invalid_reward(value):
    with pytest.raises(ValidationError):
        NewCode(kind='CUSTOM',code='VUSAL75',reward=value,max_uses=75)


def test_legacy_and_custom_rewards():
    class DB:
        def get(self, model, id):
            return SimpleNamespace(amount=7500) if id==1 else None
    db=DB()
    for kind,expected in [('USER',2500),('TANIDIK',12500),('CUSTOM',7500)]:
        assert reward_amount(db,SimpleNamespace(kind=kind,id=1))==expected
    with pytest.raises(HTTPException):
        reward_amount(db,SimpleNamespace(kind='CUSTOM',id=2))
    with pytest.raises(HTTPException):
        reward_amount(db,SimpleNamespace(kind='UNKNOWN',id=1))


def test_strict_activation():
    with pytest.raises(ValidationError):
        CodeState(active='false')


from fastapi import FastAPI, APIRouter, Depends, Header
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from backend.app import referral_routes as routes
from backend.app.db import Base, get_db
from backend.app.models import User
from backend.app.admin_models import AdminRole, AdminAuditLog
from backend.app.referral_models import ReferralCode, CustomReferralReward, ReferralRedemption
from backend.tests.test_nobility_online_api_v13 import setup

from backend.app.referral_models import (
    ReferralAssignmentV15,
    ReferralAssignmentUseV15,
)
from backend.app.dealer_routes import (
    DealerInventory,
    DealerDesignation,
)



@pytest.fixture
def api(setup, monkeypatch):
    _, engine=setup
    Base.metadata.create_all(engine, tables=[m.__table__ for m in
        (
            AdminAuditLog, ReferralCode,
            CustomReferralReward, ReferralRedemption,
            ReferralAssignmentV15,
            ReferralAssignmentUseV15,
            DealerInventory, DealerDesignation,
        )])
    with Session(engine) as db:
        db.add(AdminRole(user_id='owner', role='DA'))
        db.commit()
    def dependency():
        with Session(engine) as db:
            yield db
    def auth(db: Session=Depends(get_db), authorization: str=Header(default='')):
        if not authorization.startswith('Bearer '): raise HTTPException(401)
        user=db.get(User,authorization[7:])
        if not user: raise HTTPException(401)
        return user
    monkeypatch.setattr(routes,'router',APIRouter(prefix='/v1'))
    routes.install_routes(auth)
    app=FastAPI(); app.include_router(routes.router)
    app.dependency_overrides[get_db]=dependency
    with TestClient(app) as client:
        yield client,engine


def test_custom_lifecycle(api):
    client,engine=api
    da={'Authorization':'Bearer owner'}
    normal={'Authorization':'Bearer normal'}
    other={'Authorization':'Bearer outsider'}
    path='/v1/admin/referrals'
    payload=dict(kind='CUSTOM',code='vusal75',reward=7500,max_uses=2,active=False)
    assert client.post(path,json=payload,headers=normal).status_code==403
    assert client.post(path,json=payload).status_code==401
    response=client.post(path,json=payload,headers=da)
    assert response.status_code==200,response.text
    row=response.json(); assert row['code']=='VUSAL75' and not row['active']
    assert client.post(path,json={**payload,'code':'VUSAL75'},headers=da).status_code==409
    redeem='/v1/referrals/redeem'; state=path+'/'+str(row['id'])+'/state'
    assert client.post(redeem,json={'code':'VUSAL75'},headers=normal).status_code==409
    assert client.patch(state,json={'active':True},headers=normal).status_code==403
    assert client.patch(state,json={'active':True},headers=da).status_code==200
    with Session(engine) as db: before=db.get(User,'normal').lidya
    result=client.post(redeem,json={'code':'vusal75'},headers=normal)
    assert result.status_code==200,result.text
    assert result.json()['amount']==7500 and result.json()['balance']==before+7500
    assert client.post(redeem,json={'code':'VUSAL75'},headers=normal).status_code==409
    assert client.patch(state,json={'active':False},headers=da).status_code==200
    assert client.post(redeem,json={'code':'VUSAL75'},headers=other).status_code==409
    assert client.patch(state,json={'active':True},headers=da).status_code==200
    assert client.post(redeem,json={'code':'VUSAL75'},headers=other).status_code==200
    assert client.patch(state,json={'active':True},headers=da).status_code==409
    rows=client.get(path,headers=da).json()
    saved=next(r for r in rows if r['id']==row['id'])
    assert saved['uses']==2 and saved['remaining']==0 and not saved['active']
    with Session(engine) as db:
        assert db.get(User,'normal').lidya==before+7500
        assert db.query(ReferralRedemption).filter_by(code_id=row['id']).count()==2


def test_budget_and_legacy(api):
    client,_=api; da={'Authorization':'Bearer owner'}; path='/v1/admin/referrals'
    for code,reward,uses in [('   ',100,1),('TOOBIG',1000000,101)]:
        assert client.post(path,headers=da,json=dict(kind='CUSTOM',code=code,reward=reward,max_uses=uses)).status_code==422
    for kind,reward in [('USER',2500),('TANIDIK',12500)]:
        res=client.post(path,headers=da,json=dict(kind=kind,max_uses=1))
        assert res.status_code==200,res.text
        assert res.json()['reward']==reward
        assert client.post('/v1/referrals/redeem',headers={'Authorization':'Bearer normal'},json={'code':res.json()['code']}).json()['amount']==reward


@pytest.mark.parametrize('code', ['A', '58', 'SELÇUK58', 'ÇağrıŞahin', 'LİDYA-2026!', '★KRAL★', 'Lidya Chat 58', '👑VIP🔥', '👩‍👩‍👧‍👦', '<TEST>&%_', '中'*256, '👑'*256])
def test_freeform_referral_roundtrip(api, code):
    from backend.app.referral_routes import normalize_referral_code
    client,engine=api
    da={'Authorization':'Bearer owner'}
    normal={'Authorization':'Bearer normal'}
    path='/v1/admin/referrals'
    data=dict(kind='CUSTOM',code=code,reward=15000,max_uses=1)
    r=client.post(path,json=data,headers=da)
    assert r.status_code==200,r.text
    assert r.json()['code']==normalize_referral_code(code)
    assert client.post(path,json=data,headers=da).status_code==409
    result=client.post('/v1/referrals/redeem',json={'code':code},headers=normal)
    assert result.status_code==200,result.text
    assert result.json()['amount']==15000
    assert client.post('/v1/referrals/redeem',json={'code':code},headers=normal).status_code==409

@pytest.mark.parametrize('code', ['', '   ', 'A'*257, 'A\x00B', 'A\nB', 'A\u202eB', '\u200d'])
def test_freeform_invalid_codes(api, code):
    client,_=api
    r=client.post('/v1/admin/referrals',headers={'Authorization':'Bearer owner'},json=dict(kind='CUSTOM',code=code,reward=1,max_uses=1))
    assert r.status_code==422,r.text



# REFERRAL_ASSIGNMENT_SECURITY_V15

def prepare_dealers_v15(engine):
    with Session(engine) as db:
        for uid in (
            "knight", "knight2",
            "king", "inactive", "offline"
        ):
            db.add(DealerInventory(
                user_id=uid,
                active=uid != "offline",
                stock=50000
            ))

        db.add(DealerDesignation(
            user_id="knight2",
            kind="support"
        ))

        db.add(DealerDesignation(
            user_id="king",
            kind="coin"
        ))

        db.commit()

        return {
            uid: db.get(User, uid).public_id
            for uid in (
                "knight", "knight2", "king",
                "normal", "inactive", "offline",
                "outsider", "count", "duke"
            )
        }


def auth_v15(uid):
    return {"Authorization": "Bearer "+uid}


def create_code_v15(client, code="LIDYA-V15"):
    response = client.post(
        "/v1/admin/referrals",
        headers=auth_v15("owner"),
        json={
            "kind": "CUSTOM",
            "code": code,
            "reward": 7500,
            "max_uses": 20
        }
    )

    assert response.status_code == 200, response.text

    return response.json()["id"]


def assign_v15(client, cid, public_id, kind, expected):
    return client.put(
        f"/v1/admin/referrals/{cid}/assignment",
        headers=auth_v15("owner"),
        json={
            "public_id": public_id,
            "owner_kind": kind,
            "expected_assignment_id": expected
        }
    )


def redeem_v15(client, uid):
    return client.post(
        "/v1/referrals/redeem",
        headers=auth_v15(uid),
        json={"code":"LIDYA-V15"}
    )


def test_assignment_lifecycle_v15(api):
    client, engine = api

    ids = prepare_dealers_v15(engine)
    cid = create_code_v15(client)

    path = f"/v1/admin/referrals/{cid}/assignment"
    mine = "/v1/referrals/assigned/me"
    uses = f"{mine}/{cid}/uses"

    assert client.get(
        path, headers=auth_v15("owner")
    ).json()["assignment"] is None

    # Pre-assignment redemptions must never be
    # attributed to a newly appointed dealer.

    assert redeem_v15(client, "normal").status_code == 200

    result = assign_v15(
        client, cid, ids["knight"], "dealer", None
    )

    assert result.status_code == 200, result.text

    first = result.json()["assignment"]["assignment_id"]

    data = client.get(
        mine, headers=auth_v15("knight")
    )

    assert data.status_code == 200, data.text
    assert data.headers["cache-control"] == "no-store"

    row = data.json()["items"][0]

    assert row["assigned"] is True
    assert row["counts"]["total"] == 0

    # Duplicate assignment is idempotent.

    same = assign_v15(
        client, cid, ids["knight"], "dealer", first
    )

    assert same.status_code == 200
    assert same.json()["assignment"]["assignment_id"] == first

    assert redeem_v15(client, "outsider").status_code == 200
    assert redeem_v15(client, "outsider").status_code == 409

    data = client.get(
        mine, headers=auth_v15("knight")
    ).json()["items"][0]

    assert data["counts"] == {
        "total": 1,
        "today": 1,
        "week": 1,
        "month": 1
    }

    history = client.get(
        uses, headers=auth_v15("knight")
    ).json()["items"]

    assert len(history) == 1
    assert history[0]["public_id"] == ids["outsider"]
    assert "nickname" in history[0]
    assert "used_at" in history[0]

    assert set(history[0]) == {
        "id", "public_id", "nickname", "used_at"
    }

    assert client.get(
        uses+"?q="+ids["outsider"],
        headers=auth_v15("knight")
    ).json()["items"] == history

    assert client.get(
        uses+"?q=UNMATCHED-USER",
        headers=auth_v15("knight")
    ).json()["items"] == []

    for period in ("today", "week", "month", "all"):
        result = client.get(
            uses+"?period="+period,
            headers=auth_v15("knight")
        )
        assert result.status_code == 200
        assert len(result.json()["items"]) == 1

    # Another active dealer cannot inspect this code.

    assert client.get(
        mine, headers=auth_v15("knight2")
    ).json()["items"] == []

    assert client.get(
        uses, headers=auth_v15("knight2")
    ).status_code == 404

    # Replace owner and retain historical isolation.

    changed = assign_v15(
        client, cid, ids["knight2"], "support", first
    )

    assert changed.status_code == 200, changed.text

    second = changed.json()["assignment"]["assignment_id"]

    assert first != second

    assert assign_v15(
        client, cid, ids["knight"], "dealer", first
    ).status_code == 409

    assert redeem_v15(client, "count").status_code == 200

    old = client.get(
        mine, headers=auth_v15("knight")
    ).json()["items"][0]

    assert old["state"] == "historical"
    assert old["active"] is False
    assert old["counts"]["total"] == 1

    new = client.get(
        mine, headers=auth_v15("knight2")
    ).json()["items"][0]

    assert new["assigned"] is True
    assert new["counts"]["total"] == 1

    assert client.get(
        uses, headers=auth_v15("knight")
    ).json()["items"][0]["public_id"] == ids["outsider"]

    assert client.get(
        uses, headers=auth_v15("knight2")
    ).json()["items"][0]["public_id"] == ids["count"]

    # Unassign and preserve history.

    result = assign_v15(
        client, cid, None, None, second
    )

    assert result.status_code == 200
    assert result.json()["assignment"] is None

    assert redeem_v15(client, "duke").status_code == 200

    with Session(engine) as db:
        assert db.get(ReferralCode, cid).uses == 4

        assert db.query(
            ReferralAssignmentV15
        ).count() == 2

        assert db.query(
            ReferralAssignmentUseV15
        ).count() == 2

        for uid in ("knight", "knight2"):
            assert db.get(
                DealerInventory, uid
            ).stock == 50000

        inventory = db.get(
            DealerInventory, "knight"
        )
        inventory.active = False

        db.commit()

    assert client.get(
        mine, headers=auth_v15("knight")
    ).status_code == 403

    assert client.get(
        uses, headers=auth_v15("knight")
    ).status_code == 403


def test_assignment_permissions_v15(api):
    client, engine = api

    ids = prepare_dealers_v15(engine)

    cid = create_code_v15(client)

    path = f"/v1/admin/referrals/{cid}/assignment"

    mine = "/v1/referrals/assigned/me"

    payload = {
        "public_id": ids["knight"],
        "owner_kind": "dealer",
        "expected_assignment_id": None
    }

    assert client.get(path).status_code == 401
    assert client.put(path, json=payload).status_code == 401
    assert client.get(mine).status_code == 401

    for uid in (
        "normal", "knight", "knight2", "king"
    ):

        assert client.get(
            path, headers=auth_v15(uid)
        ).status_code == 403

        assert client.put(
            path,
            headers=auth_v15(uid),
            json=payload
        ).status_code == 403

    for uid in (
        "normal", "king", "inactive", "offline"
    ):

        assert client.get(
            mine, headers=auth_v15(uid)
        ).status_code == 403

        result = assign_v15(
            client, cid, ids[uid], "dealer", None
        )

        assert result.status_code in (403,404), result.text

    assert assign_v15(
        client, cid, ids["knight"], "support", None
    ).status_code == 409

    assert assign_v15(
        client, cid, None, "dealer", None
    ).status_code == 422

    standard = client.post(
        "/v1/admin/referrals",
        headers=auth_v15("owner"),
        json={"kind":"USER", "max_uses":5}
    ).json()["id"]

    assert assign_v15(
        client, standard,
        ids["knight"], "dealer", None
    ).status_code == 409


def test_assignment_pagination_v15(api):
    client, engine = api

    ids = prepare_dealers_v15(engine)

    cid = create_code_v15(client)

    result = assign_v15(
        client, cid, ids["knight"], "dealer", None
    )

    assert result.status_code == 200

    for uid in ("normal", "outsider", "count"):
        assert redeem_v15(client, uid).status_code == 200

    url = f"/v1/referrals/assigned/me/{cid}/uses"
    headers = auth_v15("knight")

    found = []
    before = None

    for _ in range(3):
        params = {"limit":1}

        if before is not None:
            params["before"] = before

        response = client.get(
            url, headers=headers, params=params
        )

        assert response.status_code == 200, response.text

        data = response.json()

        assert len(data["items"]) == 1

        found.append(data["items"][0]["id"])

        before = data["next_before"]

    assert before is None
    assert len(set(found)) == 3
    assert found == sorted(found, reverse=True)

    assert client.get(
        url+"?limit=51", headers=headers
    ).status_code == 422

    assert client.get(
        url+"?period=invalid", headers=headers
    ).status_code == 422
