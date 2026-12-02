from types import SimpleNamespace
from unittest.mock import MagicMock

from backend.app.admob_reward_routes import (
    total_lidya,
    AdmobRestrictedWallet,
)


def test_total_balance():
    db = MagicMock()
    user = SimpleNamespace(id="test-user", lidya=1000)
    db.get.return_value = SimpleNamespace(balance=5)

    assert total_lidya(db, user) == 1005
    assert user.lidya == 1000

    db.get.assert_called_once_with(
        AdmobRestrictedWallet, "test-user"
    )


def test_normal_balance():
    db = MagicMock()
    db.get.return_value = None
    user = SimpleNamespace(id="test-user", lidya=1000)

    assert total_lidya(db, user) == 1000


def test_reward_only():
    db = MagicMock()
    db.get.return_value = SimpleNamespace(balance=25)
    user = SimpleNamespace(id="test-user", lidya=0)

    assert total_lidya(db, user) == 25
    assert user.lidya == 0
