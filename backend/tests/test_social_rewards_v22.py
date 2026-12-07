import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import BigInteger, Integer, create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from backend.app import social_reward_routes as rewards
from backend.app import system_data
from backend.app.db import Base
from backend.app.models import User
from backend.app.admin_models import AdminRole
from backend.app.system_data import LidyaLedger

TABLES = [
    User.__table__,
    AdminRole.__table__,
    LidyaLedger.__table__,
    rewards.SocialRewardClaim.__table__,
    rewards.SocialRewardVisit.__table__
]


def seed(engine):
    Base.metadata.create_all(engine, tables=TABLES)

    with Session(engine) as db:
        for uid, public_id in [
            ("u1", "9000000001"),
            ("u2", "9000000002")
        ]:
            db.add(User(
                id=uid,
                public_id=public_id,
                nickname=uid,
                lidya=0,
                is_active=True
            ))

        db.commit()


@pytest.fixture
def sqlite_db(monkeypatch):
    monkeypatch.setattr(
        LidyaLedger.__table__.c.id,
        "type",
        BigInteger().with_variant(Integer(), "sqlite")
    )

    monkeypatch.setattr(
        system_data, "record", lambda *a, **k: None
    )

    monkeypatch.setenv(
        "LIDYACHAT_SOCIAL_REWARDS_ENABLED", "true"
    )

    engine = create_engine("sqlite://")

    try:
        seed(engine)
        with Session(engine) as db:
            yield db
    finally:
        engine.dispose()


def test_single_credit_and_total(sqlite_db):
    db = sqlite_db

    for channel in rewards.CHANNELS:
        rewards.open_for(db, "u1", channel)
        assert rewards.claim_for(
            db, "u1", channel
        )["amount"] == 100

        assert rewards.claim_for(
            db, "u1", channel
        )["amount"] == 0

    assert db.get(User, "u1").lidya == 300
    assert db.get(User, "u2").lidya == 0

    assert rewards.status_for(
        db, "u1"
    )["earned"] == 300

    rows = list(db.scalars(
        select(LidyaLedger).where(
            LidyaLedger.operation == "social_promotion_reward"
        )
    ))

    assert len(rows) == 3
    assert sum(row.delta for row in rows) == 300


def test_disabled_and_invalid(sqlite_db, monkeypatch):
    db = sqlite_db

    with pytest.raises(HTTPException) as err:
        rewards.claim_for(db, "u1", "invalid")

    assert err.value.status_code == 422

    monkeypatch.setenv(
        "LIDYACHAT_SOCIAL_REWARDS_ENABLED", "false"
    )

    with pytest.raises(HTTPException) as err:
        rewards.claim_for(db, "u1", "tiktok")

    assert err.value.status_code == 403
    assert db.get(User, "u1").lidya == 0


def test_account_isolation(sqlite_db):
    db = sqlite_db

    rewards.open_for(db, "u1", "telegram")
    rewards.open_for(db, "u2", "telegram")

    assert rewards.claim_for(
        db, "u1", "telegram"
    )["amount"] == 100

    assert rewards.claim_for(
        db, "u2", "telegram"
    )["amount"] == 100

    assert db.get(User, "u1").lidya == 100
    assert db.get(User, "u2").lidya == 100


def test_postgres_parallel(monkeypatch):
    if os.getenv("V7_ISOLATED_CONFIRM") != "YES":
        pytest.skip("Isolated PostgreSQL confirmation required")

    url = os.environ["V7_TEST_DATABASE_URL"]
    parsed = make_url(url)

    assert parsed.get_backend_name() == "postgresql"
    assert parsed.host in ("127.0.0.1", "localhost")
    assert parsed.database == "lidya_v7_test"

    schema = "social_v22_" + uuid4().hex[:16]

    monkeypatch.setenv(
        "LIDYACHAT_SOCIAL_REWARDS_ENABLED", "true"
    )

    monkeypatch.setattr(
        system_data, "record", lambda *a, **k: None
    )

    admin = create_engine(url)

    with admin.begin() as conn:
        conn.execute(text(f'CREATE SCHEMA "{schema}"'))

    engine = create_engine(
        url,
        connect_args={
            "options": f"-csearch_path={schema}"
        },
        pool_size=8,
        max_overflow=2
    )

    try:
        seed(engine)
        barrier = Barrier(6)

        def claim(channel):
            with Session(engine) as db:
                barrier.wait(timeout=30)
                rewards.open_for(db, "u1", channel)
                return rewards.claim_for(db, "u1", channel)

        channels = list(rewards.CHANNELS) * 2

        with ThreadPoolExecutor(max_workers=6) as pool:
            results = list(pool.map(claim, channels))

        assert sum(r["amount"] for r in results) == 300

        with Session(engine) as db:
            assert db.get(User, "u1").lidya == 300
            assert rewards.status_for(db, "u1")["earned"] == 300

            rows = list(db.scalars(
                select(LidyaLedger).where(
                    LidyaLedger.operation ==
                    "social_promotion_reward"
                )
            ))

            assert len(rows) == 3
            assert sum(row.delta for row in rows) == 300

    finally:
        engine.dispose()

        with admin.begin() as conn:
            conn.execute(text(
                f'DROP SCHEMA "{schema}" CASCADE'
            ))

        admin.dispose()


