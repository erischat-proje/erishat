import os
from uuid import uuid4
from threading import Barrier
from concurrent.futures import ThreadPoolExecutor

import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from backend.app.models import User, UserCosmetic
from backend.app.welcome_purchase_models import (
    WelcomePaymentAccount,
    WelcomeCancellationObservation,
)
from backend.app.admin_models import AdminRole
from backend.app.play_billing_models import PlayPurchaseRecord
from backend.app.play_refund_models import PlayRefundCase
from backend.app.welcome_purchase_models import (
    WelcomePurchase, WelcomePlayReceipt,
)
from backend.app.cosmetic_leases import CosmeticLease
from backend.app.system_data import LidyaLedger
from backend.app import system_logs
from backend.app import welcome_fulfillment as service

from backend.tests.test_welcome_fulfillment_v7 import (
    seed, TOKEN, DELIVERED,
)


@pytest.fixture
def pg(monkeypatch, tmp_path):
    raw = os.getenv("SECURITY_TEST_DATABASE_URL", "")
    assert raw, "Missing isolated test database"

    url = make_url(raw)

    assert url.drivername.startswith("postgresql")
    assert url.host in (
        "localhost", "127.0.0.1", "::1"
    )
    assert url.database == "lidyachat_security_test"
    assert os.getenv("WELCOME_PG_CONFIRM") == "YES"

    monkeypatch.setattr(system_logs, "ROOT", tmp_path)
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_DELIVERY_ENABLED", "true"
    )
    monkeypatch.setattr(
        service, "_checkout_ready", lambda: True
    )
    monkeypatch.setattr(
        service.settings, "google_play_test_mode", False
    )

    schema = "welcome_delivery_" + uuid4().hex[:12]

    root = create_engine(url)
    engine = None
    created = False

    try:
        with root.begin() as conn:
            conn.execute(
                text(f'CREATE SCHEMA "{schema}"')
            )

        created = True

        engine = create_engine(
            url,
            pool_size=8,
            max_overflow=0,
            connect_args={
                "options": (
                    f"-c search_path={schema} "
                    "-c lock_timeout=10000 "
                    "-c statement_timeout=20000"
                )
            },
        )

        from backend.app.dealer_routes import DealerInventory
        from backend.app.welcome_purchase_models import (
            WelcomeLaunchPermit,
            WelcomeLaunchAttempt,
        )

        for model in (
            User, AdminRole, UserCosmetic,
            WelcomePurchase, PlayPurchaseRecord,
            WelcomePlayReceipt, PlayRefundCase,
            CosmeticLease, LidyaLedger,
            DealerInventory,
            WelcomeLaunchPermit,
            WelcomeLaunchAttempt,
            WelcomePaymentAccount,
            WelcomeCancellationObservation,
        ):
            model.__table__.create(engine)

        yield engine

    finally:
        if engine:
            engine.dispose()

        if created:
            with root.begin() as conn:
                conn.execute(
                    text(f'DROP SCHEMA "{schema}" CASCADE')
                )

        root.dispose()


@pytest.mark.parametrize("gender", ["male", "female"])
def test_concurrent_delivery(pg, monkeypatch, gender):
    with Session(pg, expire_on_commit=False) as db:
        intent, link = seed(
            db, monkeypatch, "gold", gender
        )
        rid = link.receipt_id
        intent_id = intent.id

    barrier = Barrier(6)

    def worker():
        with Session(pg) as db:
            barrier.wait(timeout=15)

            return service.deliver(
                db, rid, "owner", TOKEN, DELIVERED
            )

    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = [
            pool.submit(worker) for _ in range(6)
        ]

        results = [
            f.result(timeout=45) for f in futures
        ]

    assert sum(
        bool(r["credited"]) for r in results
    ) == 1

    assert sum(
        bool(r["already_credited"]) for r in results
    ) == 5

    with Session(pg) as db:
        user = db.get(User, "owner")

        assert user.lidya == 28100
        assert user.lidya_gem == 50

        items = db.scalars(
            select(CosmeticLease)
        ).all()

        assert len(items) == 5

        assert all(
            item.asset_key.startswith(
                f"welcome_{gender}_gold_"
            )
            for item in items
        )

        ledger = db.scalars(
            select(LidyaLedger).where(
                LidyaLedger.operation == "google_play_credit"
            )
        ).all()

        assert len(ledger) == 1
        assert ledger[0].delta == 28000
        assert ledger[0].balance_after == 28100

        assert db.get(
            WelcomePurchase, intent_id
        ).status == "credited"

        assert db.get(
            PlayPurchaseRecord, rid
        ).purchase_status == "credited"


from backend.app import welcome_recovery as recovery


