import ast
import re

from pathlib import Path

import pytest
from pydantic import ValidationError

from backend.app.cosmetic_routes import CosmeticRent


APP = Path(__file__).resolve().parents[1] / "app"


def test_restricted_wallet_source_boundary():
    allowed = {
        "admob_reward_routes.py",
        "cosmetic_routes.py",
    }

    references = set()

    pattern = re.compile(
        r"\bAdmobRestrictedWallet\b"
        r"|\badmob_restricted_wallets_v15\b"
        r"|\bad_reward_spend\b"
    )

    for path in APP.rglob("*.py"):
        if pattern.search(path.read_text()):
            references.add(
                path.relative_to(APP).as_posix()
            )

    assert references == allowed, (
        "Restricted wallet boundary changed",
        references - allowed
    )


def test_total_balance_is_read_only():
    calls = []

    for path in APP.rglob("*.py"):
        tree = ast.parse(path.read_text())

        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue

            fn = node.func

            if (
                isinstance(fn, ast.Name)
                and fn.id == "total_lidya"
            ) or (
                isinstance(fn, ast.Attribute)
                and fn.attr == "total_lidya"
            ):
                calls.append(
                    path.relative_to(APP).as_posix()
                )

    assert calls == ["main.py"]


@pytest.mark.parametrize(
    "amount",
    [-1, True, False, "100", 1.5, None]
)
def test_invalid_reward_spend_types(amount):
    with pytest.raises(ValidationError):
        CosmeticRent(
            cosmetic_type="bubble",
            asset_key="test-bubble",
            months=1,
            expected_price=5200,
            ad_reward_spend=amount
        )


def test_reward_spending_requires_explicit_amount():
    payload = CosmeticRent(
        cosmetic_type="bubble",
        asset_key="test-bubble",
        months=1,
        expected_price=5200,
    )

    assert payload.ad_reward_spend == 0
