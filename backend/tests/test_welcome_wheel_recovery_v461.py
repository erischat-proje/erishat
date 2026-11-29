from datetime import timedelta
from uuid import uuid4

import pytest

from sqlalchemy import select,func
from sqlalchemy.orm import Session

from backend.app.models import User
from backend.app import welcome_wheel as w
from backend.app import welcome_wheel_paid as p

from backend.tests.test_welcome_wheel_paid_v42 import NOW

from backend.tests.test_welcome_wheel_api_v441 import (
    api,auth,spin,status,payload,
)

BASE="/v1/welcome-wheel/paid/receipt/"


def receipt(client,role,request_id):
    return client.get(
        BASE+str(request_id),
        headers=auth(role),
    )


def snapshot(engine,ledger,user_id):
    with Session(engine) as db:
        return {
            "balance":db.scalar(
                select(User.lidya)
                .where(User.id==user_id)
            ),
            "gems":db.scalar(
                select(User.lidya_gem)
                .where(User.id==user_id)
            ),
            "rewards":db.scalar(
                select(func.count())
                .select_from(p.PaidWheelSpin)
            ),
            "ledger":db.scalar(
                select(func.count())
                .select_from(ledger)
            ),
        }


def test_recover_committed_payment(api):
    client,engine,ids,ledger=api

    request=payload(client,"male")

    original=spin(
        client,"male",request
    )

    before=snapshot(
        engine,ledger,ids["male"]
    )

    response=receipt(
        client,"male",
        request["request_id"],
    )

    assert response.status_code==200

    recovered=response.json()

    assert recovered["recovered"]
    assert recovered["read_only"]
    assert recovered["already_used"]
    assert not recovered["wallet_changed"]

    for key in (
        "transaction_id",
        "request_id",
        "charged_lidya",
        "balance_after",
        "spin_number",
        "award",
    ):
        assert recovered[key]==original[key]

    assert snapshot(
        engine,ledger,ids["male"]
    )==before

    assert before["rewards"]==1
    assert before["ledger"]==1


def test_repeated_recovery_never_debits(api):
    client,engine,ids,ledger=api

    result=spin(client,"male")

    before=snapshot(
        engine,ledger,ids["male"]
    )

    for _ in range(10):
        response=receipt(
            client,"male",
            result["request_id"],
        )

        assert response.status_code==200

    assert snapshot(
        engine,ledger,ids["male"]
    )==before


@pytest.mark.parametrize("role",[
    "female",
    "other",
    "poor",
    "staff",
])
def test_other_accounts_cannot_read_receipt(
    api,role
):
    client,_,_,_=api

    result=spin(client,"male")

    response=receipt(
        client,role,
        result["request_id"],
    )

    assert response.status_code==404


def test_authentication_required(api):
    client,_,_,_=api

    result=spin(client,"male")

    response=client.get(
        BASE+result["request_id"]
    )

    assert response.status_code==401


def test_unknown_request_never_creates_payment(api):
    client,engine,ids,ledger=api

    before=snapshot(
        engine,ledger,ids["male"]
    )

    response=receipt(
        client,"male",uuid4()
    )

    assert response.status_code==404

    assert snapshot(
        engine,ledger,ids["male"]
    )==before


def test_sales_disabled_recovery(api,monkeypatch):
    client,engine,ids,ledger=api

    result=spin(client,"male")

    before=snapshot(
        engine,ledger,ids["male"]
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_ENABLED",
        "false",
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_PAID_ENABLED",
        "false",
    )

    response=receipt(
        client,"male",
        result["request_id"],
    )

    assert response.status_code==200

    assert response.json()[
        "transaction_id"
    ]==result["transaction_id"]

    assert snapshot(
        engine,ledger,ids["male"]
    )==before


def test_recovery_after_five_weeks(
    api,monkeypatch
):
    client,_,_,_=api

    result=spin(client,"male")

    monkeypatch.setattr(
        w,"now_utc",
        lambda:NOW+timedelta(weeks=5),
    )

    response=receipt(
        client,"male",
        result["request_id"],
    )

    assert response.status_code==200
    assert response.json()["award"]["permanent"]


def test_recovery_after_gender_change(api):
    client,engine,ids,_=api

    result=spin(client,"male")

    with Session(engine) as db:
        user=db.get(
            User,ids["male"]
        )

        user.gender="female"
        db.commit()

    response=receipt(
        client,"male",
        result["request_id"],
    )

    assert response.status_code==200

    assert response.json()["wheel"]==(
        "male_dragon"
    )