@pytest.mark.parametrize("missing_receipt", [False, True])
def test_concurrent_recovery(
    pg, monkeypatch, missing_receipt
):
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_RECOVERY_ENABLED",
        "true",
    )

    with Session(pg, expire_on_commit=False) as db:
        intent, link = seed(db, monkeypatch)
        intent_id = intent.id

        if missing_receipt:
            record = db.get(
                PlayPurchaseRecord, link.receipt_id
            )

            db.delete(link)
            db.flush()
            db.delete(record)
            intent.status = "prepared"
            db.commit()

    def verify_durable_delivery(product_id, token):
        # Simulated Google consumption.
        # Independent connection confirms committed rewards.
        with Session(pg) as check:
            assert check.get(
                User, "owner"
            ).lidya == 28100

            assert len(check.scalars(
                select(CosmeticLease)
            ).all()) == 5

            assert check.get(
                WelcomePurchase, intent_id
            ).status == "credited"

    monkeypatch.setattr(
        recovery,
        "_consume_google",
        verify_durable_delivery,
    )

    barrier = Barrier(6)

    def worker():
        with Session(pg) as db:
            barrier.wait(timeout=15)

            return recovery.recover(
                db,
                "owner",
                "welcome_gold_v1",
                TOKEN,
                DELIVERED,
            )

    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = [
            pool.submit(worker) for _ in range(6)
        ]

        results = [
            future.result(timeout=45)
            for future in futures
        ]

    assert sum(
        bool(r["credited"]) for r in results
    ) == 1

    assert sum(
        bool(r["already_credited"]) for r in results
    ) == 5

    assert all(
        r["status"] == "delivered"
        and r["consumption"] == "completed"
        for r in results
    )

    assert len({
        r["receipt_id"] for r in results
    }) == 1

    with Session(pg) as db:
        user = db.get(User, "owner")

        assert user.lidya == 28100
        assert user.lidya_gem == 50

        assert len(db.scalars(
            select(PlayPurchaseRecord)
        ).all()) == 1

        assert len(db.scalars(
            select(WelcomePlayReceipt)
        ).all()) == 1

        assert len(db.scalars(
            select(CosmeticLease)
        ).all()) == 5

        ledger = db.scalars(
            select(LidyaLedger).where(
                LidyaLedger.operation ==
                "google_play_credit"
            )
        ).all()

        assert len(ledger) == 1
        assert ledger[0].delta == 28000
        assert ledger[0].balance_after == 28100



@pytest.mark.parametrize("scenario", [
    "six_reservations",
    "commit_release_race",
])
def test_atomic_launch_lifecycle(
    pg, monkeypatch, scenario
):
    from fastapi import HTTPException
    from backend.app import welcome_checkout as checkout
    from backend.app.welcome_purchase_models import (
        WelcomeLaunchPermit,
        WelcomeLaunchAttempt,
    )
    from backend.tests.test_welcome_fulfillment_v7 import NOW

    for flag in (
        "LIDYACHAT_WELCOME_PREPARE_ENABLED",
        "LIDYACHAT_WELCOME_DELIVERY_ENABLED",
        "LIDYACHAT_WELCOME_RECOVERY_ENABLED",
        "LIDYACHAT_WELCOME_LAUNCH_ENABLED",
    ):
        monkeypatch.setenv(flag, "true")

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_LAUNCH_PILOT_IDS",
        "9900000001",
    )

    monkeypatch.setattr(
        checkout, "_checkout_ready", lambda: True
    )

    with Session(pg) as db:

        db.add(User(
            id="launch-owner",
            public_id="9900000001",
            _nickname="LaunchTest",
            gender="male",
            profile_completed=True,
            is_active=True,
            created_at=NOW,
            lidya=100,
            lidya_gem=50,
        ))

        db.commit()

    permit = None

    if scenario == "commit_release_race":

        with Session(pg) as db:

            permit = checkout.reserve_launch(
                db,
                "launch-owner",
                "gold",
                uuid4().hex,
                NOW,
            )

        actions = ["commit", "release"]

    else:

        actions = ["reserve"] * 6

    barrier = Barrier(len(actions))

    def worker(action):

        with Session(pg) as db:

            barrier.wait(timeout=15)

            try:

                if action == "reserve":

                    checkout.reserve_launch(
                        db,
                        "launch-owner",
                        "gold",
                        uuid4().hex,
                        NOW,
                    )

                else:

                    checkout.transition_launch(
                        db,
                        "launch-owner",
                        "gold",
                        permit["permit_id"],
                        permit["request_id"],
                        action,
                        NOW,
                    )

                return action, 200

            except HTTPException as error:

                return action, error.status_code

    with ThreadPoolExecutor(
        max_workers=len(actions)
    ) as pool:

        futures = [
            pool.submit(worker, action)
            for action in actions
        ]

        results = [
            future.result(timeout=45)
            for future in futures
        ]

    assert sum(
        code == 200 for _, code in results
    ) == 1

    assert sum(
        code == 409 for _, code in results
    ) == len(actions) - 1

    with Session(pg) as db:

        history = db.scalars(
            select(WelcomeLaunchAttempt)
        ).all()

        permits = db.scalars(
            select(WelcomeLaunchPermit)
        ).all()

        assert len(history) == 1

        if scenario == "six_reservations":

            assert history[0].state == "reserved"
            assert len(permits) == 1

        elif ("commit", 200) in results:

            assert history[0].state == "committed"
            assert len(permits) == 1

        else:

            assert history[0].state == "released"
            assert permits == []

        user = db.get(User, "launch-owner")

        assert user.lidya == 100
        assert user.lidya_gem == 50

        assert db.scalars(
            select(PlayPurchaseRecord)
        ).all() == []

        assert db.scalars(
            select(WelcomePlayReceipt)
        ).all() == []

        assert db.scalars(
            select(CosmeticLease)
        ).all() == []


