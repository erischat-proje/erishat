from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

from backend.app import admob_reward_routes as ads

NONCE = "a" * 32
UID = "admob-status-test"


@pytest.fixture
def records():
    now = datetime.now(timezone.utc)

    claim = SimpleNamespace(
        user_id=UID,
        consumed_at=None,
        expires_at=now+timedelta(minutes=5),
        transaction_id="abcdef123456"
    )

    reward = SimpleNamespace(
        user_id=UID,
        amount=5
    )

    db = MagicMock()

    db.get.side_effect=lambda model,key: (
        claim if model is ads.AdmobClaim else reward
    )

    return db,claim,reward


def test_pending(records):
    db,claim,reward=records

    assert ads.claim_status_for(db,UID,NONCE)=={
        "status":"pending",
        "reward":0
    }


def test_verified_reward(records):
    db,claim,reward=records
    claim.consumed_at=datetime.now(timezone.utc)

    assert ads.claim_status_for(db,UID,NONCE)=={
        "status":"credited",
        "reward":5
    }

    db.commit.assert_not_called()


def test_preview_never_confirmed_as_paid(records):
    db,claim,reward=records
    claim.consumed_at=datetime.now(timezone.utc)
    db.get.side_effect=[claim,None]

    assert ads.claim_status_for(db,UID,NONCE)=={
        "status":"no_credit",
        "reward":0
    }


def test_other_account_forbidden(records):
    db,claim,reward=records

    with pytest.raises(HTTPException) as exc:
        ads.claim_status_for(db,"other-user",NONCE)

    assert exc.value.status_code==404


def test_expired_claim(records):
    db,claim,reward=records
    claim.expires_at=(
        datetime.now(timezone.utc)
        -timedelta(seconds=5)
    )

    assert ads.claim_status_for(db,UID,NONCE)=={
        "status":"expired",
        "reward":0
    }


def test_invalid_claim_code(records):
    db,claim,reward=records

    with pytest.raises(HTTPException) as exc:
        ads.claim_status_for(db,UID,"invalid")

    assert exc.value.status_code==422
    db.get.assert_not_called()


def test_other_users_reward_not_confirmed(records):
    db,claim,reward=records
    claim.consumed_at=datetime.now(timezone.utc)
    reward.user_id="other-user"

    assert ads.claim_status_for(db,UID,NONCE)=={
        "status":"no_credit",
        "reward":0
    }
