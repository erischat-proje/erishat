from datetime import timedelta
from uuid import uuid4

import pytest

from fastapi import (
    FastAPI, Depends, Header,
    HTTPException,
)

from fastapi.testclient import TestClient

from sqlalchemy import (
    create_engine, select, func,
    MetaData, Integer,
)

from sqlalchemy.orm import Session

from backend.app.models import User
from backend.app.admin_models import AdminRole
from backend.app.system_data import LidyaLedger

from backend.app import welcome_wheel as w
from backend.app import welcome_wheel_paid as p

from backend.tests.test_welcome_wheel_paid_v42 import NOW


BASE = "/v1/welcome-wheel/paid"

STATUS = BASE + "/status"
COLLECTIONS = BASE + "/collections"
HISTORY = BASE + "/history"
SPIN = BASE + "/spin"

OLD_STATUS = "/v1/welcome-wheel/status"
OLD_SPIN = "/v1/welcome-wheel/spin"


@pytest.fixture
def api(tmp_path, monkeypatch):

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_ENABLED",
        "true",
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_PAID_ENABLED",
        "true",
    )

    monkeypatch.setattr(
        w, "now_utc", lambda: NOW
    )

    engine = create_engine(
        "sqlite:///" + str(
            tmp_path / "wheel-test.db"
        ),
        connect_args={
            "check_same_thread": False
        },
    )

    for model in (
        User, AdminRole,
        w.WheelConfig, w.WheelAudit,
        w.WheelAward, p.PaidWheelSpin,
    ):
        model.__table__.create(engine)

    metadata = MetaData()

    User.__table__.to_metadata(metadata)

    ledger = LidyaLedger.__table__.to_metadata(
        metadata
    )

    ledger.c.id.type = Integer()

    ledger.create(engine)

    ids = {}

    with Session(engine) as db:

        for role,gender,balance in (
            ("male","male",10000000),
            ("female","female",10000000),
            ("other","male",10000000),
            ("poor","male",49999),
            ("staff","male",10000000),
        ):
            uid = uuid4().hex

            ids[role] = uid

            db.execute(
                User.__table__.insert().values(
                    id=uid,
                    public_id=str(
                        uuid4().int % 9000000000
                        + 1000000000
                    ),
                    nickname="V4 HTTP Test",
                    gender=gender,
                    is_active=True,
                    profile_completed=True,
                    created_at=(
                        NOW-timedelta(days=100)
                    ),
                    lidya=balance,
                    lidya_gem=7,
                )
            )

            if role == "staff":
                db.add(AdminRole(
                    user_id=uid,role="DA"
                ))

        config = w.Settings(
            mode="manual",
            manual_male="male_dragon",
            manual_female="female_phoenix",
            premium_rewards=True,
        )

        db.add(w.WheelConfig(
            id=1,
            revision=1,
            payload=config.model_dump(
                mode="json"
            ),
        ))

        db.commit()

    def local_db():
        with Session(engine) as db:
            yield db

    def test_auth(
        authorization: str | None = Header(
            default=None
        ),
        db=Depends(w.get_db),
    ):
        tokens = {
            "Bearer test-"+role:uid
            for role,uid in ids.items()
        }

        uid = tokens.get(authorization)

        user = db.get(
            User,uid
        ) if uid else None

        if not user or not user.is_active:
            raise HTTPException(401)

        return user

    app = FastAPI()

    app.dependency_overrides[
        w.get_db
    ] = local_db

    app.include_router(
        p.register_auth(test_auth)
    )

    from backend.app import welcome_wheel_paid_admin

    app.include_router(
        welcome_wheel_paid_admin.register_auth(test_auth)
    )


    app.include_router(
        w.register_auth(test_auth)
    )

    with TestClient(app) as client:
        yield client,engine,ids,ledger

    engine.dispose()


def auth(role):
    return {
        "Authorization":
            "Bearer test-"+role
    }


def status(client,role):
    response = client.get(
        STATUS,headers=auth(role)
    )

    assert response.status_code==200

    return response.json()


def payload(client,role):
    data = status(client,role)

    return {
        "request_id":str(uuid4()),
        "wheel":data["wheel"],
        "week_id":data["week_id"],
        "revision":data["revision"],
        "expected_spins":data["owned_count"],
        "expected_price":data["current_price"],
    }