def test_concurrent_payment_account_binding(pg):
    from backend.app.welcome_payment_accounts import (
        bind_account,
        resolve_account,
    )
    from backend.app.play_billing import _account_hash
    from backend.tests.test_welcome_fulfillment_v7 import NOW

    uid = "payment-binding-owner"

    with Session(pg) as db:

        db.add(User(
            id=uid,
            public_id="9900000001",
            _nickname="BindingConcurrencyTest",
            gender="male",
            profile_completed=True,
            is_active=True,
            created_at=NOW,
            lidya=100,
            lidya_gem=50,
        ))

        db.commit()

    barrier = Barrier(6)

    def worker():

        with Session(pg) as db:

            barrier.wait(timeout=15)

            binding = bind_account(db, uid)

            result = (
                binding.account_hash,
                binding.user_id,
            )

            db.commit()

            return result

    with ThreadPoolExecutor(max_workers=6) as pool:

        futures = [
            pool.submit(worker)
            for _ in range(6)
        ]

        results = [
            future.result(timeout=45)
            for future in futures
        ]

    expected = _account_hash(uid)

    assert len(results) == 6

    assert all(
        result == (expected, uid)
        for result in results
    )

    with Session(pg) as db:

        rows = db.scalars(
            select(WelcomePaymentAccount)
        ).all()

        assert len(rows) == 1
        assert rows[0].account_hash == expected
        assert rows[0].user_id == uid

        assert resolve_account(
            db, expected
        ) == uid

        user = db.get(User, uid)

        assert user.lidya == 100
        assert user.lidya_gem == 50

        for model in (
            WelcomePurchase,
            WelcomePlayReceipt,
            PlayPurchaseRecord,
            CosmeticLease,
        ):
            assert not db.scalars(
                select(model)
            ).all()

        assert not db.scalars(
            select(LidyaLedger).where(
                LidyaLedger.operation ==
                "google_play_credit"
            )
        ).all()


def test_expired_reservation_race_v21(pg, monkeypatch):
    from datetime import timedelta
    from fastapi import HTTPException
    from backend.app import welcome_checkout as checkout
    from backend.app.welcome_purchase_models import (
        WelcomeLaunchPermit,
        WelcomeLaunchAttempt,
    )
    from backend.tests.test_welcome_fulfillment_v7 import NOW

    for flag in (
        "LIDYACHAT_WELCOME_PREPARE_ENABLED",
        "LIDYACHAT_WELCOME_DELIVERY_ENABLED",
        "LIDYACHAT_WELCOME_RECOVERY_ENABLED",
        "LIDYACHAT_WELCOME_LAUNCH_ENABLED",
    ):
        monkeypatch.setenv(flag, "true")

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_LAUNCH_PILOT_IDS",
        "9900000001",
    )
    monkeypatch.setattr(
        checkout, "_checkout_ready", lambda: True
    )

    with Session(pg) as db:
        db.add(User(
            id="v21-owner",
            public_id="9900000001",
            _nickname="RecoveryV21",
            gender="male",
            profile_completed=True,
            is_active=True,
            created_at=NOW,
            lidya=100,
            lidya_gem=50,
        ))
        db.commit()

        old = checkout.reserve_launch(
            db, "v21-owner", "gold",
            uuid4().hex, NOW,
        )

    now = NOW + timedelta(seconds=91)
    actions = ["reserve"] * 6 + ["stale_commit"]
    barrier = Barrier(len(actions))

    def worker(action):
        with Session(pg) as db:
            barrier.wait(timeout=15)

            try:
                if action == "reserve":
                    result = checkout.reserve_launch(
                        db, "v21-owner", "gold",
                        uuid4().hex, now,
                    )
                    return action, 200, result["permit_id"]

                checkout.transition_launch(
                    db, "v21-owner", "gold",
                    old["permit_id"],
                    old["request_id"],
                    "commit", now,
                )
                return action, 200, None

            except HTTPException as error:
                return action, error.status_code, None

    with ThreadPoolExecutor(max_workers=7) as pool:
        futures = [
            pool.submit(worker, action)
            for action in actions
        ]
        results = [
            f.result(timeout=45) for f in futures
        ]

    winners = [
        r for r in results if r[1] == 200
    ]

    assert len(winners) == 1
    assert winners[0][0] == "reserve"
    assert sum(r[1] == 409 for r in results) == 6

    with Session(pg) as db:
        history = db.scalars(
            select(WelcomeLaunchAttempt)
        ).all()

        permits = db.scalars(
            select(WelcomeLaunchPermit)
        ).all()

        assert len(history) == 2
        assert len(permits) == 1

        previous = db.get(
            WelcomeLaunchAttempt,
            old["permit_id"],
        )
        assert previous.state == "released"
        assert previous.resolved_at is not None

        current = db.get(
            WelcomeLaunchAttempt,
            winners[0][2],
        )
        assert current.state == "reserved"
        assert current.intent_id == old["intent_id"]
        assert permits[0].permit_id == current.permit_id

        user = db.get(User, "v21-owner")
        assert user.lidya == 100
        assert user.lidya_gem == 50

        assert db.scalars(
            select(PlayPurchaseRecord)
        ).all() == []

        assert db.scalars(
            select(WelcomePlayReceipt)
        ).all() == []

        assert db.scalars(
            select(CosmeticLease)
        ).all() == []



