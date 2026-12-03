import pytest

from backend.app import admob_reward_routes as ads


@pytest.fixture(autouse=True)
def defaults(monkeypatch):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_NATIVE_TEST_ENABLED",
        "false"
    )
    monkeypatch.delenv(
        "LIDYACHAT_ADMOB_NATIVE_TEST_USER_IDS",
        raising=False
    )


def test_disabled_by_default():
    result = ads.native_placement_policy("user")

    assert result == {
        "enabled": False,
        "mode": "disabled",
        "placement": "explore",
        "interval": 8,
        "max_slots": 3,
    }


def test_global_switch_alone_not_enough(monkeypatch):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_NATIVE_TEST_ENABLED",
        "true"
    )

    assert not ads.native_placement_policy(
        "user"
    )["enabled"]


def test_allowlist_requires_global_switch(monkeypatch):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_NATIVE_TEST_USER_IDS",
        "user"
    )

    assert not ads.native_placement_policy(
        "user"
    )["enabled"]


def test_authorized_test_user(monkeypatch):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_NATIVE_TEST_ENABLED",
        "true"
    )

    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_NATIVE_TEST_USER_IDS",
        " user, second-user "
    )

    result = ads.native_placement_policy("user")

    assert result["enabled"]
    assert result["mode"] == "test"
    assert result["interval"] == 8
    assert result["max_slots"] == 3

    assert not ads.native_placement_policy(
        "unauthorized"
    )["enabled"]
