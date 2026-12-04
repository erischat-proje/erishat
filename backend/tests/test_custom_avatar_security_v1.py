import os

from io import BytesIO
from uuid import uuid4
from datetime import datetime, timezone, timedelta
from threading import Barrier
from concurrent.futures import ThreadPoolExecutor

import pytest
from PIL import Image
from fastapi import HTTPException
from sqlalchemy import create_engine, select, func
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from backend.app.db import Base
from backend.app.models import User
from backend.app.admin_models import AdminRole
from backend.app.dealer_routes import (
    DealerInventory, DealerDesignation,
)
from backend.app.admob_reward_routes import (
    AdmobRestrictedWallet,
)
from backend.app.vip_spending import VipSpendReceipt
from backend.app.platform_models import VipStatus
from backend.app.custom_avatar import (
    CustomAvatarLease,
    CustomAvatarPurchase,
    purchase,
)
from backend.app.custom_avatar_media import (
    CustomAvatarMedia, submit_image,
)
from backend.app import custom_avatar_routes as routes

TABLES = [
    model.__table__
    for model in (
        User, AdminRole,
        DealerInventory, DealerDesignation,
        AdmobRestrictedWallet,
        VipSpendReceipt, VipStatus,
        CustomAvatarLease,
        CustomAvatarPurchase,
        CustomAvatarMedia,
    )
]


def image_bytes(color="gold"):
    output = BytesIO()
    Image.new("RGB", (64, 64), color).save(
        output, format="PNG"
    )
    return output.getvalue()


def setup(engine):
    Base.metadata.create_all(engine, tables=TABLES)

    with Session(engine) as db:
        db.add(User(
            id="avatar-test-user",
            public_id="9000000001",
            _nickname="Avatar Test",
            _avatar_asset="/assets/original.png",
            lidya=100000,
        ))
        db.commit()


UID = "avatar-test-user"


@pytest.fixture
def db():
    engine = create_engine("sqlite://")
    setup(engine)

    with Session(engine) as session:
        yield session

    engine.dispose()


def buy(db, months=1, price=3500, key=None):
    return purchase(
        db, UID, months, price,
        key or str(uuid4())
    )


def balance(db):
    return db.get(User, UID).lidya


def test_single_charge(db):
    buy(db)
    db.commit()

    assert balance(db) == 96500


def test_duplicate_request(db):
    key = str(uuid4())

    first = buy(db, key=key)
    until = first.expires_at
    db.commit()

    second = buy(db, key=key)
    from backend.app.custom_avatar_policy import aware
    assert aware(second.expires_at) == aware(until)

    db.commit()
    assert balance(db) == 96500


def test_changed_request_rejected(db):
    key = str(uuid4())
    buy(db, key=key)
    db.commit()

    with pytest.raises(HTTPException):
        buy(db, 3, 10000, key)

    db.rollback()
    assert balance(db) == 96500


def test_invalid_price(db):
    with pytest.raises(HTTPException):
        buy(db, price=1)

    assert balance(db) == 100000


def test_insufficient_balance(db):
    db.get(User, UID).lidya = 100
    db.commit()

    with pytest.raises(HTTPException):
        buy(db)

    db.rollback()

    assert balance(db) == 100
    assert db.get(CustomAvatarLease, UID) is None


def test_atomic_rollback(db):
    buy(db)
    db.rollback()

    assert balance(db) == 100000
    assert db.get(CustomAvatarLease, UID) is None


def test_reward_wallet_untouched(db):
    db.add(AdmobRestrictedWallet(
        user_id=UID, balance=1000
    ))
    db.commit()

    buy(db)
    db.commit()

    assert balance(db) == 96500
    assert db.get(
        AdmobRestrictedWallet, UID
    ).balance == 1000


def test_reward_wallet_cannot_cover_shortfall(db):
    db.get(User, UID).lidya = 3000

    db.add(AdmobRestrictedWallet(
        user_id=UID, balance=5000
    ))

    db.commit()

    with pytest.raises(HTTPException):
        buy(db)

    db.rollback()

    assert balance(db) == 3000

    assert db.get(
        AdmobRestrictedWallet, UID
    ).balance == 5000

    assert db.get(CustomAvatarLease, UID) is None


def test_reward_payment_payload_rejected():
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        routes.PurchaseRequest(
            months=1,
            expected_price=3500,
            request_key=uuid4(),
            ad_reward_spend=1000,
        )


