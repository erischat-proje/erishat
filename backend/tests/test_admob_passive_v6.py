"""V6.3: independent passive-ad management regression tests."""
import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi import HTTPException, Response
from pydantic import ValidationError
from sqlalchemy import BigInteger, Integer, create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from backend.app import admob_reward_routes as ads
from backend.app import admob_exemptions as ex
from backend.app.admin_models import AdminRole
from backend.app.db import Base
from backend.app.models import User
from backend.app.system_data import LidyaLedger
from backend.tests.test_admob_center_v1 import TABLES, setup_users

TABLES = [*TABLES, ads.AdmobPassiveChange.__table__]


@pytest.fixture(autouse=True)
def flags(monkeypatch):
    monkeypatch.setattr(ads.settings, "security_owner_public_id", "9000000001")
    monkeypatch.setenv("LIDYACHAT_ADMOB_CENTER_ENABLED", "true")
    monkeypatch.setenv("LIDYACHAT_ADMOB_REWARDS_ENABLED", "true")
    monkeypatch.setenv("LIDYACHAT_ADMOB_ALL_USERS_ENABLED", "true")
    monkeypatch.setenv("LIDYACHAT_ADMOB_SSV_VERIFY_ONLY", "false")
    for kind in ("NATIVE", "BANNER"):
        monkeypatch.setenv(f"LIDYACHAT_ADMOB_{kind}_TEST_ENABLED", "true")
        monkeypatch.setenv(f"LIDYACHAT_ADMOB_{kind}_TEST_USER_IDS", "ordinary")
    for name in ("VIP", "NOBILITY"):
        monkeypatch.delenv(f"LIDYACHAT_ADMOB_{name}_EXEMPT_MIN", raising=False)
    monkeypatch.setattr(ex.vip_membership, "status_view", lambda *a: {"level": 0})
    monkeypatch.setattr(ex.nobility_policy, "active_rank", lambda *a: 0)


@pytest.fixture
def db(tmp_path, monkeypatch):
    monkeypatch.setattr(LidyaLedger.__table__.c.id, "type",
                        BigInteger().with_variant(Integer(), "sqlite"))
    engine = create_engine(f"sqlite:///{tmp_path / 'passive.sqlite'}")
    try:
        Base.metadata.create_all(engine, tables=TABLES)
        with Session(engine) as session:
            setup_users(session)
            yield session
    finally:
        engine.dispose()


def endpoint(path, method="GET"):
    if not any(getattr(r, "path", None) == path for r in ads.router.routes):
        ads.register_auth(lambda: None)
    return next(r.endpoint for r in ads.router.routes
                if getattr(r, "path", None) == path and method in r.methods)


def payload(native=True, banner=False, revision=0, reason="Security test"):
    return ads.AdmobPassiveUpdate(native_enabled=native, banner_enabled=banner,
                                  revision=revision, reason=reason)


def change(db, *args, **kwargs):
    response = Response()
    result = endpoint("/v1/admob/admin/passive", "PUT")(
        payload(*args, **kwargs), response=response,
        user=db.get(User, "owner"), db=db)
    assert response.headers["cache-control"] == "no-store"
    return result


def policy(db, kind, user="ordinary"):
    response = Response()
    result = endpoint(f"/v1/admob/{kind}/policy")(
        response=response, user=db.get(User, user), db=db)
    assert response.headers["cache-control"] == "no-store"
    return result


@pytest.mark.parametrize("name", ["ordinary", "other-da", "fa", "ua", "sa"])
@pytest.mark.parametrize("method", ["GET", "PUT"])
def test_non_owner_denied(db, name, method):
    fn = endpoint("/v1/admob/admin/passive", method)
    args = [payload()] if method == "PUT" else []
    with pytest.raises(HTTPException) as err:
        fn(*args, response=Response(), db=db, user=db.get(User, name))
    assert err.value.status_code == 403
    assert ads.passive_latest(db) is None


