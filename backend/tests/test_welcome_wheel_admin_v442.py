import pytest

from sqlalchemy import select,func
from sqlalchemy.orm import Session

from backend.app.models import User
from backend.app import welcome_wheel as w
from backend.app import welcome_wheel_paid as p

from backend.tests.test_welcome_wheel_api_v441 import (
    api,auth,spin,status,payload,SPIN,
)

BASE="/v1/admin/welcome-wheel/paid"
PRICES=BASE+"/prices"
ACCOUNT=BASE+"/account"


def public_id(engine,uid):
    with Session(engine) as db:
        return db.get(User,uid).public_id


def prices(client):
    response=client.get(
        PRICES,headers=auth("staff")
    )

    assert response.status_code==200
    return response.json()


def change_price(client,wheel,value):
    data=prices(client)

    data["prices"][wheel]=value

    return client.put(
        PRICES,
        headers=auth("staff"),
        json={
            "revision":data["revision"],
            "prices":data["prices"],
        },
    )


@pytest.mark.parametrize("role",[
    "male","female","other","poor"
])
def test_non_da_denied(api,role):
    client,engine,ids,_=api

    pid=public_id(engine,ids["male"])

    assert client.get(
        ACCOUNT,
        params={"public_id":pid},
        headers=auth(role),
    ).status_code==403

    assert client.get(
        PRICES,headers=auth(role)
    ).status_code==403

    data=prices(client)

    assert client.put(
        PRICES,
        headers=auth(role),
        json={
            "revision":data["revision"],
            "prices":data["prices"],
        },
    ).status_code==403


def test_da_account_history(api):
    client,engine,ids,_=api

    first=spin(client,"male")
    second=spin(client,"male")

    response=client.get(
        ACCOUNT,
        headers=auth("staff"),
        params={
            "public_id":public_id(
                engine,ids["male"]
            )
        },
    )

    assert response.status_code==200

    data=response.json()

    assert data["collection_count"]==5
    assert data["owned_count"]==2
    assert data["total_spent"]==150000
    assert data["read_only"]
    assert not data["wallet_changed"]

    dragon=next(
        c for c in data["collections"]
        if c["wheel"]=="male_dragon"
    )

    assert dragon["last_paid"]==100000
    assert dragon["current_price"]==200000

    assert set(dragon["owned_assets"])=={
        first["award"]["asset_key"],
        second["award"]["asset_key"],
    }


def test_ten_independent_prices(api):
    client,_,_,_=api

    data=prices(client)

    assert len(data["prices"])==10
    assert data["prices"]["male_dragon"]==50000

    response=change_price(
        client,"male_dragon",75000
    )

    assert response.status_code==200

    assert status(
        client,"male"
    )["current_price"]==75000

    assert status(
        client,"female"
    )["current_price"]==50000


def test_existing_collector_price_preserved(api):
    client,engine,_,ledger=api

    first=spin(client,"male")

    assert first["charged_lidya"]==50000

    assert change_price(
        client,"male_dragon",100000
    ).status_code==200

    owner=status(client,"male")
    new=status(client,"other")

    assert owner["starting_price"]==50000
    assert owner["current_price"]==100000

    assert new["starting_price"]==100000
    assert new["current_price"]==100000

    second=spin(client,"male")

    assert second["charged_lidya"]==100000

    assert second["next_price_at_purchase"]==200000

    assert status(
        client,"male"
    )["current_price"]==200000

    with Session(engine) as db:
        assert db.scalar(
            select(func.count()).select_from(ledger)
        )==2

        audit=db.scalar(
            select(w.WheelAudit)
            .order_by(w.WheelAudit.id.desc())
        )

        assert audit.payload["action"]==(
            "paid_prices_update"
        )


@pytest.mark.parametrize("value",[
    0,-1,999,100001,True,"50000",1.5
])
def test_invalid_price_rejected(api,value):
    client,_,_,_=api

    before=prices(client)

    response=change_price(
        client,"male_dragon",value
    )

    assert response.status_code==422
    assert prices(client)==before


def test_stale_price_request_rejected(api):
    client,_,_,_=api

    request=payload(client,"male")

    assert change_price(
        client,"male_dragon",75000
    ).status_code==200

    response=client.post(
        SPIN,
        headers=auth("male"),
        json=request,
    )

    assert response.status_code==409

    assert status(
        client,"male"
    )["owned_count"]==0


def test_stale_da_revision_rejected(api):
    client,_,_,_=api

    before=prices(client)

    assert change_price(
        client,"male_dragon",75000
    ).status_code==200

    response=client.put(
        PRICES,
        headers=auth("staff"),
        json={
            "revision":before["revision"],
            "prices":before["prices"],
        },
    )

    assert response.status_code==409


def test_legacy_da_settings_preserve_prices(api):
    client,_,_,_=api

    assert change_price(
        client,"male_dragon",75000
    ).status_code==200

    admin=client.get(
        "/v1/admin/welcome-wheel",
        headers=auth("staff"),
    ).json()

    settings=dict(admin["settings"])

    settings.pop("paid_start_prices")

    response=client.put(
        "/v1/admin/welcome-wheel",
        headers=auth("staff"),
        json={
            **settings,
            "revision":admin["revision"],
        },
    )

    assert response.status_code==200

    assert prices(client)["prices"][
        "male_dragon"
    ]==75000


def test_gender_change_admin_history(api):
    client,engine,ids,_=api

    spin(client,"male")

    with Session(engine) as db:
        user=db.get(User,ids["male"])
        user.gender="female"
        db.commit()

    response=client.get(
        ACCOUNT,
        headers=auth("staff"),
        params={
            "public_id":public_id(
                engine,ids["male"]
            )
        },
    )

    assert response.status_code==200

    data=response.json()

    assert data["owned_count"]==1
    assert data["total_spent"]==50000

    historical=next(
        c for c in data["collections"]
        if c["wheel"]=="male_dragon"
    )

    assert not historical["compatible"]
    assert historical["owned_count"]==1


def test_da_lookup_no_cache(api):
    client,engine,ids,_=api

    response=client.get(
        ACCOUNT,
        headers=auth("staff"),
        params={
            "public_id":public_id(
                engine,ids["male"]
            )
        },
    )

    assert response.status_code==200

    assert response.headers[
        "cache-control"
    ]=="private, no-store"

    assert response.headers[
        "vary"
    ]=="Authorization"