def spin(client,role,data=None):
    response = client.post(
        SPIN,
        headers=auth(role),
        json=data or payload(client,role),
    )

    assert response.status_code==200

    return response.json()


@pytest.mark.parametrize("method,path",[
    ("GET",STATUS),
    ("GET",COLLECTIONS),
    ("GET",HISTORY),
    ("POST",SPIN),
])
def test_authentication_required(api,method,path):
    client,_,_,_ = api

    response = client.request(
        method,path
    )

    assert response.status_code==401


@pytest.mark.parametrize("role,wheel",[
    ("male","male_dragon"),
    ("female","female_phoenix"),
])
def test_paid_status(api,role,wheel):
    client,_,_,_ = api

    data = status(client,role)

    assert data["available"]
    assert data["can_spin"]
    assert data["paid"]
    assert data["wheel"]==wheel
    assert data["current_price"]==50000
    assert data["next_price"]==100000
    assert data["free_spins"]==0
    assert len(data["slots"])==8

    assert all(
        item["permanent"]
        for item in data["slots"]
    )


@pytest.mark.parametrize("role",[
    "male","female"
])
def test_five_gender_collections(api,role):
    client,_,_,_ = api

    response = client.get(
        COLLECTIONS,headers=auth(role)
    )

    assert response.status_code==200

    data = response.json()

    assert data["collection_count"]==5
    assert data["total_rewards"]==25

    assert all(
        c["gender"]==role
        for c in data["collections"]
    )


def test_paid_spin_updates_status(api):
    client,_,_,_ = api

    result = spin(client,"male")

    assert result["charged_lidya"]==50000

    data = status(client,"male")

    assert data["owned_count"]==1
    assert data["current_price"]==100000
    assert data["last_paid"]==50000
    assert data["total_spent"]==50000
    assert data["balance"]==9950000


def test_won_slots_locked(api):
    client,_,_,_ = api

    result = spin(client,"male")

    key = result["award"]["asset_key"]

    data = status(client,"male")

    assert len(data["slots"])==8

    owned = [
        slot for slot in data["slots"]
        if slot["asset_key"]==key
    ]

    assert owned

    assert all(
        item["owned"]
        and not item["win_available"]
        and item["probability"]==0
        and item["weight"]==0
        for item in owned
    )

    assert abs(sum(
        item["probability"]
        for item in data["slots"]
    )-1)<0.000001


def test_receipt_retry(api):
    client,engine,_,ledger = api

    data = payload(client,"male")

    first = spin(client,"male",data)
    again = spin(client,"male",data)

    assert again["already_used"]

    assert first["transaction_id"]==(
        again["transaction_id"]
    )

    with Session(engine) as db:
        assert db.scalar(
            select(func.count())
            .select_from(ledger)
        )==1


def test_private_history(api):
    client,_,_,_ = api

    result = spin(client,"male")

    owner = client.get(
        HISTORY,headers=auth("male")
    ).json()

    other = client.get(
        HISTORY,headers=auth("other")
    ).json()

    assert owner["count"]==1

    assert owner["transactions"][0][
        "transaction_id"
    ]==result["transaction_id"]

    assert other["count"]==0
    assert other["total_spent"]==0


def test_insufficient_balance(api):
    client,_,_,_ = api

    data = status(client,"poor")

    assert not data["can_spin"]
    assert not data["affordable"]

    response = client.post(
        SPIN,
        headers=auth("poor"),
        json=payload(client,"poor"),
    )

    assert response.status_code==402


def test_cross_gender_spin(api):
    client,_,_,_ = api

    data = payload(client,"male")

    data["wheel"]="female_phoenix"

    response = client.post(
        SPIN,
        headers=auth("male"),
        json=data,
    )

    assert response.status_code==409


def test_management_account_denied(api):
    client,_,_,_ = api

    assert not status(
        client,"staff"
    )["available"]

    assert client.get(
        COLLECTIONS,
        headers=auth("staff"),
    ).status_code==403


def test_completed_collection_closed(api):
    client,_,_,_ = api

    rewards = set()

    for _ in range(5):
        result = spin(client,"male")

        rewards.add(
            result["award"]["asset_key"]
        )

    assert len(rewards)==5

    data = status(client,"male")

    assert data["completed"]
    assert not data["can_spin"]
    assert data["current_price"] is None
    assert data["total_spent"]==1550000

    assert all(
        slot["owned"]
        and slot["probability"]==0
        for slot in data["slots"]
    )


