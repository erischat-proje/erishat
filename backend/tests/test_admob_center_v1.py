import base64
import os
import time

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec

from fastapi import HTTPException
from pydantic import ValidationError

from sqlalchemy import create_engine, select, func, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from starlette.requests import Request

from backend.app import admob_reward_routes as ads
from backend.app.admin_models import AdminRole
from backend.app.db import Base
from backend.app.models import User
from backend.app.system_data import LidyaLedger


TABLES = [
    User.__table__,
    AdminRole.__table__,
    LidyaLedger.__table__,
    ads.AdmobClaim.__table__,
    ads.AdmobReward.__table__,
    ads.AdmobRestrictedWallet.__table__,
    ads.AdmobCenterChange.__table__,
]


def setup_users(db):
    for name, public_id in [
        ("owner", "9000000001"),
        ("other-da", "9000000002"),
        ("ordinary", "9000000003"),
        ("fa", "9000000004"),
        ("ua", "9000000005"),
        ("sa", "9000000006"),
    ]:
        db.add(User(
            id=name,
            public_id=public_id,
            nickname=name,
            is_active=True,
            lidya=100,
        ))

    db.flush()

    for name, role in [
        ("owner", "DA"),
        ("other-da", "DA"),
        ("fa", "FA"),
        ("ua", "UA"),
        ("sa", "SA"),
    ]:
        db.add(AdminRole(
            user_id=name,
            role=role,
        ))

    db.commit()


@pytest.fixture(autouse=True)
def flags(monkeypatch):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_CENTER_ENABLED", "true"
    )
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_REWARDS_ENABLED", "true"
    )
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_ALL_USERS_ENABLED", "true"
    )
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_SSV_VERIFY_ONLY", "false"
    )
    monkeypatch.setattr(
        ads.settings,
        "security_owner_public_id",
        "9000000001"
    )


@pytest.fixture
def db(monkeypatch):
    from sqlalchemy import BigInteger, Integer

    monkeypatch.setattr(
        LidyaLedger.__table__.c.id,
        "type",
        BigInteger().with_variant(Integer(), "sqlite")
    )

    engine = create_engine("sqlite:///:memory:")

    Base.metadata.create_all(
        engine, tables=TABLES
    )

    with Session(engine) as session:
        setup_users(session)
        yield session

    engine.dispose()


def payload(paused=True, revision=0):
    return ads.AdmobCenterUpdate(
        paused=paused,
        revision=revision,
        reason="Automated security test"
    )


def endpoint(path, method):
    if not any(
        getattr(r, "path", None) == path
        for r in ads.router.routes
    ):
        ads.register_auth(lambda: None)

    return next(
        r.endpoint for r in ads.router.routes
        if getattr(r, "path", None) == path
        and method in r.methods
    )


@pytest.mark.parametrize(
    "name",
    ["ordinary", "other-da", "fa", "ua", "sa"]
)
def test_non_owner_denied(db, name):
    user = db.get(User, name)

    read = endpoint(
        "/v1/admob/admin/center", "GET"
    )

    write = endpoint(
        "/v1/admob/admin/center", "PUT"
    )

    with pytest.raises(HTTPException) as error:
        read(user=user, db=db)

    assert error.value.status_code == 403

    with pytest.raises(HTTPException) as error:
        write(payload(), user=user, db=db)

    assert error.value.status_code == 403

    assert ads.center_latest(db) is None


def test_owner_pause_and_resume(db):
    owner = db.get(User, "owner")

    result = ads.center_update(
        db, owner, payload()
    )

    assert result["paused"] is True
    assert ads.new_claims_paused(db)

    revision = result["revision"]

    result = ads.center_update(
        db, owner,
        payload(False, revision)
    )

    assert result["paused"] is False
    assert not ads.new_claims_paused(db)

    assert len(result["history"]) == 2


def test_stale_revision_rejected(db):
    owner = db.get(User, "owner")

    ads.center_update(db, owner, payload())

    with pytest.raises(HTTPException) as error:
        ads.center_update(
            db, owner, payload(False, 0)
        )

    assert error.value.status_code == 409


def test_disabled_center(db, monkeypatch):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_CENTER_ENABLED", "false"
    )

    with pytest.raises(HTTPException) as error:
        ads.require_center_owner(
            db, db.get(User, "owner")
        )

    assert error.value.status_code == 503
    assert not ads.new_claims_paused(db)


def test_role_revocation(db):
    owner = db.get(User, "owner")
    role = db.get(AdminRole, "owner")

    role.role = "FA"
    db.commit()

    with pytest.raises(HTTPException) as error:
        ads.center_update(db, owner, payload())

    assert error.value.status_code == 403