@pytest.mark.parametrize("inactive", [True, False])
def test_owner_revocation(db, inactive):
    owner = db.get(User, "owner")
    if inactive:
        owner.is_active = False
    else:
        db.get(AdminRole, "owner").role = "FA"
    db.commit()
    with pytest.raises(HTTPException) as err:
        change(db)
    assert err.value.status_code == 403
    assert ads.passive_latest(db) is None


def test_default_and_independent_switches(db):
    response = Response()
    result = endpoint("/v1/admob/admin/passive")(
        response=response, db=db, user=db.get(User, "owner"))
    assert response.headers["cache-control"] == "no-store"
    assert result["revision"] == 0
    assert not result["native_enabled"] and not result["banner_enabled"]
    assert result["mode"] == "test_only"
    assert not policy(db, "native")["enabled"]
    assert not policy(db, "banner")["enabled"]
    revision = 0
    for native, banner in [(True, False), (True, True), (False, True), (False, False)]:
        result = change(db, native, banner, revision)
        assert result["revision"] > revision
        revision = result["revision"]
        for kind, expected in [("native", native), ("banner", banner)]:
            p = policy(db, kind)
            assert p["enabled"] is expected
            assert p["mode"] == ("test" if expected else "disabled")
    with Session(db.get_bind()) as reopened:
        rows = reopened.scalars(select(ads.AdmobPassiveChange)
                                 .order_by(ads.AdmobPassiveChange.id)).all()
        assert len(rows) == 4
        assert [(r.native_enabled, r.banner_enabled) for r in rows] == [
            (True, False), (True, True), (False, True), (False, False)]
        assert all(r.actor_id == "owner" and r.reason == "Security test"
                   and r.created_at is not None for r in rows)
        assert ads.passive_snapshot(reopened)["revision"] == revision


def test_stale_revision_and_noop(db):
    result = change(db)
    with pytest.raises(HTTPException) as err:
        change(db, False, True, 0)
    assert err.value.status_code == 409
    same = change(db, True, False, result["revision"])
    assert same["revision"] == result["revision"]
    assert len(db.scalars(select(ads.AdmobPassiveChange)).all()) == 1


@pytest.mark.parametrize("kind", ["native", "banner"])
def test_environment_allowlist_and_exemptions(db, monkeypatch, kind):
    change(db, True, True)
    assert policy(db, kind)["mode"] == "test"
    assert not policy(db, kind, "owner")["enabled"]
    monkeypatch.setenv(f"LIDYACHAT_ADMOB_{kind.upper()}_TEST_ENABLED", "false")
    assert not policy(db, kind)["enabled"]
    monkeypatch.setenv(f"LIDYACHAT_ADMOB_{kind.upper()}_TEST_ENABLED", "true")
    monkeypatch.setattr(ex.vip_membership, "status_view", lambda *a: {"level": 1})
    assert policy(db, kind)["reason"] == "vip_exempt"
    monkeypatch.setattr(ex.vip_membership, "status_view", lambda *a: {"level": 0})
    monkeypatch.setattr(ex.nobility_policy, "active_rank", lambda *a: 1)
    assert policy(db, kind)["reason"] == "nobility_exempt"


def test_center_kill_switch(db, monkeypatch):
    change(db, True, True)
    monkeypatch.setenv("LIDYACHAT_ADMOB_CENTER_ENABLED", "false")
    for kind in ("native", "banner"):
        assert policy(db, kind)["reason"] == "center_disabled"
    with pytest.raises(HTTPException) as err:
        change(db, False, False, 1)
    assert err.value.status_code == 503


def test_reward_independence(db):
    user = db.get(User, "ordinary")
    status = endpoint("/v1/admob/status")
    assert status(user=user, db=db)["rewards_enabled"]
    state = change(db, True, True)
    change(db, False, False, state["revision"])
    assert status(user=user, db=db)["rewards_enabled"]
    assert not ads.new_claims_paused(db)
    assert db.get(ads.AdmobRestrictedWallet, user.id) is None
    assert user.lidya == 100


