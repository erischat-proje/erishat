import pytest

from backend.app import admob_reward_routes as ads


@pytest.fixture(autouse=True)
def defaults(monkeypatch):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_BANNER_TEST_ENABLED",
        "false"
    )
    monkeypatch.delenv(
        "LIDYACHAT_ADMOB_BANNER_TEST_USER_IDS",
        raising=False
    )


@pytest.mark.parametrize(
    "enabled,allowlist,user,expected",
    [
        ("false", "", "a", False),
        ("true", "", "a", False),
        ("false", "a", "a", False),
        ("true", "a,b", "a", True),
        ("true", " a , b ", "b", True),
        ("true", "a,b", "c", False),
        ("yes", "a", "a", False),
    ]
)
def test_banner_policy(
    monkeypatch, enabled, allowlist,
    user, expected
):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_BANNER_TEST_ENABLED",
        enabled
    )

    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_BANNER_TEST_USER_IDS",
        allowlist
    )

    assert ads.banner_placement_policy(user) == {
        "enabled": expected,
        "mode": "test" if expected else "disabled",
        "placement": "explore",
        "max_session_seconds": 60,
    }