def test_inactive_owner_denied(db):
    owner = db.get(User, "owner")
    owner.is_active = False

    db.commit()

    with pytest.raises(HTTPException) as error:
        ads.center_update(db, owner, payload())

    assert error.value.status_code == 403


@pytest.mark.parametrize(
    "bad",
    [
        {"paused": "false", "revision": 0,
         "reason": "test"},
        {"paused": True, "revision": -1,
         "reason": "test"},
        {"paused": True, "revision": 0,
         "reason": "x"},
        {"paused": True, "revision": 0,
         "reason": "test", "reward_amount": 10000},
    ]
)
def test_invalid_settings_rejected(bad):
    with pytest.raises(ValidationError):
        ads.AdmobCenterUpdate(**bad)


def test_pause_status_and_existing_ssv(db, monkeypatch):
    user = db.get(User, "ordinary")
    owner = db.get(User, "owner")

    create = endpoint(
        "/v1/admob/claim", "POST"
    )

    status = endpoint(
        "/v1/admob/status", "GET"
    )

    claim = create(db=db, user=user)

    ads.center_update(db, owner, payload())

    assert status(
        user=user, db=db
    )["rewards_enabled"] is False

    with pytest.raises(HTTPException) as error:
        create(db=db, user=user)

    assert error.value.status_code == 503

    private = ec.generate_private_key(
        ec.SECP256R1()
    )

    monkeypatch.setattr(
        ads, "_keyset",
        lambda: {"42": private.public_key()}
    )

    content = (
        "ad_unit=" + ads.AD_UNIT.split("/")[-1]
        + "&custom_data=" + claim.custom_data
        + "&reward_amount=5&reward_item=Lidya"
        + f"&timestamp={int(time.time()*1000)}"
        + "&transaction_id=abcdef000099"
        + "&user_id=ordinary"
    )

    signature = base64.urlsafe_b64encode(
        private.sign(
            content.encode(),
            ec.ECDSA(hashes.SHA256())
        )
    ).rstrip(b"=").decode()

    raw = (
        content + "&signature=" + signature
        + "&key_id=42"
    ).encode()

    request = Request({
        "type": "http",
        "method": "GET",
        "path": "/v1/admob/ssv",
        "query_string": raw,
        "headers": [],
    })

    result = ads.ssv_callback(request, db)

    assert result["reward"] == 5

    repeated = ads.ssv_callback(request, db)
    assert repeated["duplicate"] is True

    assert db.get(User, "ordinary").lidya == 100

    wallet = db.get(
        ads.AdmobRestrictedWallet, "ordinary"
    )

    assert wallet.balance == 5

    stats = ads.center_snapshot(db)

    for period in stats["periods"].values():
        assert period["verified_rewards"] == 1
        assert period["reward_lidya"] == 5
        assert period["unique_users"] == 1

    assert stats["paused"] is True


def test_environment_kill_switch_preserved(
    db, monkeypatch
):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_REWARDS_ENABLED", "false"
    )

    create = endpoint(
        "/v1/admob/claim", "POST"
    )

    with pytest.raises(HTTPException) as error:
        create(
            db=db,
            user=db.get(User, "ordinary")
        )

    assert error.value.status_code == 503


def test_postgres_concurrent_settings():
    if os.getenv("V7_ISOLATED_CONFIRM") != "YES":
        pytest.skip("Isolated PostgreSQL required")

    raw = os.environ["V7_TEST_DATABASE_URL"]
    url = make_url(raw)

    assert url.get_backend_name() == "postgresql"
    assert url.host in ("127.0.0.1", "localhost")
    assert url.database == "lidya_v7_test"

    schema = "adcenter_" + uuid4().hex[:16]

    root = create_engine(raw)

    with root.begin() as conn:
        conn.execute(
            text(f'CREATE SCHEMA "{schema}"')
        )

    engine = create_engine(
        raw,
        connect_args={
            "options": f"-csearch_path={schema}"
        }
    )

    try:
        Base.metadata.create_all(
            engine, tables=TABLES
        )

        with Session(engine) as db:
            setup_users(db)

        barrier = Barrier(2)

        def change():
            with Session(engine) as db:
                owner = db.get(User, "owner")
                barrier.wait(timeout=20)

                try:
                    ads.center_update(
                        db, owner, payload()
                    )
                    return 200

                except HTTPException as error:
                    db.rollback()
                    return error.status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            a = pool.submit(change)
            b = pool.submit(change)

            results = [
                a.result(timeout=40),
                b.result(timeout=40),
            ]

        assert sorted(results) == [200, 409]

        with Session(engine) as db:
            count = db.scalar(
                select(func.count())
                .select_from(ads.AdmobCenterChange)
            )

            assert count == 1
            assert ads.new_claims_paused(db)

    finally:
        engine.dispose()

        with root.begin() as conn:
            conn.execute(
                text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE')
            )

        root.dispose()
