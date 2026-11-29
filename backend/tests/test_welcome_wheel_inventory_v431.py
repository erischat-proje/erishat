from datetime import timedelta

import pytest

from backend.app.admin_models import AdminRole
from backend.app.platform_models import VipStatus

from backend.app.dealer_routes import (
    DealerInventory,
    DealerDesignation,
)

from backend.app import welcome_wheel_paid as p

from backend.tests.test_welcome_wheel_paid_v42 import (
    env,NOW,save,make_record,
)


@pytest.fixture
def inventory_env(env):
    db,male,female,other = env

    for model in (
        VipStatus,
        DealerInventory,
        DealerDesignation,
    ):
        model.__table__.create(
            db.connection()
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
def test_all_permanent_reward_types(
    inventory_env,index,kind
):
    db,user,_,_ = inventory_env

    for n in range(1,index+1):
        save(
            db,user,"male_dragon",n
        )

    items = p.permanent_items(
        db,user,NOW
    )

    item = next(
        x for x in items
        if x["type"]==kind
    )

    assert item["permanent"] is True
    assert item["ownership"]=="permanent"
    assert item["expires_at"] is None
    assert item["duration_days"] is None
    assert item["expired"] is False
    assert item["activation_enabled"]
    assert item["exclusive"]
    assert not item["shop_available"]
    assert item["wheel"]=="male_dragon"
    assert item["source"]=="welcome_wheel"

    assert (
        kind,item["asset_key"]
    ) in p.permanent_keys(db,user)


@pytest.mark.parametrize("days",[
    30,365,3650,36500
])
def test_permanent_rewards_never_expire(
    inventory_env,days
):
    db,user,_,_ = inventory_env

    for n in range(1,6):
        save(db,user,"male_gold",n)

    future = NOW+timedelta(days=days)

    items = p.permanent_items(
        db,user,future
    )

    assert len(items)==5

    assert all(
        item["permanent"]
        and not item["expired"]
        and item["activation_enabled"]
        for item in items
    )


def test_sales_disabled_preserves_rewards(
    inventory_env,monkeypatch
):
    db,user,_,_ = inventory_env

    save(db,user,"male_gold",1)

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_ENABLED",
        "false",
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_PAID_ENABLED",
        "false",
    )

    assert not p.enabled()

    items = p.permanent_items(
        db,user
    )

    assert len(items)==1
    assert items[0]["activation_enabled"]


def test_other_account_cannot_use_reward(
    inventory_env
):
    db,user,_,other = inventory_env

    save(db,user,"male_bronze",1)

    assert len(
        p.permanent_items(db,user)
    )==1

    assert p.permanent_items(
        db,other
    )==[]

    assert p.permanent_keys(
        db,other
    )==set()


def test_gender_collection_isolation(
    inventory_env
):
    db,male,female,_ = inventory_env

    save(db,male,"male_dragon",1)
    save(db,female,"female_phoenix",1)

    assert all(
        item["wheel"]=="male_dragon"
        for item in p.permanent_items(db,male)
    )

    assert all(
        item["wheel"]=="female_phoenix"
        for item in p.permanent_items(db,female)
    )


def test_incompatible_record_hidden(
    inventory_env
):
    db,male,_,_ = inventory_env

    db.add(make_record(
        male,"female_phoenix",1
    ))

    db.commit()

    assert p.permanent_items(
        db,male
    )==[]


def test_all_25_owned_assets(
    inventory_env
):
    db,user,_,_ = inventory_env

    for wheel in p.pricing.wheels_for_gender(
        user.gender
    ):
        for n in range(1,6):
            save(db,user,wheel,n)

    items = p.permanent_items(
        db,user
    )

    assert len(items)==25

    assert len({
        item["asset_key"]
        for item in items
    })==25

    assert len(
        p.permanent_keys(db,user)
    )==25


def test_equipped_projection(
    inventory_env
):
    db,user,_,_ = inventory_env

    for n in range(1,6):
        save(db,user,"male_dragon",n)

    items = p.permanent_items(
        db,user
    )

    by_kind = {
        item["type"]:item["asset_key"]
        for item in items
    }

    user.frame_asset = by_kind["frame"]
    user.bubble_asset = by_kind["bubble"]
    user.profile_asset = by_kind["profile"]
    user.title_asset = by_kind["title"]

    db.add(VipStatus(
        user_id=user.id,
        entry_effect=by_kind["entrance"],
    ))

    db.commit()

    items = p.permanent_items(
        db,user
    )

    assert len(items)==5

    assert all(
        item["equipped"]
        for item in items
    )


def test_management_identity_protected(
    inventory_env
):
    db,user,_,_ = inventory_env

    save(db,user,"male_gold",1)

    db.add(AdminRole(
        user_id=user.id,
        role="DA",
    ))

    db.commit()

    assert p.permanent_items(
        db,user
    )==[]


def test_dealer_frame_protection(
    inventory_env
):
    db,user,_,_ = inventory_env

    save(db,user,"male_gold",1)
    save(db,user,"male_gold",2)

    db.add(DealerInventory(
        user_id=user.id,
        active=True,
        stock=0,
    ))

    db.commit()

    items = {
        item["type"]:item
        for item in p.permanent_items(
            db,user
        )
    }

    assert items["frame"]["locked"]

    assert not items["frame"][
        "activation_enabled"
    ]

    assert items["bubble"][
        "activation_enabled"
    ]

    assert items["frame"]["permanent"]


def test_inactive_account_hidden(
    inventory_env
):
    db,user,_,_ = inventory_env

    save(db,user,"male_gold",1)

    user.is_active=False
    db.commit()

    assert p.permanent_items(
        db,user
    )==[]


def test_invalid_asset_fails_closed(
    inventory_env
):
    db,user,_,_ = inventory_env

    db.add(make_record(
        user,"male_gold",1,
        asset_key="forged_asset",
    ))

    db.commit()

    with pytest.raises(ValueError):
        p.permanent_items(db,user)


def test_inventory_no_balance_mutation(
    inventory_env
):
    db,user,_,_ = inventory_env

    save(db,user,"male_gold",1)

    before = user.lidya

    p.permanent_items(db,user)
    p.permanent_keys(db,user)

    db.commit()
    db.refresh(user)

    assert user.lidya==before
    assert user.lidya_gem==7