def test_v239_concurrent_cancellation_resolution(
    pg, monkeypatch
):
    from datetime import timedelta

    from backend.app.room_models import Room
    from backend.app.admin_models import AdminAuditLog
    from backend.app.welcome_purchase_models import (
        WelcomeLaunchPermit,
        WelcomeLaunchAttempt,
    )
    from backend.app.welcome_lock_resolution import (
        release_verified_cancellation,
    )
    from backend.tests.test_welcome_fulfillment_v7 import (
        NOW, make_admin, nonfinal_google_payload,
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_CANCEL_RESOLUTION_ENABLED",
        "true"
    )

    Room.__table__.create(pg, checkfirst=True)
    AdminAuditLog.__table__.create(pg, checkfirst=True)

    with Session(pg, expire_on_commit=False) as db:

        intent, link = seed(db, monkeypatch)

        record = db.get(
            PlayPurchaseRecord, link.receipt_id
        )

        db.delete(link)
        db.flush()
        db.delete(record)

        intent.status = "prepared"

        permit_id = str(uuid4())
        intent_id = intent.id

        db.add(WelcomeLaunchPermit(
            intent_id=intent_id,
            permit_id=permit_id,
            request_id="a" * 32,
            created_at=NOW,
            expires_at=NOW+timedelta(seconds=90),
        ))

        db.add(WelcomeLaunchAttempt(
            permit_id=permit_id,
            intent_id=intent_id,
            request_id="a" * 32,
            state="committed",
            created_at=NOW,
            resolved_at=NOW,
        ))

        db.commit()

        actor = make_admin(db, "DA")
        actor_id = actor.id

        data = nonfinal_google_payload(
            db.get(User, "owner"),
            "CANCELLED"
        )

        data["obfuscatedExternalProfileId"] = (
            "welcome-attempt:" + permit_id
        )

    barrier = Barrier(4)

    def worker():

        with Session(pg) as db:

            barrier.wait(timeout=15)

            result = release_verified_cancellation(
                db,
                actor_id,
                "owner",
                "welcome_gold_v1",
                "v239-cancellation-token",
                data,
            )

            db.commit()

            return result

    with ThreadPoolExecutor(max_workers=4) as pool:

        futures = [
            pool.submit(worker)
            for _ in range(4)
        ]

        results = [
            f.result(timeout=45)
            for f in futures
        ]

    assert results.count(True) == 1
    assert results.count(False) == 3

    with Session(pg) as db:

        assert db.get(
            WelcomeLaunchPermit, intent_id
        ) is None

        assert db.get(
            WelcomeLaunchAttempt, permit_id
        ).state == "released"

        assert db.get(User, "owner").lidya == 100
        assert db.get(User, "owner").lidya_gem == 50

        assert not db.scalars(
            select(CosmeticLease)
        ).all()

        assert len(db.scalars(
            select(WelcomeCancellationObservation)
        ).all()) == 1

        assert len(db.scalars(
            select(AdminAuditLog).where(
                AdminAuditLog.action ==
                "welcome_cancel_lock_resolved"
            )
        ).all()) == 1