def test_staff_identity_locked(db):
    db.add(AdminRole(user_id=UID, role="DA"))
    db.commit()

    with pytest.raises(HTTPException):
        buy(db)

    db.rollback()
    assert balance(db) == 100000


def test_dealer_identity_locked(db):
    db.add(DealerInventory(
        user_id=UID, active=True, stock=0
    ))
    db.commit()

    with pytest.raises(HTTPException):
        buy(db)

    db.rollback()
    assert balance(db) == 100000


def test_upload_requires_entitlement(db):
    with pytest.raises(HTTPException):
        submit_image(db, UID, image_bytes())


def test_unlimited_changes_preserve_expiry(db):
    buy(db)
    db.commit()

    until = db.get(
        CustomAvatarLease, UID
    ).expires_at

    for color in ("red", "gold", "blue"):
        result = submit_image(
            db, UID, image_bytes(color)
        )
        assert result["spent"] == 0
        db.commit()

    assert balance(db) == 96500

    assert db.get(
        CustomAvatarLease, UID
    ).expires_at == until


def test_direct_avatar_activation(db):
    buy(db)
    db.commit()

    result = submit_image(
        db, UID, image_bytes("gold")
    )
    db.commit()

    row = db.get(CustomAvatarMedia, UID)

    assert result["status"] == "active"
    assert result["spent"] == 0
    assert row.approved_id == result["approved_id"]
    assert row.approved_image is not None
    assert row.pending_id is None
    assert row.pending_image is None
    assert balance(db) == 96500


def test_direct_avatar_replacement(db):
    buy(db)
    db.commit()

    first = submit_image(
        db, UID, image_bytes("red")
    )
    db.commit()

    second = submit_image(
        db, UID, image_bytes("blue")
    )
    db.commit()

    row = db.get(CustomAvatarMedia, UID)

    assert first["approved_id"] != second["approved_id"]
    assert row.approved_id == second["approved_id"]
    assert row.pending_id is None
    assert balance(db) == 96500


def test_invalid_image_preserves_avatar(db):
    buy(db)
    db.commit()

    first = submit_image(
        db, UID, image_bytes("gold")
    )
    db.commit()

    with pytest.raises(HTTPException):
        submit_image(db, UID, b"invalid-image")

    db.rollback()

    row = db.get(CustomAvatarMedia, UID)

    assert row.approved_id == first["approved_id"]
    assert balance(db) == 96500


def test_legacy_pending_cleared_on_upload(db):
    buy(db)
    db.commit()

    db.add(CustomAvatarMedia(
        user_id=UID,
        pending_id=str(uuid4()),
        pending_image=image_bytes("red"),
    ))
    db.commit()

    result = submit_image(
        db, UID, image_bytes("blue")
    )
    db.commit()

    row = db.get(CustomAvatarMedia, UID)

    assert row.pending_id is None
    assert row.pending_image is None
    assert row.approved_id == result["approved_id"]


def test_expired_upload_denied(db):
    buy(db)
    db.commit()

    lease = db.get(CustomAvatarLease, UID)
    lease.expires_at = (
        datetime.now(timezone.utc)
        - timedelta(seconds=1)
    )
    db.commit()

    with pytest.raises(HTTPException):
        submit_image(db, UID, image_bytes())


def test_default_disabled(monkeypatch):
    monkeypatch.delenv(
        "LIDYACHAT_CUSTOM_AVATAR_ENABLED",
        raising=False
    )

    assert not routes.enabled()


def test_postgresql_duplicate_concurrency():
    url = os.getenv("CUSTOM_AVATAR_TEST_DATABASE_URL")

    if not url:
        pytest.skip("Isolated PostgreSQL required")

    parsed = make_url(url)

    assert parsed.get_backend_name() == "postgresql"
    assert parsed.database == "lidya_custom_avatar_test"
    assert parsed.host in ("127.0.0.1", "localhost")

    engine = create_engine(url)
    key = str(uuid4())
    barrier = Barrier(2)

    try:
        setup(engine)

        def worker():
            with Session(engine) as db:
                barrier.wait(timeout=10)
                receipt = buy(db, key=key)
                db.commit()
                return receipt.request_key

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [
                pool.submit(worker)
                for _ in range(2)
            ]

            assert [
                f.result(timeout=30)
                for f in futures
            ] == [key, key]

        with Session(engine) as db:
            assert balance(db) == 96500

            assert db.scalar(
                select(func.count())
                .select_from(CustomAvatarPurchase)
            ) == 1

    finally:
        Base.metadata.drop_all(
            engine, tables=TABLES
        )
        engine.dispose()
