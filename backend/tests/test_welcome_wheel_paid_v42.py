from datetime import datetime, date, timedelta, timezone
from uuid import uuid4

import pytest

from fastapi import HTTPException

from sqlalchemy import create_engine, select, func
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from backend.app.models import User
from backend.app.admin_models import AdminRole

from backend.app import welcome_wheel as w
from backend.app import welcome_wheel_paid as p
from backend.app import welcome_wheel_pricing as pricing

NOW = datetime(
    2026,11,29,21,
    tzinfo=timezone.utc,
)

SLOTS = [0,1,2,3,7]


@pytest.fixture
def env():
    engine = create_engine("sqlite://")

    for model in (
        User, AdminRole,
        p.PaidWheelSpin,
    ):
        model.__table__.create(engine)

    with Session(
        engine,
        expire_on_commit=False,
    ) as db:

        def account(gender):
            uid = uuid4().hex

            db.execute(
                User.__table__.insert().values(
                    id=uid,
                    public_id=str(
                        uuid4().int % 9000000000
                        + 1000000000
                    ),
                    nickname="Permanent Wheel Test",
                    gender=gender,
                    is_active=True,
                    profile_completed=True,
                    created_at=NOW,
                    lidya=10000000,
                    lidya_gem=7,
                )
            )

            db.commit()
            return db.get(User,uid)

        male = account("male")
        female = account("female")
        other = account("male")

        yield db,male,female,other

    engine.dispose()


def make_record(
    user,wheel,index,
    now=NOW,**overrides
):
    slots = w.premium_slots_for(
        wheel,w.Settings()
    )

    slot = slots[SLOTS[index-1]]

    data = {
        "id":uuid4().hex,
        "user_id":user.id,
        "request_id":str(uuid4()),
        "wheel":wheel,
        "week_id":w.resolve(
            w.Rotation(),now
        )["week_id"],
        "revision":1,
        "spin_number":index,
        "price":pricing.price_for_count(
            wheel,index-1
        ),
        "balance_after":9000000,
        "slot":slot["slot"],
        "cosmetic_type":slot["type"],
        "asset_key":slot["asset_key"],
        "created_at":now,
    }

    data["week_id"] = date.fromisoformat(
        data["week_id"]
    )

    data.update(overrides)

    return p.PaidWheelSpin(**data)


def save(db,user,wheel,index,now=NOW):
    record = make_record(
        user,wheel,index,now
    )

    db.add(record)
    db.commit()

    return record


@pytest.mark.parametrize(
    "gender",["male","female"]
)
def test_five_collections_per_gender(env,gender):
    db,male,female,_ = env

    user = male if gender=="male" else female

    result = p.collections_for_user(
        db,user
    )

    assert len(result) == 5

    assert all(
        row["gender"]==gender
        and row["owned_count"]==0
        for row in result
    )


@pytest.mark.parametrize(
    "wheel",list(w.WHEELS)
)
def test_complete_permanent_collection(env,wheel):
    db,male,female,_ = env

    user = (
        male if w.WHEELS[wheel]=="male"
        else female
    )

    for index in range(1,6):
        save(db,user,wheel,index)

        state = p.collection_state(
            db,user,wheel
        )

        assert state["owned_count"] == index

        assert state["last_paid"] == (
            pricing.price_for_count(
                wheel,index-1
            )
        )

        assert state["current_price"] == (
            pricing.price_for_count(
                wheel,index
            )
        )

        assert len(
            state["transactions"]
        ) == index

    assert state["completed"]
    assert state["current_price"] is None

    assert state["total_spent"] == (
        pricing.starting_price(wheel)*31
    )

    assert all(
        row["award"]["permanent"]
        and row["award"]["expires_at"] is None
        for row in state["transactions"]
    )


def test_independent_wheel_progress(env):
    db,user,_,_ = env

    for index in range(1,4):
        save(db,user,"male_bronze",index)

    bronze = p.collection_state(
        db,user,"male_bronze"
    )

    gold = p.collection_state(
        db,user,"male_gold"
    )

    assert bronze["owned_count"]==3
    assert bronze["last_paid"]==40000
    assert bronze["total_spent"]==70000
    assert bronze["current_price"]==80000

    assert gold["owned_count"]==0
    assert gold["current_price"]==30000


def test_five_week_rotation_preserves_progress(env):
    db,user,_,_ = env

    save(db,user,"male_dragon",1)
    save(db,user,"male_dragon",2)

    before = p.collection_state(
        db,user,"male_dragon"
    )

    save(
        db,user,"male_dragon",3,
        NOW+timedelta(weeks=5),
    )

    after = p.collection_state(
        db,user,"male_dragon"
    )

    assert before["current_price"]==200000

    assert after["owned_count"]==3
    assert after["last_paid"]==200000
    assert after["current_price"]==400000

    assert after["owned_assets"] != []

    assert set(
        before["owned_assets"]
    ).issubset(after["owned_assets"])

    assert (
        after["transactions"][0]["week_id"]
        != after["transactions"][-1]["week_id"]
    )


def test_separate_accounts(env):
    db,user,_,other = env

    save(db,user,"male_bronze",1)

    assert p.collection_state(
        db,user,"male_bronze"
    )["current_price"]==20000

    assert p.collection_state(
        db,other,"male_bronze"
    )["current_price"]==10000


def test_cross_gender_denied(env):
    db,male,female,_ = env

    for user,wheel in [
        (male,"female_empress"),
        (female,"male_dragon"),
    ]:
        with pytest.raises(
            HTTPException
        ) as err:
            p.collection_state(
                db,user,wheel
            )

        assert err.value.status_code==403


@pytest.mark.parametrize("duplicate",[
    "reward",
    "request",
    "progress",
])
def test_database_duplicate_protection(
    env,duplicate
):
    db,user,_,_ = env

    first = save(
        db,user,"male_gold",1
    )

    changes = {}

    if duplicate=="reward":
        changes = {
            "asset_key":first.asset_key,
            "cosmetic_type":first.cosmetic_type,
            "slot":first.slot,
        }

    elif duplicate=="request":
        changes = {
            "request_id":first.request_id,
        }

    elif duplicate=="progress":
        changes = {
            "spin_number":1,
        }

    db.add(make_record(
        user,"male_gold",2,**changes
    ))

    with pytest.raises(IntegrityError):
        db.commit()

    db.rollback()

    assert db.scalar(
        select(func.count())
        .select_from(p.PaidWheelSpin)
    )==1


@pytest.mark.parametrize("changes",[
    {"price":0},
    {"price":-1},
    {"balance_after":-1},
    {"spin_number":0},
    {"spin_number":6},
    {"slot":8},
])
def test_invalid_database_values(env,changes):
    db,user,_,_ = env

    db.add(make_record(
        user,"male_bronze",1,**changes
    ))

    with pytest.raises(IntegrityError):
        db.commit()

    db.rollback()

    assert db.scalar(
        select(func.count())
        .select_from(p.PaidWheelSpin)
    )==0


def test_invalid_reward_history(env):
    db,user,_,_ = env

    record = make_record(
        user,"male_bronze",1,
        asset_key="invalid_asset",
    )

    db.add(record)
    db.commit()

    with pytest.raises(ValueError):
        p.collection_state(
            db,user,"male_bronze"
        )


def test_storage_does_not_debit(env):
    db,user,_,_ = env

    before = user.lidya

    save(db,user,"male_bronze",1)

    db.refresh(user)

    assert user.lidya == before
    assert user.lidya_gem == 7