@pytest.mark.parametrize("patch", [
    {"native_enabled": "true"}, {"banner_enabled": 1}, {"revision": True},
    {"revision": -1}, {"reason": "x"}, {"reason": "a" * 201},
    {"mode": "live"}, {"reward_amount": 1000},
])
def test_invalid_payload(patch):
    data = dict(native_enabled=True, banner_enabled=False, revision=0,
                reason="Security test")
    data.update(patch)
    with pytest.raises(ValidationError):
        ads.AdmobPassiveUpdate(**data)


def test_whitespace_reason(db):
    with pytest.raises(HTTPException) as err:
        change(db, reason="   ")
    assert err.value.status_code == 422
    assert ads.passive_latest(db) is None


def test_postgres_concurrent_passive_settings():
    if os.getenv("V7_ISOLATED_CONFIRM") != "YES":
        pytest.skip("Isolated PostgreSQL required")
    raw = os.environ["V7_TEST_DATABASE_URL"]
    url = make_url(raw)
    assert url.get_backend_name() == "postgresql"
    assert url.host in ("127.0.0.1", "localhost")
    assert url.database == "lidya_v7_test"
    schema = "adpassive_" + uuid4().hex[:16]
    root = create_engine(raw)
    engine = None
    try:
        with root.begin() as conn:
            conn.execute(text(f'CREATE SCHEMA "{schema}"'))
        engine = create_engine(raw, connect_args={"options": f"-csearch_path={schema}"})
        Base.metadata.create_all(engine, tables=TABLES)
        with Session(engine) as session:
            setup_users(session)
        barrier = Barrier(2)

        def update(native, banner):
            with Session(engine) as session:
                owner = session.get(User, "owner")
                barrier.wait(timeout=20)
                try:
                    ads.passive_update(session, owner, payload(native, banner))
                    return 200
                except HTTPException as err:
                    session.rollback()
                    return err.status_code

        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(update, True, False)
            second = pool.submit(update, False, True)
            assert sorted([first.result(timeout=40), second.result(timeout=40)]) == [200, 409]
        with Session(engine) as session:
            rows = session.scalars(select(ads.AdmobPassiveChange)).all()
            assert len(rows) == 1
            assert rows[0].native_enabled != rows[0].banner_enabled
    finally:
        if engine is not None:
            engine.dispose()
        with root.begin() as conn:
            conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        root.dispose()


@pytest.mark.parametrize("kind", ["native", "banner"])
def test_v11_live_policy(monkeypatch, kind):
    prefix = "LIDYACHAT_ADMOB_" + kind.upper()

    monkeypatch.setenv(prefix + "_LIVE_ENABLED", "false")

    assert ads.production_passive_policy(
        kind, "public-user"
    )["mode"] == "disabled"

    monkeypatch.setenv(prefix + "_LIVE_ENABLED", "true")

    result = ads.production_passive_policy(
        kind, "public-user"
    )

    assert result["enabled"] is True
    assert result["mode"] == "live"
    assert result["placement"] == "explore"

    assert ads.production_passive_policy(
        kind, "ordinary"
    )["mode"] == "test"

    monkeypatch.setenv(prefix + "_TEST_ENABLED", "false")

    assert ads.production_passive_policy(
        kind, "ordinary"
    )["enabled"] is False


@pytest.mark.parametrize("kind", ["native", "banner"])
def test_v11_live_admin_gate(db, monkeypatch, kind):
    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_" + kind.upper() + "_LIVE_ENABLED",
        "true"
    )

    live = ads.production_passive_policy(
        kind, "public-user"
    )

    assert live["mode"] == "live"

    assert ads.passive_gate(
        db, kind, live
    )["enabled"] is False

    change(db, True, True)

    assert ads.passive_gate(
        db, kind, live
    )["mode"] == "live"

    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_CENTER_ENABLED", "false"
    )

    assert ads.passive_gate(
        db, kind, live
    )["enabled"] is False


