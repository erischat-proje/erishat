from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi import Response

from backend.app import admob_exemptions as ex
from backend.app import admob_reward_routes as ads


@pytest.fixture(autouse=True)
def defaults(monkeypatch):
    for name in (
        "LIDYACHAT_ADMOB_VIP_EXEMPT_MIN",
        "LIDYACHAT_ADMOB_NOBILITY_EXEMPT_MIN",
    ):
        monkeypatch.delenv(
            name, raising=False
        )

    for kind in ("NATIVE", "BANNER"):
        monkeypatch.setenv(
            f"LIDYACHAT_ADMOB_{kind}_TEST_ENABLED",
            "true"
        )

        monkeypatch.setenv(
            f"LIDYACHAT_ADMOB_{kind}_TEST_USER_IDS",
            "member"
        )


@pytest.fixture
def membership(monkeypatch):
    vip = MagicMock(
        return_value={"level": 0}
    )

    noble = MagicMock(return_value=0)

    monkeypatch.setattr(
        ex.vip_membership,
        "status_view", vip
    )

    monkeypatch.setattr(
        ex.nobility_policy,
        "active_rank", noble
    )

    return vip, noble


def user(active=True):
    return SimpleNamespace(
        id="member",
        is_active=active
    )


@pytest.fixture(params=["native", "banner"])
def policy(request):
    fn = getattr(
        ads,
        request.param + "_placement_policy"
    )

    return fn("member")


def test_standard_user(policy, membership):
    db = MagicMock()

    assert ex.apply_passive_exemptions(
        db, user(), policy
    ) == policy

    membership[0].assert_called_once_with(
        db, "member"
    )

    membership[1].assert_called_once_with(
        db, "member"
    )


@pytest.mark.parametrize("level", range(1, 13))
def test_all_vip_levels_exempt(
    policy, membership, level
):
    membership[0].return_value = {
        "level": level
    }

    result = ex.apply_passive_exemptions(
        MagicMock(), user(), policy
    )

    assert result["enabled"] is False
    assert result["mode"] == "disabled"
    assert result["reason"] == "vip_exempt"


@pytest.mark.parametrize("rank", range(1, 5))
def test_all_nobility_ranks_exempt(
    policy, membership, rank
):
    membership[1].return_value = rank

    result = ex.apply_passive_exemptions(
        MagicMock(), user(), policy
    )

    assert not result["enabled"]
    assert result["reason"] == "nobility_exempt"


def test_inactive_account(
    policy, membership
):
    result = ex.apply_passive_exemptions(
        MagicMock(),
        user(False),
        policy
    )

    assert not result["enabled"]
    assert result["reason"] == "inactive_account"

    membership[0].assert_not_called()
    membership[1].assert_not_called()


def test_disabled_policy_not_reenabled(
    policy, membership
):
    policy = {
        **policy,
        "enabled": False,
        "mode": "disabled"
    }

    assert ex.apply_passive_exemptions(
        MagicMock(), user(), policy
    ) == policy

    membership[0].assert_not_called()
    membership[1].assert_not_called()


def test_configurable_vip_threshold(
    policy, membership, monkeypatch
):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_VIP_EXEMPT_MIN",
        "5"
    )

    membership[0].return_value = {
        "level": 4
    }

    assert ex.apply_passive_exemptions(
        MagicMock(), user(), policy
    )["enabled"]

    membership[0].return_value = {
        "level": 5
    }

    assert not ex.apply_passive_exemptions(
        MagicMock(), user(), policy
    )["enabled"]


def test_configurable_nobility_threshold(
    policy, membership, monkeypatch
):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_NOBILITY_EXEMPT_MIN",
        "3"
    )

    membership[1].return_value = 2

    assert ex.apply_passive_exemptions(
        MagicMock(), user(), policy
    )["enabled"]

    membership[1].return_value = 3

    assert not ex.apply_passive_exemptions(
        MagicMock(), user(), policy
    )["enabled"]


@pytest.mark.parametrize(
    "value", ["-1", "13", "bad", "", "1.5"]
)
def test_bad_configuration_fails_closed(
    policy, membership, monkeypatch, value
):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_VIP_EXEMPT_MIN",
        value
    )

    result = ex.apply_passive_exemptions(
        MagicMock(), user(), policy
    )

    assert not result["enabled"]
    assert result["reason"] == \
        "configuration_invalid"


def test_zero_disables_exemption(
    policy, membership, monkeypatch
):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_VIP_EXEMPT_MIN",
        "0"
    )

    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_NOBILITY_EXEMPT_MIN",
        "0"
    )

    assert ex.apply_passive_exemptions(
        MagicMock(), user(), policy
    )["enabled"]

    membership[0].assert_not_called()
    membership[1].assert_not_called()


@pytest.mark.parametrize("kind", ["native", "banner"])
def test_authenticated_endpoint_exemption(
    kind, membership
):
    path = f"/v1/admob/{kind}/policy"

    if not any(
        getattr(r, "path", None) == path
        for r in ads.router.routes
    ):
        ads.register_auth(lambda: None)

    endpoint = next(
        r.endpoint for r in ads.router.routes
        if getattr(r, "path", None) == path
        and "GET" in r.methods
    )

    membership[0].return_value = {
        "level": 1
    }

    response = Response()

    result = endpoint(
        user=user(),
        response=response,
        db=MagicMock()
    )

    assert not result["enabled"]
    assert result["reason"] == "vip_exempt"

    assert response.headers[
        "cache-control"
    ] == "no-store"


def test_membership_failure_fails_closed(
    policy, membership
):
    membership[0].return_value = {
        "level": None
    }

    result = ex.apply_passive_exemptions(
        MagicMock(), user(), policy
    )

    assert not result["enabled"]
