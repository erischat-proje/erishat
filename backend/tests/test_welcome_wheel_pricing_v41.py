from itertools import combinations

import pytest

from backend.app import welcome_wheel as w
from backend.app import welcome_wheel_pricing as p
from backend.app.welcome_wheel_rewards import rewards_for_wheel

PRICES = {
    "male_bronze":10000,
    "female_bronze":10000,
    "male_silver":20000,
    "female_silver":20000,
    "male_gold":30000,
    "female_gold":30000,
    "male_dragon":50000,
    "female_phoenix":50000,
    "male_conqueror":100000,
    "female_empress":100000,
}


def assets(wheel):
    return [
        item["asset_key"]
        for item in rewards_for_wheel(wheel)
    ]


@pytest.mark.parametrize("wheel", list(PRICES))
@pytest.mark.parametrize("count", range(6))
def test_all_collection_prices(wheel,count):
    expected = (
        PRICES[wheel]*2**count
        if count < 5 else None
    )

    assert p.price_for_count(
        wheel,count
    ) == expected

    quote = p.collection_quote(
        wheel,assets(wheel)[:count]
    )

    assert quote["current_price"] == expected
    assert quote["owned_count"] == count
    assert quote["permanent"] is True
    assert quote["price_reset"] is False
    assert quote["reward_duration_days"] is None
    assert quote["remaining_rewards"] == 5-count
    assert quote["completed"] == (count == 5)
    assert quote["free_spins"] == 0


@pytest.mark.parametrize("wheel", list(PRICES))
def test_every_ownership_combination(wheel):
    config = w.Settings()
    keys = assets(wheel)

    for count in range(6):
        for owned in combinations(keys,count):
            slots = p.paid_slots_for(
                wheel,config,owned
            )

            remaining = {
                s["asset_key"] for s in slots
            }

            assert remaining == (
                set(keys)-set(owned)
            )

            assert all(
                s["permanent"] is True
                and s["duration_days"] is None
                for s in slots
            )

            assert len({
                s["slot"] for s in slots
            }) == len(slots)

            if slots:
                assert abs(sum(
                    s["probability"] for s in slots
                )-1) < 0.000001
            else:
                assert count == 5


@pytest.mark.parametrize("gender", [
    "male","female"
])
def test_gender_collection_visibility(gender):
    wheels = p.wheels_for_gender(gender)

    assert len(wheels) == 5

    assert all(
        w.WHEELS[wheel] == gender
        for wheel in wheels
    )

    assert sum(
        len(assets(wheel))
        for wheel in wheels
    ) == 25


@pytest.mark.parametrize("gender", [
    "male","female"
])
def test_total_collection_cost(gender):
    total = sum(
        p.price_for_count(wheel,count)
        for wheel in p.wheels_for_gender(gender)
        for count in range(5)
    )

    assert total == 6510000


def test_independent_collection_progress():
    bronze = p.collection_quote(
        "male_bronze",
        assets("male_bronze")[:3]
    )

    silver = p.collection_quote(
        "male_silver",[]
    )

    assert bronze["current_price"] == 80000
    assert silver["current_price"] == 20000

    assert not bronze["price_reset"]
    assert not silver["price_reset"]


@pytest.mark.parametrize("count", [
    -1,6,100,True,False,None,1.5,"1"
])
def test_invalid_progress(count):
    with pytest.raises(ValueError):
        p.price_for_count("male_gold",count)


def test_invalid_wheel():
    with pytest.raises(ValueError):
        p.price_for_count("invalid",0)


def test_cross_collection_ownership():
    with pytest.raises(ValueError):
        p.collection_quote(
            "male_bronze",
            assets("male_silver")[:1]
        )


def test_duplicate_ownership():
    key = assets("male_gold")[0]

    with pytest.raises(ValueError):
        p.collection_quote(
            "male_gold",[key,key]
        )


def test_custom_weights():
    config = w.Settings(
        weights={
            "male_dragon":[1,2,3,4,5,6,7,8]
        }
    ).validate_policy()

    slots = p.paid_slots_for(
        "male_dragon",config
    )

    assert [
        s["weight"] for s in slots
    ] == [1,2,3,4,5,6,7,8]

    remaining = p.paid_slots_for(
        "male_dragon",config,
        assets("male_dragon")[:1]
    )

    assert abs(sum(
        s["probability"] for s in remaining
    )-1) < 0.000001


def test_unknown_gender():
    assert p.wheels_for_gender("unspecified") == ()
    assert p.wheels_for_gender(None) == ()


def test_legacy_v3_unchanged():
    config = w.Settings()

    for wheel in w.WHEELS:
        slots = w.premium_slots_for(
            wheel,config
        )

        assert [
            s["duration_days"] for s in slots
        ] == [1,1,1,1,3,3,3,3]
