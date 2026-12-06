from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock
import json
import pytest

from backend.app import wheel_live_v4 as wheel

@pytest.mark.parametrize("seconds,expected,display",[
    (5, True, 5),
    (4, True, 4),
    (3, True, 3),
    (2, True, 2),
    (1, True, 1),
    (0.001, True, 1),
    (0, False, 0),
    (-0.001, False, 0),
])
def test_final_second(monkeypatch, seconds, expected, display):

    now = datetime.now(timezone.utc)

    monkeypatch.setattr(wheel, "now", lambda:now)

    row = SimpleNamespace(
        id="timing-test",
        status="open",
        started_at=now-timedelta(seconds=20),
        ends_at=now+timedelta(seconds=seconds),
        result_key=None,
        state_data=json.dumps({
            "version":wheel.rules.VERSION,
            "weights":wheel.rules.WEIGHTS,
            "multipliers":wheel.rules.MULTIPLIERS
        })
    )

    user = SimpleNamespace(
        id="test-user",
        lidya=1000
    )

    db = MagicMock()
    db.scalars.return_value = []

    result = wheel.response(db,row,user)

    assert result["betting_open"] is expected
    assert result["remaining_seconds"] == display
    assert result["lock_seconds"] == 0

    if expected:
        assert result["totals"] is None


@pytest.mark.parametrize("seconds,accepted", [
    (5, True),
    (1, True),
    (0.001, True),
    (0, False),
    (-0.001, False),
])
def test_bet_deadline(monkeypatch, seconds, accepted):
    from uuid import uuid4
    from fastapi import HTTPException

    now = datetime.now(timezone.utc)

    row = SimpleNamespace(
        id="test-round",
        status="open",
        ends_at=now+timedelta(seconds=seconds),
        state_data=json.dumps({
            "version":wheel.rules.VERSION,
            "weights":wheel.rules.WEIGHTS,
            "multipliers":wheel.rules.MULTIPLIERS
        })
    )

    user = SimpleNamespace(id="test-user",lidya=1000)

    payload = wheel.BetRequest(
        round_id=row.id,
        request_id=uuid4(),
        choice=next(iter(wheel.rules.WEIGHTS)),
        amount=100
    )

    db=MagicMock()
    db.get.return_value=None
    db.scalar.return_value=user

    monkeypatch.setattr(wheel,"now",lambda:now)
    monkeypatch.setattr(wheel,"lock",lambda db:None)
    monkeypatch.setattr(wheel,"get_round",lambda db:row)

    if accepted:
        result=wheel.place_bet(db,user,payload)
        assert result["ok"]
        assert user.lidya==900
        assert db.add.call_count==2

        db.get.return_value=SimpleNamespace(
            round_id=row.id,
            choice=payload.choice,
            amount=payload.amount
        )

        db.scalar.return_value=900

        replay=wheel.place_bet(db,user,payload)

        assert replay["replayed"]
        assert user.lidya==900
        assert db.add.call_count==2
    else:
        with pytest.raises(HTTPException) as error:
            wheel.place_bet(db,user,payload)

        assert error.value.status_code==409
        assert user.lidya==1000
        db.add.assert_not_called()
