from datetime import timedelta
from uuid import uuid4

import pytest

from fastapi import HTTPException

from sqlalchemy import (
    select,
    func,
    MetaData,
    Integer,
    update,
)

from pydantic import ValidationError

from backend.app.models import User

from backend.app import welcome_wheel as w
from backend.app import welcome_wheel_paid as p

from backend.tests.test_welcome_wheel_paid_v42 import (
    env,NOW,
)


@pytest.fixture
def setup(env,monkeypatch):
    db,male,female,other = env

    from backend.app.system_data import LidyaLedger

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_ENABLED",
        "true",
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_PAID_ENABLED",
        "true",
    )

    for model in (
        w.WheelConfig,w.WheelAudit,
    ):
        model.__table__.create(
            db.connection()
        )

    metadata = MetaData()

    User.__table__.to_metadata(metadata)

    ledger = LidyaLedger.__table__.to_metadata(
        metadata
    )

    ledger.c.id.type = Integer()

    ledger.create(db.connection())

    config = w.Settings(
        mode="manual",
        manual_male="male_dragon",
        manual_female="female_phoenix",
        premium_rewards=True,
    )

    db.add(w.WheelConfig(
        id=1,
        revision=1,
        payload=config.model_dump(mode="json"),
    ))

    db.commit()

    yield db,male,female,other,ledger


def payload(db,user,now=NOW):
    row,config = w.read_config(db)

    week = w.resolve(
        config.rotation(),now
    )

    wheel = week["selected"][user.gender]

    state = p.collection_state(
        db,user,wheel
    )

    return p.PaidSpinRequest(
        request_id=uuid4(),
        wheel=wheel,
        week_id=week["week_id"],
        revision=row.revision,
        expected_spins=state["owned_count"],
        expected_price=state["current_price"],
    )


def spin(db,user,request=None,now=NOW):
    result = p.draw_paid(
        db,user.id,
        request or payload(db,user,now),
        now,
    )

    db.commit()

    return result


def count(db,model):
    return db.scalar(
        select(func.count())
        .select_from(model)
    )


def balance(db,user):
    return db.scalar(
        select(User.lidya)
        .where(User.id==user.id)
    )


def set_balance(db,user,value):
    db.execute(
        update(User.__table__)
        .where(User.__table__.c.id==user.id)
        .values(lidya=value)
    )

    db.commit()
    db.refresh(user)


def test_atomic_payment_and_ledger(setup):
    db,user,_,_,ledger = setup

    before = balance(db,user)

    result = spin(db,user)

    assert result["charged_lidya"]==50000
    assert result["balance_after"]==before-50000

    assert balance(db,user)==before-50000
    assert user.lidya_gem==7

    assert result["award"]["permanent"]
    assert result["award"]["expires_at"] is None

    assert count(db,p.PaidWheelSpin)==1
    assert count(db,ledger)==1

    entry = db.execute(
        select(ledger)
    ).mappings().one()

    assert entry["delta"]==-50000

    assert entry["operation"]==(
        "welcome_wheel_paid"
    )

    assert entry["reference_id"]==(
        result["transaction_id"]
    )

    assert entry["balance_after"]==(
        result["balance_after"]
    )


def test_replay_no_second_charge(setup):
    db,user,_,_,ledger = setup

    request = payload(db,user)

    a = spin(db,user,request)
    b = spin(db,user,request)

    assert not a["already_used"]
    assert b["already_used"]

    assert a["award"]==b["award"]

    assert a["transaction_id"]==(
        b["transaction_id"]
    )

    assert count(db,p.PaidWheelSpin)==1
    assert count(db,ledger)==1

    assert balance(db,user)==9950000


def test_changed_replay_rejected(setup):
    db,user,_,_,ledger = setup

    request = payload(db,user)

    spin(db,user,request)

    forged = request.model_copy(
        update={"expected_price":1}
    )

    with pytest.raises(HTTPException) as err:
        p.draw_paid(
            db,user.id,forged,NOW
        )

    assert err.value.status_code==409

    db.rollback()

    assert count(db,ledger)==1


def test_stale_quote_rejected(setup):
    db,user,_,_,ledger = setup

    first = payload(db,user)
    second = payload(db,user)

    spin(db,user,first)

    with pytest.raises(HTTPException) as err:
        p.draw_paid(
            db,user.id,second,NOW
        )

    assert err.value.status_code==409

    db.rollback()

    assert count(db,ledger)==1
    assert balance(db,user)==9950000


def test_insufficient_balance(setup):
    db,user,_,_,ledger = setup

    set_balance(db,user,49999)

    with pytest.raises(HTTPException) as err:
        p.draw_paid(
            db,user.id,
            payload(db,user),NOW,
        )

    assert err.value.status_code==402

    db.rollback()

    assert balance(db,user)==49999
    assert count(db,ledger)==0
    assert count(db,p.PaidWheelSpin)==0