def test_inactive_user(sqlite_db):
    db = sqlite_db
    user = db.get(User, "u1")
    user.is_active = False
    db.commit()

    with pytest.raises(HTTPException) as err:
        rewards.claim_for(db, "u1", "tiktok")

    assert err.value.status_code == 403
    assert db.get(User, "u1").lidya == 0
    assert rewards.status_for(db, "u1")["earned"] == 0


def test_missing_user(sqlite_db):
    db = sqlite_db

    with pytest.raises(HTTPException) as err:
        rewards.claim_for(db, "missing", "telegram")

    assert err.value.status_code == 403


def test_balance_overflow(sqlite_db):
    db = sqlite_db
    rewards.open_for(db, "u1", "instagram")
    user = db.get(User, "u1")
    user.lidya = 9223372036854775807
    db.commit()

    with pytest.raises(HTTPException) as err:
        rewards.claim_for(db, "u1", "instagram")

    assert err.value.status_code == 409
    assert db.get(User, "u1").lidya == 9223372036854775807
    assert rewards.status_for(db, "u1")["earned"] == 0


def test_failed_commit_rolls_back(sqlite_db, monkeypatch):
    db = sqlite_db
    rewards.open_for(db, "u1", "telegram")

    def failure():
        raise RuntimeError("Simulated commit failure")

    monkeypatch.setattr(db, "commit", failure)

    with pytest.raises(RuntimeError):
        rewards.claim_for(db, "u1", "telegram")

    assert db.get(User, "u1").lidya == 0
    assert rewards.status_for(db, "u1")["earned"] == 0


def test_public_contact_routes():
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from backend.app.contact_public import router

    app = FastAPI()
    app.include_router(router)

    with TestClient(app) as client:
        web = client.get(
            "/contact/website",
            follow_redirects=False
        )

        assert web.status_code == 302
        assert web.headers["location"] == (
            "https://www.lidyachat.com/"
        )

        fixed = client.get(
            "/contact/website?url=https://example.com",
            follow_redirects=False
        )

        assert fixed.headers["location"] == (
            "https://www.lidyachat.com/"
        )

        phone = client.get("/contact/call")

        assert phone.status_code == 200
        assert 'href="tel:08502418453"' in phone.text
        assert "https://wa.me/908502418453" in phone.text
        assert phone.headers["cache-control"] == "no-store"
        assert "<script" not in phone.text


def test_locked_rewards_and_channel_isolation(sqlite_db):
    db = sqlite_db

    for channel in rewards.CHANNELS:
        assert not rewards.status_for(
            db, "u1"
        )["channels"][channel]["opened"]

        with pytest.raises(HTTPException) as err:
            rewards.claim_for(db, "u1", channel)

        assert err.value.status_code == 403

    assert db.get(User, "u1").lidya == 0

    for _ in range(3):
        assert rewards.open_for(
            db, "u1", "tiktok"
        )["opened"] is True

    assert db.get(User, "u1").lidya == 0

    status = rewards.status_for(db, "u1")

    assert status["channels"]["tiktok"]["opened"]
    assert not status["channels"]["instagram"]["opened"]
    assert not status["channels"]["telegram"]["opened"]

    for uid, channel in [
        ("u1", "instagram"),
        ("u1", "telegram"),
        ("u2", "tiktok")
    ]:
        with pytest.raises(HTTPException) as err:
            rewards.claim_for(db, uid, channel)

        assert err.value.status_code == 403

    assert rewards.claim_for(
        db, "u1", "tiktok"
    )["amount"] == 100

    assert rewards.claim_for(
        db, "u1", "tiktok"
    )["amount"] == 0

    assert db.get(User, "u1").lidya == 100
    assert db.get(User, "u2").lidya == 0


def test_legacy_claim_preserved(sqlite_db):
    db = sqlite_db

    db.add(rewards.SocialRewardClaim(
        user_id="u1",
        channel="telegram",
        amount=100
    ))

    db.get(User, "u1").lidya = 100
    db.commit()

    status = rewards.status_for(db, "u1")

    assert status["channels"]["telegram"]["claimed"]
    assert status["channels"]["telegram"]["opened"]

    assert rewards.claim_for(
        db, "u1", "telegram"
    )["amount"] == 0

    assert db.get(User, "u1").lidya == 100
