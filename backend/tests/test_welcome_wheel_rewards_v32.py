import pytest

from backend.app import welcome_wheel_rewards as r
from backend.app.welcome_wheel_rotation import WHEELS
from backend.app.welcome_cosmetics import catalog as packages


def test_fifty_unique_rewards():
    items = r.catalog()
    assert len(items) == 50
    assert len({i["asset_key"] for i in items}) == 50
    assert len({i["preview_asset"] for i in items}) == 50


@pytest.mark.parametrize("wheel", WHEELS)
def test_independent_collection(wheel):
    items = r.rewards_for_wheel(wheel)
    assert len(items) == 5
    assert {i["type"] for i in items} == set(r.KINDS)

    for item in items:
        assert item["gender"] == WHEELS[wheel]
        assert item["wheel"] == wheel
        assert item["exclusive"]
        assert not item["shop_available"]
        assert not item["permanent"]
        assert item["source"] == "welcome_wheel"
        assert not item["artwork_ready"]
        assert not item["preview_ready"]
        assert r.find_reward(
            item["asset_key"], item["type"]
        ) == item


def test_package_catalog_unchanged():
    old = packages()
    assert len(old) == 22

    assert {i["asset_key"] for i in old}.isdisjoint(
        i["asset_key"] for i in r.catalog()
    )


def test_invalid_rewards():
    assert r.rewards_for_wheel("invalid") == []
    assert r.find_reward("invalid", "frame") is None

    item = r.catalog()[0]
    assert r.find_reward(item["asset_key"], "invalid") is None


def test_distinct_collection_motifs():
    assert set(r.COLLECTIONS) == set(WHEELS)
    assert len({
        row[2] for row in r.COLLECTIONS.values()
    }) == 10
