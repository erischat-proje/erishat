from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

from backend.app import cosmetic_routes as routes
from backend.app import vip_privileges
from backend.app import vip_spending


@pytest.fixture
def rental(monkeypatch):
    user = SimpleNamespace(id="admob-rent-test", lidya=6000)
    wallet = SimpleNamespace(balance=100)
    db = MagicMock()
    db.scalar.return_value = user
    db.get.return_value = wallet

    monkeypatch.setattr(
        routes, "find_asset",
        lambda *a: {"gender": None}
    )
    monkeypatch.setattr(
        routes, "entry_style",
        lambda *a: "male"
    )
    monkeypatch.setattr(
        routes, "permanent_cosmetic",
        lambda *a: False
    )
    monkeypatch.setattr(
        routes, "get_lease",
        lambda *a: None
    )
    monkeypatch.setattr(
        vip_privileges, "coupon_price",
        lambda db, uid, price, consume=False: price
    )

    spending = MagicMock()
    monkeypatch.setattr(
        vip_spending, "record_spend", spending
    )

    return user, wallet, db, spending


def rent(rental, amount=0, expected=5200):
    user, wallet, db, spending = rental

    payload = routes.CosmeticRent(
        cosmetic_type="bubble",
        asset_key="test-bubble",
        months=1,
        expected_price=expected,
        ad_reward_spend=amount
    )
    return routes.rent_cosmetic(payload, user, db)


def test_normal_purchase_unchanged(rental):
    user, wallet, db, spending = rental
    result = rent(rental)

    assert result["ok"]
    assert user.lidya == 800
    assert wallet.balance == 100
    spending.assert_called_once_with(
        db, user.id, 5200, "cosmetic"
    )


def test_mixed_payment(rental):
    user, wallet, db, spending = rental
    result = rent(rental, 100)

    assert result["ad_reward_spent"] == 100
    assert result["normal_spent"] == 5100
    assert wallet.balance == 0
    assert user.lidya == 900
    spending.assert_called_once_with(
        db, user.id, 5100, "cosmetic"
    )
    db.commit.assert_called_once()


def test_full_ad_reward_payment(rental):
    user, wallet, db, spending = rental
    wallet.balance = 5200
    user.lidya = 0

    result = rent(rental, 5200)

    assert result["normal_spent"] == 0
    assert wallet.balance == 0
    assert user.lidya == 0
    spending.assert_not_called()


@pytest.mark.parametrize(
    "amount,expected",
    [
        (101, 5200),
        (5201, 5200),
        (100, None),
        (100, 5199),
    ]
)
def test_invalid_payment_no_credit_loss(
    rental, amount, expected
):
    user, wallet, db, spending = rental

    with pytest.raises(HTTPException):
        rent(rental, amount, expected)

    assert wallet.balance == 100
    assert user.lidya == 6000
    db.commit.assert_not_called()
    spending.assert_not_called()


def test_insufficient_normal_balance(rental):
    user, wallet, db, spending = rental
    user.lidya = 10

    with pytest.raises(HTTPException):
        rent(rental, 100)

    assert wallet.balance == 100
    assert user.lidya == 10
    db.commit.assert_not_called()


def test_missing_ad_wallet(rental):
    user, wallet, db, spending = rental
    db.get.return_value = None

    with pytest.raises(HTTPException):
        rent(rental, 100)

    assert user.lidya == 6000
    db.commit.assert_not_called()


@pytest.mark.parametrize(
    "flag",
    ["vip", "free", "task_only", "relationship"]
)
def test_restricted_wallet_forbidden_products(
    rental, monkeypatch, flag
):
    user, wallet, db, spending = rental

    monkeypatch.setattr(
        routes, "find_asset",
        lambda *a: {
            "gender": None,
            flag: True
        }
    )

    with pytest.raises(HTTPException) as error:
        rent(rental, 100)

    assert error.value.status_code == 403
    assert user.lidya == 6000
    assert wallet.balance == 100

    db.commit.assert_not_called()
    spending.assert_not_called()


def test_failed_reward_payment_preserves_coupon(
    rental, monkeypatch
):
    user, wallet, db, spending = rental

    consume_calls = []

    def coupon(db, uid, price, consume=False):
        if consume:
            consume_calls.append(uid)
        return price

    monkeypatch.setattr(
        vip_privileges, "coupon_price", coupon
    )

    with pytest.raises(HTTPException):
        rent(rental, 101)

    assert consume_calls == []
    assert user.lidya == 6000
    assert wallet.balance == 100
    db.commit.assert_not_called()