@pytest.mark.parametrize("kind", ["native", "banner"])
def test_v12_live_membership_exemptions(db, monkeypatch, kind):
    prefix = "LIDYACHAT_ADMOB_" + kind.upper()

    monkeypatch.setenv(prefix + "_LIVE_ENABLED", "true")
    monkeypatch.setenv(prefix + "_TEST_USER_IDS", "test-only")

    change(db, True, True)

    viewer = db.get(User, "ordinary")
    fn = endpoint(f"/v1/admob/{kind}/policy/v11")

    membership = {"vip": 0, "rank": 0}

    monkeypatch.setattr(
        ex.vip_membership,
        "status_view",
        lambda *a: {"level": membership["vip"]}
    )

    monkeypatch.setattr(
        ex.nobility_policy,
        "active_rank",
        lambda *a: membership["rank"]
    )

    def read():
        response = Response()
        result = fn(
            response=response,
            user=viewer,
            db=db
        )
        assert response.headers["cache-control"] == "no-store"
        return result

    assert read()["mode"] == "live"

    for level in range(1, 13):
        membership["vip"] = level
        result = read()

        assert result["enabled"] is False
        assert result["mode"] == "disabled"
        assert result["reason"] == "vip_exempt"

    membership["vip"] = 0

    for rank in range(1, 5):
        membership["rank"] = rank
        result = read()

        assert result["enabled"] is False
        assert result["mode"] == "disabled"
        assert result["reason"] == "nobility_exempt"

    membership["rank"] = 0

    assert read()["mode"] == "live"

    viewer.is_active = False
    assert read()["reason"] == "inactive_account"

    viewer.is_active = True

    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_VIP_EXEMPT_MIN",
        "invalid"
    )

    assert read()["enabled"] is False
    assert read()["reason"] == "configuration_invalid"

    monkeypatch.delenv(
        "LIDYACHAT_ADMOB_VIP_EXEMPT_MIN"
    )

    assert read()["mode"] == "live"

    monkeypatch.setenv(
        prefix + "_TEST_USER_IDS",
        "ordinary"
    )

    assert read()["mode"] == "test"

    monkeypatch.setenv(
        prefix + "_TEST_ENABLED",
        "false"
    )

    assert read()["enabled"] is False

    monkeypatch.setenv(
        prefix + "_TEST_USER_IDS",
        "test-only"
    )

    assert read()["mode"] == "live"

    assert policy(db, kind)["enabled"] is False

    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_CENTER_ENABLED",
        "false"
    )

    assert read()["enabled"] is False

    assert read()["reason"] == "center_disabled"


@pytest.mark.parametrize("kind", ["native", "banner"])
def test_v13_activation_readiness(db, monkeypatch, kind):
    prefix = "LIDYACHAT_ADMOB_" + kind.upper()

    monkeypatch.setenv(prefix + "_LIVE_ENABLED", "false")

    state = ads.passive_snapshot(db)["readiness"][kind]

    assert not state["live_server_ready"]
    assert not state["test_server_ready"]
    assert "center_paused" in state["blockers"]
    assert "live_environment_disabled" in state["blockers"]

    change(db, True, True)

    state = ads.passive_snapshot(db)["readiness"][kind]

    assert state["test_server_ready"]
    assert not state["live_server_ready"]

    monkeypatch.setenv(prefix + "_LIVE_ENABLED", "true")

    state = ads.passive_snapshot(db)["readiness"][kind]

    assert state["live_server_ready"]
    assert state["device_verification_required"]
    assert state["blockers"] == []

    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_VIP_EXEMPT_MIN", "invalid"
    )

    state = ads.passive_snapshot(db)["readiness"][kind]

    assert not state["live_server_ready"]
    assert not state["test_server_ready"]
    assert "configuration_invalid" in state["blockers"]

    monkeypatch.delenv("LIDYACHAT_ADMOB_VIP_EXEMPT_MIN")

    monkeypatch.setenv(prefix + "_TEST_USER_IDS", "")

    state = ads.passive_snapshot(db)["readiness"][kind]

    assert not state["test_server_ready"]
    assert not state["test_allowlist_configured"]
    assert state["live_server_ready"]

    monkeypatch.setenv(
        "LIDYACHAT_ADMOB_CENTER_ENABLED", "false"
    )

    state = ads.passive_snapshot(db)["readiness"][kind]

    assert not state["live_server_ready"]
    assert "center_disabled" in state["blockers"]
