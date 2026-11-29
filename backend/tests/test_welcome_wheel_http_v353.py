from datetime import timedelta

import pytest
from fastapi import FastAPI, Depends, Header, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, func
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from backend.app import welcome_wheel as w
from backend.app.models import User
from backend.app.admin_models import AdminRole

from backend.tests.test_welcome_wheel_v1 import (
    NOW, account,
)

STATUS = "/v1/welcome-wheel/status"
SPIN = "/v1/welcome-wheel/spin"
ADMIN = "/v1/admin/welcome-wheel"


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_ENABLED",
        "true"
    )

    monkeypatch.setattr(
        w, "now_utc", lambda: NOW
    )

    engine = create_engine(
        "sqlite://",
        poolclass=StaticPool,
        connect_args={"check_same_thread": False},
    )

    for model in (
        User, AdminRole,
        w.WheelConfig, w.WheelAudit, w.WheelAward,
    ):
        model.__table__.create(engine)

    with Session(engine) as db:
        ids = {
            "da": account(db, role="DA").id,
            "ua": account(db, role="UA").id,
            "male": account(db).id,
            "female": account(db, gender="female").id,
            "old": account(db, age=7).id,
        }

    def local_db():
        with Session(engine) as db:
            yield db

    def test_auth(
        authorization: str | None = Header(default=None),
        db=Depends(w.get_db),
    ):
        tokens = {
            "Bearer test-" + role: uid
            for role, uid in ids.items()
        }

        uid = tokens.get(authorization)
        user = db.get(User, uid) if uid else None

        if not user or not user.is_active:
            raise HTTPException(401, "Invalid test session")

        return user

    app = FastAPI()
    app.dependency_overrides[w.get_db] = local_db
    app.include_router(w.register_auth(test_auth))

    with TestClient(app) as client:
        yield client, engine, ids

    engine.dispose()


def auth(role):
    return {
        "Authorization": "Bearer test-" + role
    }


def activate(client, revision=0, premium=True):
    return client.put(
        ADMIN,
        headers=auth("da"),
        json={
            "revision": revision,
            "mode": "manual",
            "manual_male": "male_dragon",
            "manual_female": "female_phoenix",
            "premium_rewards": premium,
        },
    )


def spin_payload(status):
    return {
        k: status[k]
        for k in (
            "wheel", "week_id",
            "local_day", "revision",
        )
    }


def count_awards(engine):
    with Session(engine) as db:
        return db.scalar(
            select(func.count())
            .select_from(w.WheelAward)
        )


@pytest.mark.parametrize("method,path", [
    ("GET", STATUS),
    ("POST", SPIN),
    ("GET", ADMIN),
    ("PUT", ADMIN),
])
def test_unauthenticated_requests(env, method, path):
    client, engine, _ = env

    response = client.request(method, path)

    assert response.status_code == 401
    assert count_awards(engine) == 0


@pytest.mark.parametrize("role", [
    "male", "female", "ua",
])
def test_non_da_cannot_manage_wheel(env, role):
    client, engine, _ = env

    assert client.get(
        ADMIN, headers=auth(role)
    ).status_code == 403

    response = client.put(
        ADMIN,
        headers=auth(role),
        json={"revision": 0},
    )

    assert response.status_code == 403

    with Session(engine) as db:
        assert db.get(w.WheelConfig, 1) is None


def test_da_premium_activation(env):
    client, engine, _ = env

    assert activate(client).status_code == 200

    response = client.get(
        ADMIN, headers=auth("da")
    )

    assert response.status_code == 200

    data = response.json()

    assert data["settings"]["premium_rewards"] is True
    assert len(data["premium_previews"]) == 10
    assert len(data["previews"]) == 10

    assert count_awards(engine) == 0


@pytest.mark.parametrize("role,wheel", [
    ("male", "male_dragon"),
    ("female", "female_phoenix"),
])
def test_http_award_and_replay(env, role, wheel):
    client, engine, ids = env

    assert activate(client).status_code == 200

    response = client.get(
        STATUS, headers=auth(role)
    )

    assert response.status_code == 200
    assert response.headers["cache-control"] == (
        "private, no-store"
    )
    assert "Authorization" in response.headers["vary"]

    status = response.json()

    assert status["wheel"] == wheel
    assert status["remaining"] == 1
    assert len(status["slots"]) == 8

    data = spin_payload(status)

    first = client.post(
        SPIN, headers=auth(role), json=data
    )

    assert first.status_code == 200
    assert first.headers["cache-control"] == (
        "private, no-store"
    )

    second = client.post(
        SPIN, headers=auth(role), json=data
    )

    assert second.status_code == 200

    a, b = first.json(), second.json()

    assert not a["already_used"]
    assert b["already_used"]
    assert a["award"] == b["award"]
    assert a["award"]["wheel"] == wheel

    assert count_awards(engine) == 1

    with Session(engine) as db:
        user = db.get(User, ids[role])

        assert user.lidya == 500
        assert user.lidya_gem == 7


@pytest.mark.parametrize("extra", [
    {"slot": 7},
    {"asset_key": "forged"},
    {"duration_days": 999},
    {"user_id": "another-user"},
    {"probability": 1},
])
def test_client_cannot_choose_reward(env, extra):
    client, engine, _ = env

    assert activate(client).status_code == 200

    status = client.get(
        STATUS, headers=auth("male")
    ).json()

    data = {
        **spin_payload(status),
        **extra,
    }

    response = client.post(
        SPIN,
        headers=auth("male"),
        json=data,
    )

    assert response.status_code == 422
    assert count_awards(engine) == 0


def test_wrong_gender_wheel_rejected(env):
    client, engine, _ = env

    assert activate(client).status_code == 200

    status = client.get(
        STATUS, headers=auth("male")
    ).json()

    data = spin_payload(status)
    data["wheel"] = "female_phoenix"

    response = client.post(
        SPIN,
        headers=auth("male"),
        json=data,
    )

    assert response.status_code == 409
    assert count_awards(engine) == 0


def test_stale_revision_rejected(env):
    client, engine, _ = env

    assert activate(client).status_code == 200

    status = client.get(
        STATUS, headers=auth("male")
    ).json()

    assert activate(
        client, revision=1, premium=False
    ).status_code == 200

    response = client.post(
        SPIN,
        headers=auth("male"),
        json=spin_payload(status),
    )

    assert response.status_code == 409
    assert count_awards(engine) == 0


def test_kill_switch(env, monkeypatch):
    client, engine, _ = env

    assert activate(client).status_code == 200

    status = client.get(
        STATUS, headers=auth("male")
    ).json()

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_ENABLED",
        "false"
    )

    assert not client.get(
        STATUS, headers=auth("male")
    ).json()["available"]

    response = client.post(
        SPIN,
        headers=auth("male"),
        json=spin_payload(status),
    )

    assert response.status_code == 403
    assert count_awards(engine) == 0


def test_ineligible_account(env):
    client, engine, _ = env

    assert activate(client).status_code == 200

    status = client.get(
        STATUS, headers=auth("male")
    ).json()

    assert not client.get(
        STATUS, headers=auth("old")
    ).json()["available"]

    response = client.post(
        SPIN,
        headers=auth("old"),
        json=spin_payload(status),
    )

    assert response.status_code == 403
    assert count_awards(engine) == 0