def test_exact_balance(setup):
    db,user,_,_,ledger = setup

    set_balance(db,user,50000)

    result = spin(db,user)

    assert result["balance_after"]==0
    assert balance(db,user)==0
    assert count(db,ledger)==1


@pytest.mark.parametrize(
    "gender",["male","female"]
)
def test_five_unique_permanent_rewards(
    setup,monkeypatch,gender
):
    db,male,female,_,ledger = setup

    user = male if gender=="male" else female

    monkeypatch.setattr(
        p.secrets,"randbelow",
        lambda maximum:0,
    )

    received = set()

    for index in range(5):
        result = spin(db,user)

        assert result["charged_lidya"]==(
            50000*2**index
        )

        key = result["award"]["asset_key"]

        assert key not in received

        received.add(key)

        assert result["award"]["permanent"]

    assert len(received)==5
    assert result["completed"]
    assert result["next_price_at_purchase"] is None

    assert balance(db,user)==8450000

    assert count(db,ledger)==5

    final_request = p.PaidSpinRequest(
        request_id=uuid4(),
        wheel=result["wheel"],
        week_id=result["week_id"],
        revision=1,
        expected_spins=4,
        expected_price=800000,
    )

    with pytest.raises(HTTPException) as err:
        p.draw_paid(
            db,user.id,final_request,NOW
        )

    assert err.value.status_code==409

    db.rollback()

    assert count(db,ledger)==5


def test_five_week_price_continuity(setup):
    db,user,_,_,ledger = setup

    spin(db,user)
    spin(db,user)

    future = NOW+timedelta(weeks=5)

    result = spin(
        db,user,now=future
    )

    assert result["spin_number"]==3
    assert result["charged_lidya"]==200000
    assert count(db,ledger)==3


def test_switch_wheel_independent_price(setup):
    db,user,_,_,ledger = setup

    spin(db,user)

    row = db.get(w.WheelConfig,1)

    row.payload = {
        **row.payload,
        "manual_male":"male_bronze",
    }

    row.revision+=1
    db.commit()

    bronze = spin(db,user)

    assert bronze["spin_number"]==1
    assert bronze["charged_lidya"]==10000

    row.payload = {
        **row.payload,
        "manual_male":"male_dragon",
    }

    row.revision+=1
    db.commit()

    dragon = spin(db,user)

    assert dragon["spin_number"]==2
    assert dragon["charged_lidya"]==100000

    assert count(db,ledger)==3


def test_gender_mismatch_rejected(setup):
    db,user,_,_,ledger = setup

    request = payload(
        db,user
    ).model_copy(
        update={"wheel":"female_phoenix"}
    )

    with pytest.raises(HTTPException) as err:
        p.draw_paid(
            db,user.id,request,NOW
        )

    assert err.value.status_code==409

    db.rollback()

    assert count(db,ledger)==0


def test_old_account_can_purchase(setup):
    db,user,_,_,ledger = setup

    db.execute(
        update(User.__table__)
        .where(User.__table__.c.id==user.id)
        .values(
            created_at=NOW-timedelta(days=100)
        )
    )

    db.commit()

    result = spin(db,user)

    assert result["charged_lidya"]==50000


def test_ledger_failure_rolls_back(
    setup,monkeypatch
):
    db,user,_,_,ledger = setup

    before = balance(db,user)

    request = payload(db,user)

    def fail(*args,**kwargs):
        raise RuntimeError(
            "Simulated accounting failure"
        )

    with monkeypatch.context() as patch:
        patch.setattr(
            p,"record_debit",fail
        )

        with pytest.raises(RuntimeError):
            p.draw_paid(
                db,user.id,request,NOW
            )

        db.rollback()

    assert balance(db,user)==before
    assert count(db,p.PaidWheelSpin)==0
    assert count(db,ledger)==0

    result = spin(db,user,request)

    assert result["spin_number"]==1
    assert count(db,ledger)==1


def test_paid_switch_default_off(
    setup,monkeypatch
):
    db,user,_,_,ledger = setup

    request = payload(db,user)

    monkeypatch.delenv(
        "LIDYACHAT_WELCOME_WHEEL_PAID_ENABLED"
    )

    with pytest.raises(HTTPException) as err:
        p.draw_paid(
            db,user.id,request,NOW
        )

    assert err.value.status_code==503
    assert count(db,ledger)==0


@pytest.mark.parametrize("extra",[
    {"asset_key":"forged"},
    {"slot":7},
    {"permanent":False},
    {"user_id":"another-account"},
])
def test_forged_reward_fields(setup,extra):
    db,user,_,_,ledger = setup

    data = payload(db,user).model_dump()

    with pytest.raises(ValidationError):
        p.PaidSpinRequest.model_validate({
            **data,**extra
        })

    assert count(db,ledger)==0