def test_legacy_free_spin_blocked(api):
    client,engine,_,_ = api

    response = client.get(
        OLD_STATUS,
        headers=auth("male"),
    )

    assert response.json()=={
        "available":False,
        "paid_only":True,
    }

    data = payload(client,"male")

    response = client.post(
        OLD_SPIN,
        headers=auth("male"),
        json={
            "wheel":data["wheel"],
            "week_id":data["week_id"],
            "revision":data["revision"],
            "local_day":NOW.astimezone(
                w.ISTANBUL
            ).date().isoformat(),
        },
    )

    assert response.status_code==403

    with Session(engine) as db:
        assert db.scalar(
            select(func.count())
            .select_from(w.WheelAward)
        )==0


def test_sales_off_preserves_history(
    api,monkeypatch
):
    client,_,_,_ = api

    spin(client,"male")

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_ENABLED",
        "false",
    )

    assert not status(
        client,"male"
    )["available"]

    history = client.get(
        HISTORY,
        headers=auth("male"),
    ).json()

    assert history["count"]==1
    assert history["total_spent"]==50000


@pytest.mark.parametrize("path",[
    STATUS,COLLECTIONS,HISTORY
])
def test_private_no_cache(api,path):
    client,_,_,_ = api

    response = client.get(
        path,
        headers=auth("male"),
    )

    assert response.status_code==200

    assert response.headers[
        "cache-control"
    ]=="private, no-store"

    assert response.headers[
        "vary"
    ]=="Authorization"


@pytest.mark.parametrize("global_sales",["true","false"])
def test_v410_pilot_account_isolation(
    api,monkeypatch,global_sales
):
    client,engine,ids,ledger=api

    with Session(engine) as db:
        pilot=str(db.get(User,ids["male"]).public_id)

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_PILOT_PUBLIC_IDS",
        pilot,
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_PAID_ENABLED",
        global_sales,
    )

    assert status(client,"male")["available"]

    request=payload(client,"male")

    for role in ("other","female","poor","staff"):
        assert not status(client,role)["available"]

        response=client.post(
            SPIN,
            headers=auth(role),
            json=request,
        )

        assert response.status_code==403

    with Session(engine) as db:
        assert db.scalar(
            select(func.count())
            .select_from(p.PaidWheelSpin)
        )==0

        assert db.scalar(
            select(func.count())
            .select_from(ledger)
        )==0

    result=spin(client,"male",request)

    assert result["charged_lidya"]==50000

    with Session(engine) as db:
        assert db.get(User,ids["male"]).lidya==9950000
        assert db.get(User,ids["other"]).lidya==10000000

        assert db.scalar(
            select(func.count())
            .select_from(p.PaidWheelSpin)
        )==1

        assert db.scalar(
            select(func.count())
            .select_from(ledger)
        )==1


def test_v410_invalid_pilot_configuration(
    api,monkeypatch
):
    client,engine,ids,ledger=api

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_PILOT_PUBLIC_IDS",
        "invalid",
    )

    assert p.pilot_mode()
    assert p.legacy_blocked()
    assert not p.pilot_ids()

    assert not status(client,"male")["available"]
    assert not status(client,"female")["available"]


def test_v410_pilot_collection_before_rotation(
    api,monkeypatch
):
    from datetime import date

    client,engine,ids,ledger=api

    with Session(engine) as db:
        pilot=str(db.get(User,ids["male"]).public_id)

        row=db.get(w.WheelConfig,1)

        row.payload=w.Settings(
            mode="auto",
            anchor_monday=date(2026,12,7),
            premium_rewards=True,
        ).model_dump(mode="json")

        db.commit()

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_PILOT_PUBLIC_IDS",
        pilot,
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_PAID_ENABLED",
        "false",
    )

    data=status(client,"male")

    assert not data["available"]
    assert data["pilot_access"] is True

    other=status(client,"other")

    assert not other["available"]
    assert not other.get("pilot_access")

    response=client.get(
        COLLECTIONS,
        headers=auth("male"),
    )

    assert response.status_code==200
    assert response.json()["collection_count"]==5
    assert response.json()["total_rewards"]==25