@pytest.mark.parametrize("role",[
    "male","female","other"
])
def test_stable_account_recovery_identity(
    api,role
):
    client,engine,ids,_=api

    data=status(client,role)

    with Session(engine) as db:
        user=db.get(User,ids[role])

        assert data["account_public_id"]==(
            str(user.public_id)
        )


def test_identity_available_when_sales_disabled(
    api,monkeypatch
):
    client,_,_,_=api

    before=status(client,"male")

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_ENABLED",
        "false",
    )

    after=status(client,"male")

    assert not after["available"]

    assert after["account_public_id"]==(
        before["account_public_id"]
    )


@pytest.mark.parametrize("request_id",[
    "invalid",
    "123456",
    "00000000-0000-0000-0000-000000000000",
])
def test_invalid_request_id_rejected(
    api,request_id
):
    client,_,_,_=api

    response=receipt(
        client,"male",request_id
    )

    assert response.status_code==422


@pytest.mark.parametrize("exists",[
    True,False
])
def test_receipt_not_cached(api,exists):
    client,_,_,_=api

    request_id=(
        spin(client,"male")["request_id"]
        if exists else str(uuid4())
    )

    response=receipt(
        client,"male",request_id
    )

    assert response.status_code==(
        200 if exists else 404
    )

    assert response.headers[
        "cache-control"
    ]=="private, no-store"

    assert response.headers[
        "vary"
    ]=="Authorization"


def test_explicit_missing_receipt(api):
    client,engine,ids,ledger=api

    request_id=str(uuid4())

    before=snapshot(
        engine,ledger,ids["male"]
    )

    response=client.get(
        BASE+request_id,
        params={"allow_missing":"true"},
        headers=auth("male"),
    )

    assert response.status_code==200

    assert response.json()=={
        "found":False,
        "request_id":request_id,
        "read_only":True,
        "wallet_changed":False,
    }

    assert snapshot(
        engine,ledger,ids["male"]
    )==before


def test_explicit_recovered_receipt(api):
    client,engine,ids,ledger=api

    original=spin(client,"male")

    before=snapshot(
        engine,ledger,ids["male"]
    )

    response=client.get(
        BASE+original["request_id"],
        params={"allow_missing":"true"},
        headers=auth("male"),
    )

    assert response.status_code==200

    data=response.json()

    assert data["found"]
    assert data["recovered"]

    assert data["transaction_id"]==(
        original["transaction_id"]
    )

    assert snapshot(
        engine,ledger,ids["male"]
    )==before


def test_explicit_receipt_does_not_leak_other_account(api):
    client,_,_,_=api

    original=spin(client,"male")

    response=client.get(
        BASE+original["request_id"],
        params={"allow_missing":"true"},
        headers=auth("other"),
    )

    assert response.status_code==200

    assert not response.json()["found"]
    assert "award" not in response.json()
    assert "charged_lidya" not in response.json()


@pytest.mark.parametrize("master",[
    "true","false"
])
def test_legacy_lock_survives_paid_shutdown(
    api,monkeypatch,master
):
    client,engine,ids,ledger=api

    original=spin(client,"male")

    request=payload(client,"male")

    before=snapshot(
        engine,ledger,ids["male"]
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_ENABLED",
        master,
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_PAID_ENABLED",
        "false",
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_LEGACY_DISABLED",
        "true",
    )

    old=client.get(
        "/v1/welcome-wheel/status",
        headers=auth("male"),
    )

    assert old.status_code==200

    assert old.json()=={
        "available":False,
        "paid_only":True,
    }

    response=client.post(
        "/v1/welcome-wheel/spin",
        headers=auth("male"),
        json={
            "wheel":request["wheel"],
            "week_id":request["week_id"],
            "revision":request["revision"],
            "local_day":NOW.astimezone(
                w.ISTANBUL
            ).date().isoformat(),
        },
    )

    assert response.status_code==403

    assert not status(
        client,"male"
    )["available"]

    recovered=receipt(
        client,"male",
        original["request_id"],
    )

    assert recovered.status_code==200

    assert recovered.json()[
        "transaction_id"
    ]==original["transaction_id"]

    assert snapshot(
        engine,ledger,ids["male"]
    )==before


def test_legacy_switch_default_compatibility(
    monkeypatch
):
    monkeypatch.delenv(
        "LIDYACHAT_WELCOME_WHEEL_LEGACY_DISABLED",
        raising=False,
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_PAID_ENABLED",
        "false",
    )

    assert not p.legacy_blocked()

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_PAID_ENABLED",
        "true",
    )

    assert p.legacy_blocked()
