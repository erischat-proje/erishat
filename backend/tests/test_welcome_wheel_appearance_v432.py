from datetime import timedelta

import pytest

from fastapi import HTTPException

from backend.app import welcome_appearance as appearance
from backend.app import welcome_wheel as w
from backend.app import welcome_wheel_paid as p

from backend.app.welcome_inventory import inventory
from backend.app.cosmetic_leases import CosmeticLease
from backend.app.admin_models import AdminRole

from backend.tests.test_welcome_wheel_paid_v42 import (
    env,NOW,save,
)

from backend.tests.test_welcome_wheel_inventory_v431 import (
    inventory_env,
)


@pytest.fixture
def appearance_env(inventory_env,monkeypatch):
    db,male,female,other = inventory_env

    for model in (
        CosmeticLease,
        w.WheelAward,
    ):
        model.__table__.create(
            db.connection()
        )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_APPEARANCE_ENABLED",
        "false",
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_ENABLED",
        "false",
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_PAID_ENABLED",
        "false",
    )

    db.commit()

    yield db,male,female,other


KINDS = [
    "frame",
    "bubble",
    "profile",
    "entrance",
    "title",
]


@pytest.mark.parametrize(
    "index,kind",
    list(enumerate(KINDS,1)),
)
def test_real_permanent_equip_unequip(
    appearance_env,index,kind
):
    db,user,_,_ = appearance_env

    for n in range(1,index+1):
        save(db,user,"male_dragon",n)

    item = next(
        item
        for item in inventory(db,user)
        if item["type"]==kind
    )

    key = item["asset_key"]

    assert item["permanent"]
    assert item["expires_at"] is None

    result = appearance.set_preference(
        db,user.id,kind,key,True,NOW
    )

    db.commit()

    assert result["equipped"]

    assert appearance.selected_key(
        db,user,kind
    )==key

    future = NOW+timedelta(days=3650)

    assert appearance.public_key(
        db,user,kind,future
    )==key

    assert appearance.public_value(
        db,user.id,kind,key,future
    )==key

    assert appearance.clear_invalid(
        db,user.id,future
    )==[]

    result = appearance.set_preference(
        db,user.id,kind,key,False,future
    )

    db.commit()

    assert not result["equipped"]

    assert appearance.selected_key(
        db,user,kind
    ) is None

    assert (
        kind,key
    ) in p.permanent_keys(db,user)

    assert p.collection_state(
        db,user,"male_dragon"
    )["owned_count"]==index


def add_temporary(db,user,slot,days=3):
    award = w.WheelAward(
        user_id=user.id,
        local_day=NOW.astimezone(
            w.ISTANBUL
        ).date(),
        wheel="male_dragon",
        slot=slot["slot"],
        cosmetic_type=slot["type"],
        asset_key=slot["asset_key"],
        expires_at=NOW+timedelta(days=days),
        created_at=NOW,
    )

    db.add(award)
    db.commit()

    return award


def test_permanent_overrides_temporary(
    appearance_env,monkeypatch
):
    db,user,_,_ = appearance_env

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_ENABLED",
        "true",
    )

    permanent = save(
        db,user,"male_dragon",1
    )

    slot = w.premium_slots_for(
        "male_dragon",w.Settings()
    )[0]

    add_temporary(db,user,slot)

    result = [
        item
        for item in inventory(db,user,NOW)
        if item["asset_key"]==permanent.asset_key
    ]

    assert len(result)==1
    assert result[0]["permanent"]
    assert result[0]["expires_at"] is None

    assert len(
        inventory(
            db,user,
            NOW+timedelta(days=3650)
        )
    )==1


def test_legacy_expiry_remains_enforced(
    appearance_env,monkeypatch
):
    db,user,_,_ = appearance_env

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_ENABLED",
        "true",
    )

    slot = w.premium_slots_for(
        "male_dragon",w.Settings()
    )[1]

    award = add_temporary(
        db,user,slot,days=1
    )

    appearance.set_preference(
        db,user.id,"bubble",
        award.asset_key,True,NOW,
    )

    db.commit()

    assert appearance.public_key(
        db,user,"bubble",NOW
    )==award.asset_key

    assert appearance.public_key(
        db,user,"bubble",
        NOW+timedelta(days=2)
    ) is None


def test_unowned_reward_denied(
    appearance_env
):
    db,user,_,other = appearance_env

    row = save(
        db,user,"male_gold",1
    )

    with pytest.raises(HTTPException):
        appearance.set_preference(
            db,other.id,
            "frame",row.asset_key,True,
        )

    db.rollback()

    assert other.frame_asset is None


def test_staff_identity_remains_protected(
    appearance_env
):
    db,user,_,_ = appearance_env

    row = save(
        db,user,"male_gold",1
    )

    db.add(AdminRole(
        user_id=user.id,
        role="DA",
    ))

    db.commit()

    assert inventory(db,user)==[]

    with pytest.raises(HTTPException):
        appearance.set_preference(
            db,user.id,
            "frame",row.asset_key,True,
        )

    db.rollback()


def test_gender_change_preserves_record(
    appearance_env
):
    db,user,_,_ = appearance_env

    row = save(
        db,user,"male_gold",1
    )

    key = row.asset_key

    appearance.set_preference(
        db,user.id,"frame",key,True
    )

    db.commit()

    user.gender="female"
    db.commit()

    assert inventory(db,user)==[]

    assert appearance.public_key(
        db,user,"frame"
    ) is None

    user.gender="male"
    db.commit()

    assert (
        "frame",key
    ) in p.permanent_keys(db,user)


def test_using_reward_does_not_charge(
    appearance_env
):
    db,user,_,_ = appearance_env

    row = save(
        db,user,"male_gold",1
    )

    before = user.lidya

    for activate in (True,False,True):
        appearance.set_preference(
            db,user.id,"frame",
            row.asset_key,activate,
        )

        db.commit()

    db.refresh(user)

    assert user.lidya==before
    assert user.lidya_gem==7

    assert p.collection_state(
        db,user,"male_gold"
    )["owned_count"]==1
