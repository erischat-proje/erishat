from backend.app.welcome_purchase_models import WelcomeLaunchAttempt
from datetime import datetime, timedelta, timezone
import pytest

from fastapi import HTTPException
from sqlalchemy import BigInteger, create_engine, select
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import Session

from backend.app.models import User, UserCosmetic
from backend.app.welcome_purchase_models import (
    WelcomePaymentAccount,
    WelcomeCancellationObservation,
)
from backend.app.admin_models import AdminRole
from backend.app.play_billing import _account_hash
from backend.app.play_billing_models import PlayPurchaseRecord
from backend.app.play_refund_models import PlayRefundCase
from backend.app.welcome_purchase_models import (
    WelcomePurchase, WelcomePlayReceipt,
)
from backend.app.cosmetic_leases import CosmeticLease
from backend.app.welcome_purchase_service import prepare_intent
from backend.app.welcome_receipt_service import capture_verified_receipt
from backend.app.welcome_cosmetics import rewards_for
from backend.app import welcome_fulfillment as service

NOW = datetime(2026, 11, 28, tzinfo=timezone.utc)
DELIVERED = NOW + timedelta(minutes=2)
TOKEN = "welcome-test-token-001"


@compiles(BigInteger, "sqlite")
def sqlite_bigint(type_, compiler, **kw):
    return "INTEGER"


@pytest.fixture
def db(monkeypatch, tmp_path):
    from backend.app.welcome_wheel_paid import PaidWheelSpin
    from backend.app.system_data import LidyaLedger
    from backend.app.welcome_purchase_models import WelcomeLaunchAttempt
    from backend.app import system_logs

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

    engine = create_engine(
        "sqlite://",
        poolclass=StaticPool,
        connect_args={"check_same_thread": False},
    )

    for model in (
        User, AdminRole, UserCosmetic,
        WelcomePurchase, PlayPurchaseRecord,
        WelcomePlayReceipt, PlayRefundCase,
        WelcomeLaunchPermit,
        WelcomeLaunchAttempt,
        WelcomePaymentAccount,
        WelcomeCancellationObservation,
        CosmeticLease, LidyaLedger,
        PaidWheelSpin,
        VipStatus, DealerInventory, DealerDesignation,
        NobilityPointsLedger, NobilityPointLot,
        UserSession,
    ):
        model.__table__.create(engine)

    with Session(engine, expire_on_commit=False) as session:
        yield session

    engine.dispose()


def seed(db, monkeypatch, tier="gold", gender="male",
         late=False):
    user = User(
        id="owner",
        public_id="9900000001",
        _nickname="WelcomeTest",
        gender=gender,
        profile_completed=True,
        is_active=True,
        created_at=NOW,
        lidya=100,
        lidya_gem=50,
    )

    db.add(user)
    db.commit()

    intent = prepare_intent(db, user.id, tier, NOW)
    intent.created_at = NOW

    data = {
        "purchaseStateContext": {
            "purchaseState": "PURCHASED"
        },
        "purchaseCompletionTime": (
            NOW + (
                timedelta(days=8)
                if late else timedelta(minutes=1)
            )
        ).isoformat(),
        "orderId": "TEST-WELCOME-ORDER",
        "obfuscatedExternalAccountId": _account_hash(user.id),
        "acknowledgementState":
            "ACKNOWLEDGEMENT_STATE_PENDING",
        "productLineItem": [{
            "productId": intent.product_id,
            "productOfferDetails": {
                "purchaseOptionId": "standart",
                "quantity": 1,
                "refundableQuantity": 1,
                "consumptionState":
                    "CONSUMPTION_STATE_YET_TO_BE_CONSUMED",
            },
        }],
    }

    link = capture_verified_receipt(
        db, user.id, intent.id, TOKEN, data
    )

    db.commit()

    monkeypatch.setattr(
        service, "fetch_from_google", lambda token: data
    )

    return intent, link


def call(db, link, uid="owner"):
    return service.deliver(
        db, link.receipt_id, uid, TOKEN, DELIVERED
    )


def leases(db):
    return db.scalars(select(CosmeticLease)).all()


def unchanged(db):
    assert db.get(User, "owner").lidya == 100
    assert db.get(User, "owner").lidya_gem == 50


@pytest.mark.parametrize("gender", ["male", "female"])
@pytest.mark.parametrize("tier,amount,count,days", [
    ("bronze",6000,2,7),
    ("silver",14000,4,15),
    ("gold",28000,5,30),
])
def test_delivery(db, monkeypatch, gender,
                  tier, amount, count, days):
    from backend.app.system_data import LidyaLedger
    from backend.app.welcome_cosmetics import utc

    intent, link = seed(db, monkeypatch, tier, gender)

    result = call(db, link)

    assert result["credited"]
    assert result["amount"] == amount
    assert result["cosmetics"] == count
    assert intent.status == "credited"
    assert db.get(User, "owner").lidya == 100 + amount
    assert db.get(User, "owner").lidya_gem == 50

    items = leases(db)
    assert len(items) == count

    assert all(
        x.asset_key.startswith(f"welcome_{gender}_{tier}_")
        for x in items
    )

    assert all(
        utc(x.expires_at) == DELIVERED + timedelta(days=days)
        for x in items
    )

    records = db.scalars(
        select(LidyaLedger).where(
            LidyaLedger.operation == "google_play_credit"
        )
    ).all()

    assert len(records) == 1
    assert records[0].delta == amount
    assert records[0].balance_after == 100 + amount


def test_retry(db, monkeypatch):
    intent, link = seed(db, monkeypatch)
    call(db, link)
    result = call(db, link)

    assert result["already_credited"]
    assert not result["credited"]
    assert len(leases(db)) == 5
    assert db.get(User, "owner").lidya == 28100


def test_disabled(db, monkeypatch):
    intent, link = seed(db, monkeypatch)
    monkeypatch.delenv(
        "LIDYACHAT_WELCOME_DELIVERY_ENABLED"
    )

    with pytest.raises(HTTPException) as error:
        call(db, link)

    assert error.value.status_code == 503
    unchanged(db)
    assert not leases(db)


def test_refund_block(db, monkeypatch):
    intent, link = seed(db, monkeypatch)

    db.add(PlayRefundCase(
        receipt_id=link.receipt_id,
        user_id="owner",
        product_id=intent.product_id,
    ))
    db.commit()

    with pytest.raises(HTTPException):
        call(db, link)

    unchanged(db)
    assert not leases(db)


def test_foreign_account(db, monkeypatch):
    intent, link = seed(db, monkeypatch)

    with pytest.raises(HTTPException):
        call(db, link, "other")

    unchanged(db)
    assert not leases(db)


def test_review_block(db, monkeypatch):
    intent, link = seed(db, monkeypatch, late=True)

    with pytest.raises(HTTPException):
        call(db, link)

    unchanged(db)
    assert not leases(db)


def test_existing_reward(db, monkeypatch):
    intent, link = seed(db, monkeypatch)
    item = rewards_for("male", "gold")[0]

    db.add(CosmeticLease(
        user_id="owner",
        cosmetic_type=item["type"],
        asset_key=item["asset_key"],
        expires_at=DELIVERED+timedelta(days=1),
    ))
    db.commit()

    with pytest.raises(HTTPException):
        call(db, link)

    unchanged(db)
    assert len(leases(db)) == 1


def test_atomic_rollback(db, monkeypatch):
    intent, link = seed(db, monkeypatch)

    def failed_commit():
        db.flush()
        raise RuntimeError("Simulated transaction failure")

    monkeypatch.setattr(db, "commit", failed_commit)

    with pytest.raises(RuntimeError):
        call(db, link)

    unchanged(db)
    assert not leases(db)
    assert intent.status == "verified"

    record = db.get(
        PlayPurchaseRecord, link.receipt_id
    )

    assert record.purchase_status == "verified_no_credit"


from backend.app.welcome_inventory import inventory


@pytest.mark.parametrize("gender", ["male", "female"])
@pytest.mark.parametrize("tier,count", [
    ("bronze",2),
    ("silver",4),
    ("gold",5),
])
def test_welcome_inventory(
    db, monkeypatch, gender, tier, count
):
    intent, link = seed(db, monkeypatch, tier, gender)

    assert inventory(
        db, db.get(User, "owner"), DELIVERED
    ) == []

    call(db, link)

    items = inventory(
        db, db.get(User, "owner"), DELIVERED
    )

    assert len(items) == count

    for item in items:
        assert item["source"] == "welcome_package"
        assert item["tier"] == tier
        assert item["asset_key"].startswith(
            f"welcome_{gender}_{tier}_"
        )
        assert item["asset"].endswith(".svg")
        assert item["locked"]
        assert not item["activation_enabled"]


def test_inventory_expired(db, monkeypatch):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    assert inventory(
        db,
        db.get(User, "owner"),
        DELIVERED + timedelta(days=30),
    ) == []


def test_inventory_gender_changed(db, monkeypatch):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    user = db.get(User, "owner")
    user.gender = "female"
    db.commit()

    assert inventory(db, user, DELIVERED) == []


def test_inventory_refunded(db, monkeypatch):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    db.add(PlayRefundCase(
        receipt_id=link.receipt_id,
        user_id="owner",
        product_id=intent.product_id,
    ))
    db.commit()

    assert inventory(
        db, db.get(User, "owner"), DELIVERED
    ) == []


def test_inventory_other_account(db, monkeypatch):
    monkeypatch.setenv("LIDYACHAT_WELCOME_APPEARANCE_ENABLED", "true")
    monkeypatch.setenv("LIDYACHAT_WELCOME_PAID_APPEARANCE_ENABLED", "true")
    monkeypatch.setenv("LIDYACHAT_WELCOME_APPEARANCE_PILOT_USER_IDS", "")
    intent, link = seed(db, monkeypatch)
    call(db, link)

    other = User(
        id="other",
        public_id="9900000002",
        _nickname="OtherTest",
        gender="male",
        is_active=True,
        profile_completed=True,
        lidya=0,
        lidya_gem=0,
        created_at=NOW,
    )
    db.add(other)
    db.commit()

    assert inventory(db, other, DELIVERED) == []
    with pytest.raises(HTTPException) as error:
        appearance.select_reward(
            db, "other", "frame",
            "welcome_male_gold_frame_v1", DELIVERED
        )
    assert error.value.status_code == 403


def test_inventory_unpaid_lease(db, monkeypatch):
    intent, link = seed(db, monkeypatch)

    reward = rewards_for("male", "gold")[0]

    db.add(CosmeticLease(
        user_id="owner",
        cosmetic_type=reward["type"],
        asset_key=reward["asset_key"],
        expires_at=DELIVERED+timedelta(days=30),
    ))
    db.commit()

    assert inventory(
        db, db.get(User, "owner"), DELIVERED
    ) == []

from backend.app.platform_models import VipStatus
from backend.app.dealer_routes import (
    DealerInventory, DealerDesignation,
)
from backend.app import welcome_appearance as appearance


@pytest.fixture
def appearance_enabled(monkeypatch):
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_APPEARANCE_ENABLED",
        "true",
    )
    monkeypatch.setenv("LIDYACHAT_WELCOME_APPEARANCE_PILOT_USER_IDS", "owner")


def equip_all(db):
    for reward in rewards_for("male", "gold"):
        appearance.select_reward(
            db,
            "owner",
            reward["type"],
            reward["asset_key"],
            DELIVERED,
        )

    db.commit()


def test_all_five_appearance_types(
    db, monkeypatch, appearance_enabled
):
    intent, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)

    user = db.get(User, "owner")

    for kind, column in appearance.COLUMNS.items():
        assert getattr(user, column) == (
            f"welcome_male_gold_{kind}_v1"
        )

    status = db.get(VipStatus, "owner")

    assert status.entry_effect == (
        "welcome_male_gold_entrance_v1"
    )

    assert status.level == 0
    assert status.total_spent == 0
    assert user.lidya == 28100


def test_active_appearance_preserved(
    db, monkeypatch, appearance_enabled
):
    intent, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)

    assert appearance.clear_invalid(
        db,
        "owner",
        DELIVERED+timedelta(days=29),
    ) == []


def test_all_expired_appearance_removed(
    db, monkeypatch, appearance_enabled
):
    intent, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)

    removed = appearance.clear_invalid(
        db,
        "owner",
        DELIVERED+timedelta(days=30),
    )

    db.commit()

    assert set(removed) == {
        "frame", "bubble", "profile",
        "title", "entrance",
    }

    user = db.get(User, "owner")

    assert all(
        getattr(user, column) is None
        for column in appearance.COLUMNS.values()
    )

    assert db.get(
        VipStatus, "owner"
    ).entry_effect is None

    assert len(leases(db)) == 5
    assert user.lidya == 28100


def test_unpaid_appearance_rejected(
    db, monkeypatch, appearance_enabled
):
    seed(db, monkeypatch)

    with pytest.raises(HTTPException):
        appearance.select_reward(
            db, "owner", "frame",
            "welcome_male_gold_frame_v1",
            DELIVERED,
        )

    assert db.get(User, "owner").frame_asset is None


def test_wrong_gender_appearance(
    db, monkeypatch, appearance_enabled
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    with pytest.raises(HTTPException):
        appearance.select_reward(
            db, "owner", "frame",
            "welcome_female_gold_frame_v1",
            DELIVERED,
        )


def test_refund_removes_selected_appearance(
    db, monkeypatch, appearance_enabled
):
    intent, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)

    db.add(PlayRefundCase(
        receipt_id=link.receipt_id,
        user_id="owner",
        product_id=intent.product_id,
    ))
    db.commit()

    assert len(appearance.clear_invalid(
        db, "owner", DELIVERED
    )) == 5


def test_gender_change_removes_appearance(
    db, monkeypatch, appearance_enabled
):
    intent, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)

    user = db.get(User, "owner")
    user.gender = "female"
    db.commit()

    assert len(appearance.clear_invalid(
        db, "owner", DELIVERED
    )) == 5


def test_standard_cosmetics_preserved(
    db, monkeypatch, appearance_enabled
):
    intent, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)

    user = db.get(User, "owner")
    user.bubble_asset = "standard-bubble.svg"
    user.profile_asset = "standard-profile.svg"
    db.commit()

    removed = appearance.clear_invalid(
        db, "owner",
        DELIVERED+timedelta(days=30),
    )

    assert set(removed) == {
        "frame", "title", "entrance"
    }

    assert user.bubble_asset == "standard-bubble.svg"
    assert user.profile_asset == "standard-profile.svg"


def test_management_identity_protected(
    db, monkeypatch, appearance_enabled
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    db.add(AdminRole(
        user_id="owner", role="DA"
    ))
    db.commit()

    with pytest.raises(HTTPException) as error:
        appearance.select_reward(
            db, "owner", "frame",
            "welcome_male_gold_frame_v1",
            DELIVERED,
        )

    assert error.value.status_code == 403


def test_appearance_disabled_by_default(
    db, monkeypatch
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    monkeypatch.delenv(
        "LIDYACHAT_WELCOME_APPEARANCE_ENABLED",
        raising=False,
    )

    with pytest.raises(HTTPException) as error:
        appearance.select_reward(
            db, "owner", "frame",
            "welcome_male_gold_frame_v1",
            DELIVERED,
        )

    assert error.value.status_code == 503


def test_expired_appearance_cannot_reequip(
    db, monkeypatch, appearance_enabled
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    with pytest.raises(HTTPException):
        appearance.select_reward(
            db, "owner", "frame",
            "welcome_male_gold_frame_v1",
            DELIVERED+timedelta(days=30),
        )


@pytest.mark.parametrize("designation", [
    "dealer", "support"
])
def test_dealer_frame_protection(
    db, monkeypatch, appearance_enabled,
    designation,
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    db.add(DealerInventory(
        user_id="owner",
        active=True,
        stock=0,
    ))

    if designation == "support":
        db.add(DealerDesignation(
            user_id="owner",
            kind="support",
        ))

    db.commit()

    with pytest.raises(HTTPException) as error:
        appearance.select_reward(
            db,
            "owner",
            "frame",
            "welcome_male_gold_frame_v1",
            DELIVERED,
        )

    assert error.value.status_code == 403
    assert db.get(User, "owner").frame_asset is None
    assert db.get(User, "owner").lidya == 28100


@pytest.mark.parametrize("role", [
    "SA", "UA", "FA", "DA"
])
def test_all_management_roles(
    db, monkeypatch, appearance_enabled, role
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    db.add(AdminRole(
        user_id="owner",
        role=role,
    ))
    db.commit()

    for item in rewards_for("male", "gold"):
        with pytest.raises(HTTPException) as error:
            appearance.select_reward(
                db,
                "owner",
                item["type"],
                item["asset_key"],
                DELIVERED,
            )

        assert error.value.status_code == 403


def test_cleanup_on_account_access(
    db, monkeypatch, appearance_enabled
):
    intent, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)

    removed = appearance.cleanup_if_selected(
        db,
        db.get(User, "owner"),
        DELIVERED+timedelta(days=30),
    )

    db.commit()

    assert len(removed) == 5

    assert appearance.cleanup_if_selected(
        db,
        db.get(User, "owner"),
        DELIVERED+timedelta(days=30),
    ) == []


def test_ordinary_account_fast_path(
    db, monkeypatch, appearance_enabled
):
    seed(db, monkeypatch)

    def unexpected(*args, **kwargs):
        pytest.fail("Unexpected welcome entitlement query")

    monkeypatch.setattr(
        appearance, "inventory", unexpected
    )

    assert appearance.cleanup_if_selected(
        db, db.get(User, "owner"), DELIVERED
    ) == []


def test_entrance_only_cleanup(
    db, monkeypatch, appearance_enabled
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    appearance.select_reward(
        db,
        "owner",
        "entrance",
        "welcome_male_gold_entrance_v1",
        DELIVERED,
    )

    db.commit()

    assert appearance.cleanup_if_selected(
        db,
        db.get(User, "owner"),
        DELIVERED+timedelta(days=30),
    ) == ["entrance"]


def test_refresh_preserves_welcome_frame(
    db, monkeypatch, appearance_enabled
):
    from backend.app.appearance_refresh import refresh_user

    intent, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)

    original = appearance.active_keys

    monkeypatch.setattr(
        appearance,
        "active_keys",
        lambda session, user: original(
            session, user, DELIVERED
        ),
    )

    user = db.get(User, "owner")

    refresh_user(db, user, level=0)

    assert user.frame_asset == (
        "welcome_male_gold_frame_v1"
    )


def test_emergency_disable_clears_selection(
    db, monkeypatch, appearance_enabled
):
    intent, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_APPEARANCE_ENABLED",
        "false",
    )

    assert len(appearance.cleanup_if_selected(
        db,
        db.get(User, "owner"),
        DELIVERED,
    )) == 5

    assert db.get(User, "owner").lidya == 28100
    assert len(leases(db)) == 5

from backend.app.nobility_models import (
    NobilityPointsLedger, NobilityPointLot,
)
from backend.app.play_billing import (
    _refund_cases_sync,
    _voided_audit_rows,
    _refund_financial_review,
)
from backend.app import welcome_refunds
from copy import deepcopy


def refund_rows(db, link, token=TOKEN):
    record = db.get(
        PlayPurchaseRecord, link.receipt_id
    )

    return _voided_audit_rows(
        [{
            "purchaseToken": token,
            "orderId": record.google_order_id,
            "voidedQuantity": 1,
            "voidedTimeMillis": "1795824000000",
        }],
        {record.token_sha256: record},
    )


@pytest.mark.parametrize("paid_mode", [False, True])
def test_refund_revokes_all_selected_rewards(
    db, monkeypatch, appearance_enabled, paid_mode
):
    if paid_mode:
        monkeypatch.setenv("LIDYACHAT_WELCOME_APPEARANCE_PILOT_USER_IDS", "")
        monkeypatch.setenv("LIDYACHAT_WELCOME_PAID_APPEARANCE_ENABLED", "true")
    intent, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)

    rows = refund_rows(db, link)

    assert len(rows) == 1
    assert rows[0]["lidya"] == 28000

    assert _refund_cases_sync(db, rows)["created"] == 1

    user = db.get(User, "owner")

    assert user.lidya == 28100
    assert user.lidya_gem == 50

    assert all(
        getattr(user, column) is None
        for column in appearance.COLUMNS.values()
    )

    assert db.get(
        VipStatus, "owner"
    ).entry_effect is None

    assert inventory(db, user, DELIVERED) == []

    # Historical evidence remains available.
    assert len(leases(db)) == 5
    assert intent.status == "credited"

    assert _refund_cases_sync(db, rows)["created"] == 0

    assert len(db.scalars(
        select(PlayRefundCase)
    ).all()) == 1


def test_refund_preserves_other_tier(
    db, monkeypatch, appearance_enabled
):
    gold, gold_link = seed(db, monkeypatch)

    first_data = deepcopy(
        service.fetch_from_google(TOKEN)
    )

    call(db, gold_link)
    equip_all(db)

    bronze = prepare_intent(
        db, "owner", "bronze", NOW
    )
    bronze.created_at = NOW

    data = deepcopy(first_data)
    data["orderId"] = "BRONZE-ORDER"
    data["productLineItem"][0]["productId"] = bronze.product_id

    bronze_token = "welcome-bronze-token"

    bronze_link = capture_verified_receipt(
        db, "owner", bronze.id,
        bronze_token, data,
    )

    db.commit()

    monkeypatch.setattr(
        service, "fetch_from_google",
        lambda token: data
    )

    service.deliver(
        db,
        bronze_link.receipt_id,
        "owner",
        bronze_token,
        DELIVERED,
    )

    appearance.select_reward(
        db, "owner", "frame",
        "welcome_male_bronze_frame_v1",
        DELIVERED,
    )
    db.commit()

    _refund_cases_sync(
        db, refund_rows(db, gold_link)
    )

    user = db.get(User, "owner")
    items = inventory(db, user, DELIVERED)

    assert len(items) == 2
    assert all(x["tier"] == "bronze" for x in items)

    assert user.frame_asset == (
        "welcome_male_bronze_frame_v1"
    )

    assert user.lidya == 34100


def test_duplicate_payment_refund_safe(
    db, monkeypatch, appearance_enabled
):
    intent, original = seed(db, monkeypatch)

    data = deepcopy(
        service.fetch_from_google(TOKEN)
    )
    data["orderId"] = "DUPLICATE-ORDER"

    duplicate_token = "welcome-duplicate-token"

    duplicate = capture_verified_receipt(
        db, "owner", intent.id,
        duplicate_token, data,
    )

    db.commit()

    assert duplicate.disposition == "review"

    call(db, original)
    equip_all(db)

    _refund_cases_sync(
        db,
        refund_rows(db, duplicate, duplicate_token),
    )

    user = db.get(User, "owner")

    assert len(inventory(db, user, DELIVERED)) == 5
    assert user.lidya == 28100

    assert user.frame_asset == (
        "welcome_male_gold_frame_v1"
    )


def test_refund_before_delivery(
    db, monkeypatch
):
    intent, link = seed(db, monkeypatch)

    _refund_cases_sync(
        db, refund_rows(db, link)
    )

    with pytest.raises(HTTPException):
        call(db, link)

    unchanged(db)
    assert not leases(db)


def test_refund_transaction_rollback(
    db, monkeypatch, appearance_enabled
):
    intent, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)

    real_revoke = (
        welcome_refunds.revoke_refunded_appearance
    )

    def fail_after_revocation(session, record):
        real_revoke(session, record)
        raise RuntimeError("Simulated refund failure")

    monkeypatch.setattr(
        welcome_refunds,
        "revoke_refunded_appearance",
        fail_after_revocation,
    )

    with pytest.raises(RuntimeError):
        _refund_cases_sync(
            db, refund_rows(db, link)
        )

    user = db.get(User, "owner")

    assert user.frame_asset == (
        "welcome_male_gold_frame_v1"
    )

    assert len(inventory(db, user, DELIVERED)) == 5
    assert user.lidya == 28100

    assert not db.scalars(
        select(PlayRefundCase)
    ).all()


def test_da_welcome_financial_review(
    db, monkeypatch
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    _refund_cases_sync(
        db, refund_rows(db, link)
    )

    case = db.scalars(
        select(PlayRefundCase)
    ).one()

    result = _refund_financial_review(db, case)

    assert result["package_lidya"] == 28000
    assert result["current_balance"] == 28100
    assert result["purchase_credit_visible_in_recent_ledger"]
    assert not result["wallet_changed"]


from backend.app import welcome_recovery as recovery


@pytest.fixture
def recovery_enabled(monkeypatch):
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_RECOVERY_ENABLED",
        "true",
    )

    calls = []

    def consume(product_id, token):
        calls.append((product_id, token))

    monkeypatch.setattr(
        recovery, "_consume_google", consume
    )

    return calls


def recover_call(db, token=TOKEN, uid="owner"):
    return recovery.recover(
        db, uid, "welcome_gold_v1",
        token, DELIVERED,
    )


def test_recovery_verified_purchase(
    db, monkeypatch, recovery_enabled
):
    intent, link = seed(db, monkeypatch)

    result = recover_call(db)

    assert result["credited"]
    assert result["consumption"] == "completed"
    assert len(recovery_enabled) == 1
    assert db.get(User, "owner").lidya == 28100
    assert len(leases(db)) == 5


def test_recovery_missing_receipt(
    db, monkeypatch, recovery_enabled
):
    intent, link = seed(db, monkeypatch)

    record = db.get(
        PlayPurchaseRecord, link.receipt_id
    )

    db.delete(link)
    db.flush()
    db.delete(record)
    intent.status = "prepared"
    db.commit()

    result = recover_call(db)

    assert result["credited"]
    assert len(recovery_enabled) == 1
    assert db.get(User, "owner").lidya == 28100
    assert len(leases(db)) == 5


def test_recovery_consumption_retry(
    db, monkeypatch, recovery_enabled
):
    intent, link = seed(db, monkeypatch)

    def fail(*args):
        raise RuntimeError("Simulated Google timeout")

    monkeypatch.setattr(
        recovery, "_consume_google", fail
    )

    first = recover_call(db)

    assert first["credited"]
    assert first["consumption"] == "retry_required"

    monkeypatch.setattr(
        recovery,
        "_consume_google",
        lambda *args: recovery_enabled.append(args),
    )

    second = recover_call(db)

    assert second["already_credited"]
    assert second["consumption"] == "completed"
    assert len(recovery_enabled) == 1
    assert db.get(User, "owner").lidya == 28100
    assert len(leases(db)) == 5


def test_recovery_already_consumed(
    db, monkeypatch, recovery_enabled
):
    intent, link = seed(db, monkeypatch)
    data = service.fetch_from_google(TOKEN)

    recover_call(db)
    recovery_enabled.clear()

    data["productLineItem"][0][
        "productOfferDetails"
    ]["consumptionState"] = "CONSUMPTION_STATE_CONSUMED"

    result = recover_call(db)

    assert result["already_credited"]
    assert result["consumption"] == "completed"
    assert not recovery_enabled
    assert db.get(User, "owner").lidya == 28100


def test_recovery_duplicate_after_delivery(
    db, monkeypatch, recovery_enabled
):
    intent, link = seed(db, monkeypatch)

    data = deepcopy(
        service.fetch_from_google(TOKEN)
    )

    recover_call(db)
    recovery_enabled.clear()

    data["orderId"] = "SECOND-PAID-ORDER"

    monkeypatch.setattr(
        service, "fetch_from_google",
        lambda token: data,
    )

    result = recover_call(
        db, token="welcome-second-token"
    )

    assert result["status"] == "review_required"
    assert not result["credited"]
    assert not recovery_enabled

    assert db.get(User, "owner").lidya == 28100
    assert len(leases(db)) == 5

    assert len(db.scalars(
        select(WelcomePlayReceipt)
    ).all()) == 2


def test_recovery_foreign_account(
    db, monkeypatch, recovery_enabled
):
    seed(db, monkeypatch)

    with pytest.raises(HTTPException):
        recover_call(db, uid="another-user")

    unchanged(db)
    assert not recovery_enabled


def test_recovery_refunded_purchase(
    db, monkeypatch, recovery_enabled
):
    intent, link = seed(db, monkeypatch)

    _refund_cases_sync(
        db, refund_rows(db, link)
    )

    with pytest.raises(HTTPException):
        recover_call(db)

    unchanged(db)
    assert not recovery_enabled
    assert not leases(db)


def test_recovery_disabled(
    db, monkeypatch, recovery_enabled
):
    seed(db, monkeypatch)

    monkeypatch.delenv(
        "LIDYACHAT_WELCOME_RECOVERY_ENABLED",
        raising=False,
    )

    with pytest.raises(HTTPException) as error:
        recover_call(db)

    assert error.value.status_code == 503
    unchanged(db)
    assert not recovery_enabled


from backend.app import welcome_admin


def make_admin(db, role="DA", active=True):
    admin = User(
        id="audit-admin",
        public_id="9900000099",
        _nickname="AuditTest",
        gender="male",
        is_active=active,
        profile_completed=True,
        created_at=NOW,
        lidya=0,
        lidya_gem=0,
    )

    db.add(admin)
    db.flush()

    if role:
        db.add(AdminRole(
            user_id=admin.id,
            role=role,
        ))

    db.commit()
    return admin


@pytest.mark.parametrize("role", [
    None, "SA", "UA", "FA",
])
def test_welcome_admin_access_denied(
    db, monkeypatch, role
):
    seed(db, monkeypatch)
    admin = make_admin(db, role)

    for action in (
        welcome_admin.overview,
        welcome_admin.list_payments,
    ):
        with pytest.raises(HTTPException) as error:
            action(db, admin)

        assert error.value.status_code == 403


def test_welcome_inactive_da_denied(
    db, monkeypatch
):
    seed(db, monkeypatch)
    admin = make_admin(db, active=False)

    with pytest.raises(HTTPException) as error:
        welcome_admin.overview(db, admin)

    assert error.value.status_code == 403


def test_welcome_admin_pending_payment(
    db, monkeypatch
):
    seed(db, monkeypatch)
    admin = make_admin(db)

    report = welcome_admin.overview(db, admin)

    assert report["states"]["pending"]["count"] == 1

    assert report["states"]["pending"][
        "historically_delivered_lidya"
    ] == 0

    assert not report["revenue_verified"]
    assert not report["wallet_changed"]


def test_welcome_admin_delivered_payment(
    db, monkeypatch
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    admin = make_admin(db)

    report = welcome_admin.overview(db, admin)
    delivered = report["states"]["delivered"]

    assert delivered["count"] == 1
    assert delivered["catalog_value_kurus"] == 49999
    assert delivered["historically_delivered_lidya"] == 28000

    result = welcome_admin.list_payments(
        db, admin, status="delivered"
    )

    assert len(result["items"]) == 1
    assert result["items"][0]["public_id"] == "9900000001"

    assert db.get(User, "owner").lidya == 28100


def test_welcome_admin_refund_report(
    db, monkeypatch
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    _refund_cases_sync(
        db, refund_rows(db, link)
    )

    admin = make_admin(db)

    report = welcome_admin.overview(db, admin)

    assert report["states"]["delivered"]["count"] == 0
    assert report["states"]["refunded"]["count"] == 1

    result = welcome_admin.list_payments(
        db, admin, status="refunded"
    )

    assert len(result["items"]) == 1
    assert result["items"][0]["refund_case_id"]
    assert result["items"][0]["refund_case_status"] == "pending"


def test_welcome_admin_public_id_filter(
    db, monkeypatch
):
    seed(db, monkeypatch)
    admin = make_admin(db)

    assert len(welcome_admin.list_payments(
        db, admin, public_id="9900000001"
    )["items"]) == 1

    assert welcome_admin.list_payments(
        db, admin, public_id="9900000002"
    )["items"] == []


def test_welcome_admin_no_token_disclosure(
    db, monkeypatch
):
    import json

    intent, link = seed(db, monkeypatch)
    admin = make_admin(db)

    record = db.get(
        PlayPurchaseRecord, link.receipt_id
    )

    result = json.dumps(
        welcome_admin.list_payments(db, admin)
    )

    assert TOKEN not in result
    assert record.token_sha256 not in result
    assert "purchase_token" not in result
    assert "token_sha256" not in result


def test_welcome_admin_excludes_test_payments(
    db, monkeypatch
):
    intent, link = seed(db, monkeypatch)

    record = db.get(
        PlayPurchaseRecord, link.receipt_id
    )
    record.test_purchase = True
    db.commit()

    admin = make_admin(db)

    assert welcome_admin.list_payments(
        db, admin
    )["items"] == []

    report = welcome_admin.overview(db, admin)

    assert sum(
        x["count"]
        for x in report["states"].values()
    ) == 0

from fastapi import FastAPI, Depends, Header
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from backend.app.db import get_db
from backend.app.session import (
    UserSession, create_session, get_user_from_token,
)


@pytest.fixture
def admin_client(db):
    app = FastAPI()
    engine = db.get_bind()

    def isolated_db():
        with Session(
            engine, expire_on_commit=False
        ) as session:
            yield session

    def authenticated_user(
        authorization: str | None = Header(None),
        session=Depends(get_db),
    ):
        if (
            not authorization
            or not authorization.startswith("Bearer ")
        ):
            raise HTTPException(401, "Session required")

        token = authorization.split(" ", 1)[1]

        user = get_user_from_token(
            session, token
        )

        if user is None or not user.is_active:
            raise HTTPException(401, "Invalid session")

        return user

    app.dependency_overrides[get_db] = isolated_db

    app.include_router(
        welcome_admin.register_auth(
            authenticated_user
        )
    )
    app.include_router(appearance.register_auth(authenticated_user))

    app.include_router(
        checkout.register_auth(
            authenticated_user
        )
    )

    with TestClient(app) as client:
        yield client


ADMIN_PATH = "/v1/admin/welcome-packages"


def auth_headers(db, user):
    return {
        "Authorization": "Bearer " +
        create_session(db, user)
    }


def test_da_http_requires_real_token(
    db, monkeypatch, admin_client
):
    seed(db, monkeypatch)

    for endpoint in ("overview", "payments"):
        path = f"{ADMIN_PATH}/{endpoint}"

        assert admin_client.get(
            path
        ).status_code == 401

        assert admin_client.get(
            path,
            headers={
                "Authorization":
                    "Bearer forged-token"
            },
        ).status_code == 401


@pytest.mark.parametrize("role", [
    None, "SA", "UA", "FA", "LB", "BT"
])
def test_da_http_role_denied(
    db, monkeypatch, admin_client, role
):
    seed(db, monkeypatch)

    admin = make_admin(
        db,
        None if role in ("LB", "BT") else role,
    )

    if role in ("LB", "BT"):
        db.add(DealerInventory(
            user_id=admin.id,
            active=True,
            stock=0,
        ))

        if role == "BT":
            db.add(DealerDesignation(
                user_id=admin.id,
                kind="support",
            ))

        db.commit()

    headers = auth_headers(db, admin)

    for endpoint in ("overview", "payments"):
        result = admin_client.get(
            f"{ADMIN_PATH}/{endpoint}",
            headers=headers,
        )

        assert result.status_code == 403


def test_da_http_success_and_cache(
    db, monkeypatch, admin_client
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    admin = make_admin(db)
    headers = auth_headers(db, admin)

    for endpoint in ("overview", "payments"):
        result = admin_client.get(
            f"{ADMIN_PATH}/{endpoint}",
            headers=headers,
        )

        assert result.status_code == 200
        assert "no-store" in result.headers[
            "cache-control"
        ]
        assert result.headers["vary"] == "Authorization"

        assert result.json()["read_only"]
        assert not result.json()["wallet_changed"]
        assert TOKEN not in result.text

    db.expire_all()

    assert db.get(User, "owner").lidya == 28100


def test_da_http_revoked_role(
    db, monkeypatch, admin_client
):
    seed(db, monkeypatch)
    admin = make_admin(db)
    headers = auth_headers(db, admin)

    assert admin_client.get(
        f"{ADMIN_PATH}/overview",
        headers=headers,
    ).status_code == 200

    role = db.get(AdminRole, admin.id)
    role.role = "FA"
    db.commit()

    for endpoint in ("overview", "payments"):
        assert admin_client.get(
            f"{ADMIN_PATH}/{endpoint}",
            headers=headers,
        ).status_code == 403


def test_da_http_payment_pagination(
    db, monkeypatch, admin_client
):
    intent, original = seed(db, monkeypatch)

    data = deepcopy(
        service.fetch_from_google(TOKEN)
    )

    call(db, original)

    data["orderId"] = "SECOND-PAGINATION-ORDER"

    duplicate = capture_verified_receipt(
        db,
        "owner",
        intent.id,
        "welcome-pagination-token",
        data,
    )

    db.commit()

    assert duplicate.disposition == "review"

    admin = make_admin(db)
    headers = auth_headers(db, admin)

    first = admin_client.get(
        f"{ADMIN_PATH}/payments",
        params={"limit": 1},
        headers=headers,
    )

    assert first.status_code == 200

    page = first.json()

    assert len(page["items"]) == 1
    assert page["has_more"]
    assert page["next_before"]

    second = admin_client.get(
        f"{ADMIN_PATH}/payments",
        params={
            "limit": 1,
            "before": page["next_before"],
        },
        headers=headers,
    )

    assert second.status_code == 200

    next_page = second.json()

    assert len(next_page["items"]) == 1
    assert not next_page["has_more"]

    assert (
        page["items"][0]["receipt_id"]
        != next_page["items"][0]["receipt_id"]
    )


def test_da_http_query_validation(
    db, monkeypatch, admin_client
):
    seed(db, monkeypatch)

    admin = make_admin(db)
    headers = auth_headers(db, admin)

    for params in (
        {"limit": 101},
        {"limit": 0},
        {"before": -1},
        {"status": "unknown"},
        {"public_id": "x" * 100},
    ):
        result = admin_client.get(
            f"{ADMIN_PATH}/payments",
            params=params,
            headers=headers,
        )

        assert result.status_code == 422


@pytest.mark.parametrize("tier,count", [
    ("bronze", 2),
    ("silver", 4),
    ("gold", 5),
])
def test_da_cosmetic_package(
    db, monkeypatch, tier, count
):
    intent, link = seed(
        db, monkeypatch, tier
    )

    call(db, link)
    admin = make_admin(db)

    result = welcome_admin.payment_cosmetics(
        db, admin, link.receipt_id, DELIVERED
    )

    assert result["delivered"]
    assert len(result["items"]) == count
    assert result["read_only"]
    assert not result["wallet_changed"]

    assert all(
        item["status"] == "valid"
        and item["expires_at"]
        and item["lease_recorded"]
        for item in result["items"]
    )


def test_da_cosmetic_pending(
    db, monkeypatch
):
    intent, link = seed(db, monkeypatch)
    admin = make_admin(db)

    result = welcome_admin.payment_cosmetics(
        db, admin, link.receipt_id, DELIVERED
    )

    assert not result["delivered"]

    assert all(
        item["status"] == "pending"
        and item["expires_at"] is None
        for item in result["items"]
    )

    unchanged(db)


def test_da_cosmetic_refunded(
    db, monkeypatch
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    _refund_cases_sync(
        db, refund_rows(db, link)
    )

    admin = make_admin(db)

    result = welcome_admin.payment_cosmetics(
        db, admin, link.receipt_id, DELIVERED
    )

    assert all(
        item["status"] == "refunded"
        and item["lease_recorded"]
        for item in result["items"]
    )

    assert db.get(User, "owner").lidya == 28100


def test_da_cosmetic_expired(
    db, monkeypatch
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    admin = make_admin(db)

    result = welcome_admin.payment_cosmetics(
        db,
        admin,
        link.receipt_id,
        DELIVERED + timedelta(days=31),
    )

    assert all(
        item["status"] == "expired"
        for item in result["items"]
    )


def test_da_cosmetic_duplicate_isolation(
    db, monkeypatch
):
    intent, original = seed(db, monkeypatch)

    data = deepcopy(
        service.fetch_from_google(TOKEN)
    )

    call(db, original)

    data["orderId"] = "COSMETIC-DUPLICATE-ORDER"

    duplicate = capture_verified_receipt(
        db,
        "owner",
        intent.id,
        "welcome-cosmetic-duplicate",
        data,
    )

    db.commit()

    admin = make_admin(db)

    result = welcome_admin.payment_cosmetics(
        db, admin, duplicate.receipt_id, DELIVERED
    )

    assert not result["delivered"]

    assert all(
        item["status"] == "review"
        and item["expires_at"] is None
        and not item["lease_recorded"]
        for item in result["items"]
    )

    assert len(leases(db)) == 5


def test_da_cosmetic_http_denied(
    db, monkeypatch, admin_client
):
    intent, link = seed(db, monkeypatch)
    admin = make_admin(db, "FA")

    result = admin_client.get(
        f"{ADMIN_PATH}/payments/"
        f"{link.receipt_id}/cosmetics",
        headers=auth_headers(db, admin),
    )

    assert result.status_code == 403


def test_da_cosmetic_http_success(
    db, monkeypatch, admin_client
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    admin = make_admin(db)
    headers = auth_headers(db, admin)

    result = admin_client.get(
        f"{ADMIN_PATH}/payments/"
        f"{link.receipt_id}/cosmetics",
        headers=headers,
    )

    assert result.status_code == 200
    assert len(result.json()["items"]) == 5
    assert "no-store" in result.headers["cache-control"]
    assert TOKEN not in result.text

    missing = admin_client.get(
        f"{ADMIN_PATH}/payments/99999999/cosmetics",
        headers=headers,
    )

    assert missing.status_code == 404


from backend.app import welcome_checkout as checkout


@pytest.fixture
def checkout_ready(monkeypatch):
    for name in (
        "LIDYACHAT_WELCOME_PREPARE_ENABLED",
        "LIDYACHAT_WELCOME_DELIVERY_ENABLED",
        "LIDYACHAT_WELCOME_RECOVERY_ENABLED",
    ):
        monkeypatch.setenv(name, "true")

    monkeypatch.setattr(
        checkout, "_checkout_ready", lambda: True
    )

    monkeypatch.setattr(
        checkout.settings,
        "google_play_test_mode", False
    )


@pytest.fixture
def checkout_customer(db):
    user = User(
        id="checkout-owner",
        public_id="9900000088",
        _nickname="CheckoutTest",
        gender="male",
        profile_completed=True,
        is_active=True,
        created_at=NOW,
        lidya=100,
        lidya_gem=50,
    )

    db.add(user)
    db.commit()
    return user


@pytest.mark.parametrize("tier,price,amount", [
    ("bronze", 9999, 6000),
    ("silver", 24999, 14000),
    ("gold", 49999, 28000),
])
def test_checkout_package_preparation(
    db, checkout_ready, checkout_customer,
    tier, price, amount
):
    user = checkout_customer

    result = checkout.prepare_checkout(
        db, user.id, tier, NOW
    )

    assert result["product_id"] == f"welcome_{tier}_v1"
    assert result["catalog_price_kurus"] == price
    assert result["lidya"] == amount
    assert result["account_hash"] == _account_hash(user.id)
    assert result["launch_allowed"] is False
    assert result["credited"] is False
    assert user.lidya == 100
    assert user.lidya_gem == 50


@pytest.mark.parametrize("flag_name", [
    "LIDYACHAT_WELCOME_PREPARE_ENABLED",
    "LIDYACHAT_WELCOME_DELIVERY_ENABLED",
    "LIDYACHAT_WELCOME_RECOVERY_ENABLED",
])
def test_checkout_requires_every_gate(
    db, monkeypatch, checkout_ready,
    checkout_customer, flag_name
):
    monkeypatch.setenv(flag_name, "false")

    with pytest.raises(HTTPException) as error:
        checkout.prepare_checkout(
            db, checkout_customer.id, "gold", NOW
        )

    assert error.value.status_code == 503
    assert db.scalars(select(WelcomePurchase)).all() == []


@pytest.mark.parametrize("role", [
    "SA", "UA", "FA", "DA"
])
def test_checkout_blocks_staff(
    db, checkout_ready, checkout_customer, role
):
    user = checkout_customer

    db.add(AdminRole(
        user_id=user.id,
        role=role,
    ))

    db.commit()

    with pytest.raises(HTTPException) as error:
        checkout.prepare_checkout(
            db, user.id, "gold", NOW
        )

    assert error.value.status_code == 403


@pytest.mark.parametrize("kind", ["coin", "support"])
def test_checkout_blocks_dealers(
    db, checkout_ready, checkout_customer, kind
):
    user = checkout_customer

    db.add(DealerInventory(
        user_id=user.id,
        active=True,
        stock=0,
    ))

    db.add(DealerDesignation(
        user_id=user.id,
        kind=kind,
    ))

    db.commit()

    with pytest.raises(HTTPException) as error:
        checkout.prepare_checkout(
            db, user.id, "gold", NOW
        )

    assert error.value.status_code == 403


def test_checkout_same_intent(
    db, checkout_ready, checkout_customer
):
    uid = checkout_customer.id

    first = checkout.prepare_checkout(
        db, uid, "gold", NOW
    )

    second = checkout.prepare_checkout(
        db, uid, "gold", NOW
    )

    assert first["intent_id"] == second["intent_id"]
    assert len(db.scalars(
        select(WelcomePurchase)
    ).all()) == 1


def test_checkout_already_delivered(
    db, monkeypatch, checkout_ready
):
    intent, link = seed(db, monkeypatch)
    call(db, link)

    with pytest.raises(HTTPException) as error:
        checkout.prepare_checkout(
            db, "owner", intent.tier, DELIVERED
        )

    assert error.value.status_code == 409
    assert db.get(User, "owner").lidya == 28100


def test_checkout_expired_campaign(
    db, checkout_ready, checkout_customer
):
    with pytest.raises(HTTPException) as error:
        checkout.prepare_checkout(
            db,
            checkout_customer.id,
            "gold",
            NOW + timedelta(days=7),
        )

    assert error.value.status_code == 403


def test_checkout_test_mode_blocked(
    db, monkeypatch, checkout_ready,
    checkout_customer
):
    monkeypatch.setattr(
        checkout.settings,
        "google_play_test_mode", True
    )

    with pytest.raises(HTTPException) as error:
        checkout.prepare_checkout(
            db, checkout_customer.id, "gold", NOW
        )

    assert error.value.status_code == 503


def test_checkout_google_not_ready(
    db, monkeypatch, checkout_ready,
    checkout_customer
):
    monkeypatch.setattr(
        checkout, "_checkout_ready", lambda: False
    )

    with pytest.raises(HTTPException) as error:
        checkout.prepare_checkout(
            db, checkout_customer.id, "gold", NOW
        )

    assert error.value.status_code == 503


CHECKOUT_PATH = "/v1/welcome-packages/prepare"


@pytest.fixture
def checkout_http_customer(db, checkout_customer):
    user = checkout_customer
    user.created_at = datetime.now(timezone.utc)
    db.commit()
    return user


@pytest.mark.parametrize("tier,price,amount", [
    ("bronze", 9999, 6000),
    ("silver", 24999, 14000),
    ("gold", 49999, 28000),
])
def test_checkout_http_success(
    db, checkout_ready,
    checkout_http_customer, admin_client,
    tier, price, amount
):
    user = checkout_http_customer

    result = admin_client.post(
        CHECKOUT_PATH,
        json={"tier": tier},
        headers=auth_headers(db, user),
    )

    assert result.status_code == 200

    data = result.json()

    assert data["product_id"] == f"welcome_{tier}_v1"
    assert data["catalog_price_kurus"] == price
    assert data["lidya"] == amount
    assert data["account_hash"] == _account_hash(user.id)
    assert data["launch_allowed"] is False
    assert data["credited"] is False

    assert "no-store" in result.headers["cache-control"]
    assert "Authorization" in result.headers["vary"]

    db.expire_all()

    assert db.get(User, user.id).lidya == 100
    assert db.get(User, user.id).lidya_gem == 50


def test_checkout_http_missing_and_forged_token(
    db, checkout_ready, admin_client
):
    assert admin_client.post(
        CHECKOUT_PATH,
        json={"tier": "gold"},
    ).status_code == 401

    assert admin_client.post(
        CHECKOUT_PATH,
        json={"tier": "gold"},
        headers={
            "Authorization": "Bearer forged-token"
        },
    ).status_code == 401

    assert db.scalars(
        select(WelcomePurchase)
    ).all() == []


def test_checkout_http_duplicate_intent(
    db, checkout_ready,
    checkout_http_customer, admin_client
):
    headers = auth_headers(
        db, checkout_http_customer
    )

    first = admin_client.post(
        CHECKOUT_PATH,
        json={"tier": "gold"},
        headers=headers,
    )

    second = admin_client.post(
        CHECKOUT_PATH,
        json={"tier": "gold"},
        headers=headers,
    )

    assert first.status_code == 200
    assert second.status_code == 200

    assert (
        first.json()["intent_id"]
        == second.json()["intent_id"]
    )

    assert len(db.scalars(
        select(WelcomePurchase)
    ).all()) == 1


@pytest.mark.parametrize("field,value", [
    ("user_id", "another-user"),
    ("account_hash", "a" * 64),
    ("price_kurus", 1),
    ("lidya", 999999999),
    ("collection", "female"),
])
def test_checkout_http_rejects_tampering(
    db, checkout_ready,
    checkout_http_customer, admin_client,
    field, value
):
    result = admin_client.post(
        CHECKOUT_PATH,
        json={
            "tier": "gold",
            field: value,
        },
        headers=auth_headers(
            db, checkout_http_customer
        ),
    )

    assert result.status_code == 422

    assert db.scalars(
        select(WelcomePurchase)
    ).all() == []


def test_checkout_http_invalid_tier(
    db, checkout_ready,
    checkout_http_customer, admin_client
):
    result = admin_client.post(
        CHECKOUT_PATH,
        json={"tier": "platinum"},
        headers=auth_headers(
            db, checkout_http_customer
        ),
    )

    assert result.status_code == 422


def test_checkout_http_expired_campaign(
    db, checkout_ready,
    checkout_http_customer, admin_client
):
    user = checkout_http_customer

    user.created_at = (
        datetime.now(timezone.utc)
        - timedelta(days=7, seconds=1)
    )

    db.commit()

    result = admin_client.post(
        CHECKOUT_PATH,
        json={"tier": "gold"},
        headers=auth_headers(db, user),
    )

    assert result.status_code == 403


def test_checkout_http_staff_role_change(
    db, checkout_ready,
    checkout_http_customer, admin_client
):
    user = checkout_http_customer
    headers = auth_headers(db, user)

    db.add(AdminRole(
        user_id=user.id,
        role="DA",
    ))

    db.commit()

    result = admin_client.post(
        CHECKOUT_PATH,
        json={"tier": "gold"},
        headers=headers,
    )

    assert result.status_code == 403


def test_checkout_http_account_isolation(
    db, checkout_ready,
    checkout_http_customer, admin_client
):
    first = checkout_http_customer

    second = User(
        id="checkout-second",
        public_id="9900000089",
        _nickname="SecondCheckout",
        gender="female",
        profile_completed=True,
        is_active=True,
        created_at=datetime.now(timezone.utc),
        lidya=100,
        lidya_gem=50,
    )

    db.add(second)
    db.commit()

    a = admin_client.post(
        CHECKOUT_PATH,
        json={"tier": "gold"},
        headers=auth_headers(db, first),
    )

    b = admin_client.post(
        CHECKOUT_PATH,
        json={"tier": "gold"},
        headers=auth_headers(db, second),
    )

    assert a.status_code == 200
    assert b.status_code == 200

    x, y = a.json(), b.json()

    assert x["intent_id"] != y["intent_id"]
    assert x["account_hash"] != y["account_hash"]

    assert x["account_hash"] == _account_hash(first.id)
    assert y["account_hash"] == _account_hash(second.id)

    assert x["collection"] == "male"
    assert y["collection"] == "female"

    assert x["lidya"] == y["lidya"] == 28000


def test_checkout_http_gate_disabled(
    db, monkeypatch, checkout_ready,
    checkout_http_customer, admin_client
):
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_PREPARE_ENABLED",
        "false"
    )

    result = admin_client.post(
        CHECKOUT_PATH,
        json={"tier": "gold"},
        headers=auth_headers(
            db, checkout_http_customer
        ),
    )

    assert result.status_code == 503

    assert db.scalars(
        select(WelcomePurchase)
    ).all() == []


def test_checkout_http_inactive_account(
    db, checkout_ready,
    checkout_http_customer, admin_client
):
    user = checkout_http_customer

    headers = auth_headers(db, user)

    user.is_active = False
    db.commit()

    result = admin_client.post(
        CHECKOUT_PATH,
        json={"tier": "gold"},
        headers=headers,
    )

    assert result.status_code == 401

    assert db.scalars(
        select(WelcomePurchase)
    ).all() == []


def test_checkout_status_available(
    db, checkout_ready, checkout_customer
):
    result = checkout.checkout_status(
        db, checkout_customer, NOW
    )

    assert result["preparation_enabled"]
    assert result["available_tiers"] == [
        "bronze", "silver", "gold"
    ]
    assert result["launch_allowed"] is False
    assert result["read_only"]
    assert db.scalars(select(WelcomePurchase)).all() == []


def test_checkout_status_gate_disabled(
    db, monkeypatch, checkout_ready,
    checkout_customer
):
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_PREPARE_ENABLED",
        "false"
    )

    result = checkout.checkout_status(
        db, checkout_customer, NOW
    )

    assert not result["preparation_enabled"]
    assert result["available_tiers"] == []


def test_checkout_status_staff(
    db, checkout_ready, checkout_customer
):
    db.add(AdminRole(
        user_id=checkout_customer.id,
        role="DA"
    ))

    db.commit()

    result = checkout.checkout_status(
        db, checkout_customer, NOW
    )

    assert result["available_tiers"] == []


def test_checkout_status_dealer(
    db, checkout_ready, checkout_customer
):
    db.add(DealerInventory(
        user_id=checkout_customer.id,
        active=True,
        stock=0
    ))

    db.commit()

    result = checkout.checkout_status(
        db, checkout_customer, NOW
    )

    assert result["available_tiers"] == []


def test_checkout_status_expired(
    db, checkout_ready, checkout_customer
):
    result = checkout.checkout_status(
        db,
        checkout_customer,
        NOW + timedelta(days=7)
    )

    assert not result["preparation_enabled"]
    assert result["available_tiers"] == []


def test_checkout_status_delivered_excluded(
    db, monkeypatch, checkout_ready
):
    intent, link = seed(db, monkeypatch)

    call(db, link)

    user = db.get(User, "owner")

    result = checkout.checkout_status(
        db, user, DELIVERED
    )

    assert result["available_tiers"] == [
        "bronze", "silver"
    ]

    assert user.lidya == 28100


def test_checkout_status_collection_changed(
    db, checkout_ready, checkout_customer
):
    user = checkout_customer

    checkout.prepare_checkout(
        db, user.id, "gold", NOW
    )

    user.gender = "female"
    db.commit()

    result = checkout.checkout_status(
        db, user, NOW
    )

    assert result["available_tiers"] == [
        "bronze", "silver"
    ]

    assert user.lidya == 100


def test_checkout_status_http(
    db, checkout_ready,
    checkout_http_customer, admin_client
):
    path = "/v1/welcome-packages/checkout-status"

    assert admin_client.get(path).status_code == 401

    result = admin_client.get(
        path,
        headers=auth_headers(
            db, checkout_http_customer
        )
    )

    assert result.status_code == 200
    assert len(result.json()["available_tiers"]) == 3
    assert result.json()["launch_allowed"] is False
    assert "no-store" in result.headers["cache-control"]
    assert "Authorization" in result.headers["vary"]

    assert db.scalars(select(WelcomePurchase)).all() == []


COMPLETE_PATH = "/v1/welcome-packages/checkout-complete"


@pytest.fixture
def complete_clock(monkeypatch):
    monkeypatch.setattr(
        checkout,
        "recover_purchase",
        lambda db, uid, product, token:
            recovery.recover(
                db, uid, product, token, DELIVERED
            )
    )


def post_complete(
    client, headers=None,
    token=TOKEN,
    product="welcome_gold_v1",
    **extra
):
    return client.post(
        COMPLETE_PATH,
        headers=headers or {},
        json={
            "product_id": product,
            "purchase_token": token,
            **extra
        },
    )


def test_complete_http_delivery(
    db, monkeypatch, recovery_enabled,
    complete_clock, admin_client
):
    intent, link = seed(db, monkeypatch)
    user = db.get(User, "owner")

    result = post_complete(
        admin_client, auth_headers(db, user)
    )

    assert result.status_code == 200
    assert result.json()["credited"]
    assert result.json()["consumption"] == "completed"
    assert TOKEN not in result.text
    assert "no-store" in result.headers["cache-control"]

    db.expire_all()

    assert db.get(User, "owner").lidya == 28100
    assert len(leases(db)) == 5
    assert len(recovery_enabled) == 1


def test_complete_http_duplicate(
    db, monkeypatch, recovery_enabled,
    complete_clock, admin_client
):
    seed(db, monkeypatch)

    headers = auth_headers(
        db, db.get(User, "owner")
    )

    first = post_complete(admin_client, headers)
    second = post_complete(admin_client, headers)

    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["credited"]
    assert second.json()["already_credited"]

    db.expire_all()

    assert db.get(User, "owner").lidya == 28100
    assert len(leases(db)) == 5


def test_complete_http_consumption_retry(
    db, monkeypatch, recovery_enabled,
    complete_clock, admin_client
):
    seed(db, monkeypatch)

    headers = auth_headers(
        db, db.get(User, "owner")
    )

    def fail(*args):
        raise RuntimeError("Google timeout")

    monkeypatch.setattr(
        recovery, "_consume_google", fail
    )

    first = post_complete(admin_client, headers)

    assert first.status_code == 200
    assert first.json()["credited"]
    assert first.json()["consumption"] == "retry_required"

    monkeypatch.setattr(
        recovery, "_consume_google",
        lambda *args: recovery_enabled.append(args)
    )

    second = post_complete(admin_client, headers)

    assert second.status_code == 200
    assert second.json()["already_credited"]
    assert second.json()["consumption"] == "completed"

    db.expire_all()

    assert db.get(User, "owner").lidya == 28100
    assert len(leases(db)) == 5


def test_complete_http_foreign_account(
    db, monkeypatch, recovery_enabled,
    complete_clock, admin_client
):
    seed(db, monkeypatch)
    other = make_admin(db, role=None)

    result = post_complete(
        admin_client, auth_headers(db, other)
    )

    assert result.status_code == 409

    db.expire_all()
    unchanged(db)

    assert not recovery_enabled


def test_complete_http_missing_session(
    db, recovery_enabled,
    complete_clock, admin_client
):
    assert post_complete(
        admin_client
    ).status_code == 401

    assert post_complete(
        admin_client,
        {"Authorization": "Bearer forged-token"}
    ).status_code == 401

    assert not recovery_enabled


def test_complete_http_normal_product_blocked(
    db, monkeypatch, recovery_enabled,
    complete_clock, admin_client
):
    seed(db, monkeypatch)

    result = post_complete(
        admin_client,
        auth_headers(db, db.get(User, "owner")),
        product="lidya_001"
    )

    assert result.status_code == 422
    assert not recovery_enabled
    unchanged(db)


def test_complete_http_manipulated_amount(
    db, monkeypatch, recovery_enabled,
    complete_clock, admin_client
):
    seed(db, monkeypatch)

    result = post_complete(
        admin_client,
        auth_headers(db, db.get(User, "owner")),
        lidya=999999999
    )

    assert result.status_code == 422
    unchanged(db)
    assert not recovery_enabled


def test_complete_http_invalid_token(
    db, monkeypatch, recovery_enabled,
    complete_clock, admin_client
):
    seed(db, monkeypatch)

    result = post_complete(
        admin_client,
        auth_headers(db, db.get(User, "owner")),
        token="short"
    )

    assert result.status_code == 422
    assert not recovery_enabled
    unchanged(db)


def test_complete_http_refunded(
    db, monkeypatch, recovery_enabled,
    complete_clock, admin_client
):
    intent, link = seed(db, monkeypatch)

    _refund_cases_sync(
        db, refund_rows(db, link)
    )

    result = post_complete(
        admin_client,
        auth_headers(db, db.get(User, "owner"))
    )

    assert result.status_code == 409
    assert not recovery_enabled
    unchanged(db)


def test_complete_http_gate_disabled(
    db, monkeypatch, recovery_enabled,
    complete_clock, admin_client
):
    seed(db, monkeypatch)

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_RECOVERY_ENABLED",
        "false"
    )

    result = post_complete(
        admin_client,
        auth_headers(db, db.get(User, "owner"))
    )

    assert result.status_code == 503
    unchanged(db)
    assert not recovery_enabled


def test_complete_http_test_mode_blocked(
    db, monkeypatch, recovery_enabled,
    complete_clock, admin_client
):
    seed(db, monkeypatch)

    monkeypatch.setattr(
        service.settings,
        "google_play_test_mode", True
    )

    result = post_complete(
        admin_client,
        auth_headers(db, db.get(User, "owner"))
    )

    assert result.status_code == 503
    unchanged(db)
    assert not recovery_enabled


def test_complete_http_late_payment_review(
    db, monkeypatch, recovery_enabled,
    complete_clock, admin_client
):
    seed(db, monkeypatch, late=True)

    result = post_complete(
        admin_client,
        auth_headers(db, db.get(User, "owner"))
    )

    assert result.status_code == 200
    assert result.json()["status"] == "review_required"
    assert not result.json()["credited"]

    unchanged(db)
    assert not recovery_enabled


def test_complete_http_missing_receipt_recovery(
    db, monkeypatch, recovery_enabled,
    complete_clock, admin_client
):
    intent, link = seed(db, monkeypatch)

    record = db.get(
        PlayPurchaseRecord, link.receipt_id
    )

    db.delete(link)
    db.flush()
    db.delete(record)

    intent.status = "prepared"
    db.commit()

    result = post_complete(
        admin_client,
        auth_headers(db, db.get(User, "owner"))
    )

    assert result.status_code == 200
    assert result.json()["credited"]

    db.expire_all()

    assert db.get(User, "owner").lidya == 28100
    assert len(leases(db)) == 5


from backend.app.welcome_purchase_models import (
    WelcomeLaunchPermit,
)

LAUNCH_PATH = "/v1/welcome-packages/launch-authorize"
REQUEST_ID = "a" * 32


@pytest.fixture
def launch_ready(
    monkeypatch, checkout_ready, checkout_customer
):
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_LAUNCH_ENABLED",
        "true",
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_LAUNCH_PILOT_IDS",
        str(checkout_customer.public_id),
    )


def test_launch_disabled_by_default(
    db, monkeypatch, checkout_ready,
    checkout_customer
):
    monkeypatch.delenv(
        "LIDYACHAT_WELCOME_LAUNCH_ENABLED",
        raising=False,
    )

    with pytest.raises(HTTPException) as error:
        checkout.reserve_launch(
            db, checkout_customer.id,
            "gold", REQUEST_ID, NOW
        )

    assert error.value.status_code == 503
    assert db.scalars(select(WelcomeLaunchPermit)).all() == []


def test_launch_nonpilot_blocked(
    db, monkeypatch, launch_ready,
    checkout_customer
):
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_LAUNCH_PILOT_IDS",
        "9999999999",
    )

    with pytest.raises(HTTPException) as error:
        checkout.reserve_launch(
            db, checkout_customer.id,
            "gold", REQUEST_ID, NOW
        )

    assert error.value.status_code == 403
    assert db.scalars(select(WelcomeLaunchPermit)).all() == []


@pytest.mark.parametrize("tier,price", [
    ("bronze", 9999),
    ("silver", 24999),
    ("gold", 49999),
])
def test_launch_authoritative_permit(
    db, launch_ready, checkout_customer,
    tier, price
):
    result = checkout.reserve_launch(
        db, checkout_customer.id,
        tier, REQUEST_ID, NOW
    )

    assert result["launch_allowed"] is False
    assert result["reservation_created"] is True
    assert result["commit_required"] is True
    assert result["credited"] is False
    assert result["product_id"] == f"welcome_{tier}_v1"
    assert result["account_hash"] == _account_hash(
        checkout_customer.id
    )

    assert result["currency"] == "TRY"
    assert result["catalog_price_kurus"] == price
    assert result["price_micros"] == price * 10000

    assert datetime.fromisoformat(
        result["expires_at"]
    ) == NOW + timedelta(seconds=90)

    permit = db.get(
        WelcomeLaunchPermit,
        result["intent_id"]
    )

    assert permit.permit_id == result["permit_id"]
    assert permit.request_id == REQUEST_ID
    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50


@pytest.mark.parametrize("seconds", [0, 30, 89])
def test_launch_repeat_and_expired_permit_blocked(
    db, launch_ready, checkout_customer, seconds
):
    checkout.reserve_launch(
        db, checkout_customer.id,
        "gold", REQUEST_ID, NOW
    )

    with pytest.raises(HTTPException) as error:
        checkout.reserve_launch(
            db,
            checkout_customer.id,
            "gold",
            "b" * 32,
            NOW + timedelta(seconds=seconds),
        )

    assert error.value.status_code == 409

    assert len(db.scalars(
        select(WelcomeLaunchPermit)
    ).all()) == 1


def test_launch_separate_tiers(
    db, launch_ready, checkout_customer
):
    ids = set()

    for tier in ("bronze", "silver", "gold"):
        result = checkout.reserve_launch(
            db, checkout_customer.id,
            tier, REQUEST_ID, NOW
        )

        ids.add(result["permit_id"])

    assert len(ids) == 3
    assert checkout_customer.lidya == 100


def test_launch_staff_blocked(
    db, launch_ready, checkout_customer
):
    db.add(AdminRole(
        user_id=checkout_customer.id,
        role="DA",
    ))

    db.commit()

    with pytest.raises(HTTPException) as error:
        checkout.reserve_launch(
            db, checkout_customer.id,
            "gold", REQUEST_ID, NOW
        )

    assert error.value.status_code == 403


def test_launch_campaign_boundary(
    db, launch_ready, checkout_customer
):
    result = checkout.reserve_launch(
        db, checkout_customer.id,
        "gold", REQUEST_ID,
        NOW + timedelta(days=7, seconds=-30),
    )

    assert datetime.fromisoformat(
        result["expires_at"]
    ) == NOW + timedelta(days=7)


def test_launch_http_authentication(
    db, launch_ready, checkout_http_customer,
    admin_client
):
    payload = {
        "tier": "gold",
        "request_id": REQUEST_ID,
    }

    assert admin_client.post(
        LAUNCH_PATH, json=payload
    ).status_code == 401

    response = admin_client.post(
        LAUNCH_PATH,
        json=payload,
        headers=auth_headers(
            db, checkout_http_customer
        ),
    )

    assert response.status_code == 200
    assert response.json()["launch_allowed"] is False
    assert response.json()["commit_required"] is True
    assert "no-store" in response.headers["cache-control"]

    db.expire_all()

    assert db.get(
        User, checkout_http_customer.id
    ).lidya == 100


def test_launch_http_price_tampering(
    db, launch_ready, checkout_http_customer,
    admin_client
):
    response = admin_client.post(
        LAUNCH_PATH,
        json={
            "tier": "gold",
            "request_id": REQUEST_ID,
            "price_micros": 1,
        },
        headers=auth_headers(
            db, checkout_http_customer
        ),
    )

    assert response.status_code == 422

    assert db.scalars(
        select(WelcomeLaunchPermit)
    ).all() == []


def test_launch_status_pilot_tiers(
    db, launch_ready, checkout_customer
):
    result = checkout.checkout_status(
        db, checkout_customer, NOW
    )

    assert result["launch_allowed"] is True
    assert result["launch_tiers"] == [
        "bronze", "silver", "gold"
    ]


def test_launch_status_reserved_excluded(
    db, launch_ready, checkout_customer
):
    checkout.reserve_launch(
        db, checkout_customer.id,
        "gold", REQUEST_ID, NOW
    )

    result = checkout.checkout_status(
        db, checkout_customer, NOW
    )

    assert result["available_tiers"] == [
        "bronze", "silver"
    ]

    assert result["launch_tiers"] == [
        "bronze", "silver"
    ]


def test_launch_status_expired_reservation_reusable(
    db, launch_ready, checkout_customer
):
    checkout.reserve_launch(
        db, checkout_customer.id,
        "gold", REQUEST_ID, NOW
    )

    result = checkout.checkout_status(
        db, checkout_customer,
        NOW + timedelta(seconds=91)
    )

    assert "gold" in result["available_tiers"]
    assert "gold" in result["launch_tiers"]


def test_launch_status_nonpilot(
    db, monkeypatch, launch_ready,
    checkout_customer
):
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_LAUNCH_PILOT_IDS",
        "9999999999",
    )

    result = checkout.checkout_status(
        db, checkout_customer, NOW
    )

    assert result["launch_allowed"] is False
    assert result["launch_tiers"] == []
    assert result["preparation_enabled"] is True


from backend.app.welcome_payment_status import payment_status

PAYMENT_STATUS_PATH = "/v1/welcome-packages/payment-status"


def gold_payment_state(db, user, now=NOW):

    result = payment_status(db, user, now)

    assert result["read_only"] is True
    assert result["wallet_changed"] is False
    assert result["automatic_reissue"] is False

    return next(
        x for x in result["items"]
        if x["tier"] == "gold"
    )


def test_payment_status_empty(
    db, checkout_customer
):
    item = gold_payment_state(
        db, checkout_customer
    )

    assert item["status"] == "not_started"
    assert not item["repurchase_blocked"]


def test_payment_status_prepared(
    db, checkout_ready, checkout_customer
):
    checkout.prepare_checkout(
        db, checkout_customer.id, "gold", NOW
    )

    item = gold_payment_state(
        db, checkout_customer
    )

    assert item["status"] == "prepared"
    assert not item["repurchase_blocked"]


@pytest.mark.parametrize("seconds,expected", [
    (30, "authorization_reserved"),
    (90, "reservation_expired"),
    (864000, "reservation_expired"),
])
def test_payment_status_reserved(
    db, launch_ready, checkout_customer,
    seconds, expected
):
    checkout.reserve_launch(
        db, checkout_customer.id,
        "gold", REQUEST_ID, NOW
    )

    item = gold_payment_state(
        db, checkout_customer,
        NOW + timedelta(seconds=seconds)
    )

    assert item["status"] == expected
    assert item["repurchase_blocked"] == (
        expected != "reservation_expired"
    )
    assert checkout_customer.lidya == 100

    assert len(db.scalars(
        select(WelcomeLaunchPermit)
    ).all()) == 1


@pytest.mark.parametrize("expected", [
    "delivery_pending",
    "review_required",
    "delivered",
    "refund_recorded",
])
def test_payment_status_receipt_lifecycle(
    db, monkeypatch, expected
):
    intent, link = seed(
        db, monkeypatch,
        late=expected == "review_required",
    )

    if expected in ("delivered", "refund_recorded"):
        call(db, link)

    if expected == "refund_recorded":
        _refund_cases_sync(
            db, refund_rows(db, link)
        )

    user = db.get(User, "owner")
    previous = user.lidya

    item = gold_payment_state(
        db, user, DELIVERED
    )

    assert item["status"] == expected
    assert item["repurchase_blocked"]
    assert user.lidya == previous


def test_payment_status_http_owner_isolation(
    db, monkeypatch, admin_client,
    checkout_customer
):
    seed(db, monkeypatch)

    assert admin_client.get(
        PAYMENT_STATUS_PATH
    ).status_code == 401

    owner = db.get(User, "owner")

    result = admin_client.get(
        PAYMENT_STATUS_PATH,
        headers=auth_headers(db, owner),
    )

    assert result.status_code == 200
    assert "no-store" in result.headers["cache-control"]

    assert any(
        x["status"] == "delivery_pending"
        for x in result.json()["items"]
    )

    result = admin_client.get(
        PAYMENT_STATUS_PATH,
        headers=auth_headers(db, checkout_customer),
    )

    assert result.status_code == 200

    assert all(
        x["status"] == "not_started"
        for x in result.json()["items"]
    )


def test_da_unresolved_authorization_queue(
    db, launch_ready, checkout_customer,
    admin_client
):
    checkout.reserve_launch(
        db, checkout_customer.id,
        "gold", REQUEST_ID, NOW
    )

    path = (
        ADMIN_PATH + "/unresolved-authorizations"
    )

    assert admin_client.get(
        path,
        headers=auth_headers(db, checkout_customer),
    ).status_code == 403

    admin = make_admin(db, "DA")
    headers = auth_headers(db, admin)

    result = admin_client.get(
        path, headers=headers
    )

    assert result.status_code == 200
    assert len(result.json()["items"]) == 1

    item = result.json()["items"][0]

    assert item["public_id"] == checkout_customer.public_id
    assert item["repurchase_blocked"]
    assert not item["receipt_recorded"]
    assert result.json()["wallet_changed"] is False

    assert admin_client.get(
        path + "?public_id=9999999999",
        headers=headers,
    ).json()["items"] == []

    assert checkout_customer.lidya == 100


@pytest.mark.parametrize("mode", [
    "missing_product",
    "extra_field",
    "invalid_token_type",
])
def test_payment_validation_redaction(
    db, checkout_customer, admin_client, mode
):
    secret = "PRIVATE-RECEIPT-NEVER-REFLECT-001"

    payload = {
        "product_id": "welcome_gold_v1",
        "purchase_token": secret,
    }

    if mode == "missing_product":
        del payload["product_id"]

    elif mode == "extra_field":
        payload["unexpected"] = secret

    else:
        payload["purchase_token"] = {
            "private": secret
        }

    result = admin_client.post(
        "/v1/welcome-packages/checkout-complete",
        json=payload,
        headers=auth_headers(db, checkout_customer),
    )

    assert result.status_code == 422
    assert secret not in result.text
    assert "no-store" in result.headers["cache-control"]
    assert checkout_customer.lidya == 100


@pytest.fixture
def reserved_attempt(
    db, launch_ready, checkout_customer
):
    return checkout.reserve_launch(
        db, checkout_customer.id,
        "gold", REQUEST_ID, NOW
    )


def transition(
    db, customer, permit, action,
    now=NOW, **changes
):
    params = {
        "tier": "gold",
        "permit_id": permit["permit_id"],
        "request_id": permit["request_id"],
        "action": action,
        "now": now,
    }

    params.update(changes)

    return checkout.transition_launch(
        db, customer.id, **params
    )


def test_two_phase_commit_once(
    db, checkout_customer, reserved_attempt
):
    assert not reserved_attempt["launch_allowed"]

    result = transition(
        db, checkout_customer,
        reserved_attempt, "commit"
    )

    assert result["launch_allowed"] is True
    assert result["status"] == "committed"
    assert result["wallet_changed"] is False

    with pytest.raises(HTTPException) as error:
        transition(
            db, checkout_customer,
            reserved_attempt, "commit"
        )

    assert error.value.status_code == 409
    assert checkout_customer.lidya == 100


def test_uncommitted_release_and_reissue(
    db, checkout_customer, reserved_attempt
):
    result = transition(
        db, checkout_customer,
        reserved_attempt, "release"
    )

    assert result["status"] == "released"
    assert not result["launch_allowed"]

    replacement = checkout.reserve_launch(
        db, checkout_customer.id,
        "gold", "b" * 32, NOW
    )

    assert replacement["permit_id"] != \
        reserved_attempt["permit_id"]

    history = db.get(
        WelcomeLaunchAttempt,
        reserved_attempt["permit_id"],
    )

    assert history.state == "released"

    with pytest.raises(HTTPException) as error:
        transition(
            db, checkout_customer,
            reserved_attempt, "commit"
        )

    assert error.value.status_code == 409


def test_expired_reservation_release(
    db, checkout_customer, reserved_attempt
):
    result = transition(
        db, checkout_customer,
        reserved_attempt, "release",
        NOW + timedelta(seconds=91),
    )

    assert result["status"] == "released"
    assert db.scalars(
        select(WelcomeLaunchPermit)
    ).all() == []


def test_expired_reservation_commit_blocked(
    db, checkout_customer, reserved_attempt
):
    with pytest.raises(HTTPException) as error:
        transition(
            db, checkout_customer,
            reserved_attempt, "commit",
            NOW + timedelta(seconds=90),
        )

    assert error.value.status_code == 409


def test_committed_payment_release_blocked(
    db, checkout_customer, reserved_attempt
):
    transition(
        db, checkout_customer,
        reserved_attempt, "commit"
    )

    with pytest.raises(HTTPException) as error:
        transition(
            db, checkout_customer,
            reserved_attempt, "release",
            NOW + timedelta(days=10),
        )

    assert error.value.status_code == 409
    assert len(db.scalars(
        select(WelcomeLaunchPermit)
    ).all()) == 1


@pytest.mark.parametrize("changes", [
    {
        "permit_id":
        "12345678-1234-1234-1234-123456789012"
    },
    {"request_id": "f" * 32},
])
def test_transition_wrong_binding(
    db, checkout_customer,
    reserved_attempt, changes
):
    with pytest.raises(HTTPException) as error:
        transition(
            db, checkout_customer,
            reserved_attempt, "release",
            **changes
        )

    assert error.value.status_code == 409


def test_legacy_reservation_cannot_release(
    db, checkout_customer, reserved_attempt
):
    history = db.get(
        WelcomeLaunchAttempt,
        reserved_attempt["permit_id"],
    )

    db.delete(history)
    db.commit()

    with pytest.raises(HTTPException) as error:
        transition(
            db, checkout_customer,
            reserved_attempt, "release"
        )

    assert error.value.status_code == 409


def test_transition_other_account_blocked(
    db, reserved_attempt
):
    other = make_admin(db, None)

    with pytest.raises(HTTPException) as error:
        transition(
            db, other,
            reserved_attempt, "release"
        )

    assert error.value.status_code == 404


def test_transition_commit_gate(
    db, monkeypatch, checkout_customer,
    reserved_attempt
):
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_LAUNCH_ENABLED",
        "false",
    )

    with pytest.raises(HTTPException) as error:
        transition(
            db, checkout_customer,
            reserved_attempt, "commit"
        )

    assert error.value.status_code == 403


def test_transition_release_when_sales_disabled(
    db, monkeypatch, checkout_customer,
    reserved_attempt
):
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_LAUNCH_ENABLED",
        "false",
    )

    result = transition(
        db, checkout_customer,
        reserved_attempt, "release"
    )

    assert result["status"] == "released"


def test_transition_http_authentication(
    db, admin_client,
    checkout_customer, reserved_attempt
):
    path = "/v1/welcome-packages/launch-release"

    payload = {
        "tier": "gold",
        "permit_id": reserved_attempt["permit_id"],
        "request_id": reserved_attempt["request_id"],
    }

    assert admin_client.post(
        path, json=payload
    ).status_code == 401

    headers = auth_headers(
        db, checkout_customer
    )

    invalid = admin_client.post(
        path,
        json={**payload, "wallet_changed": True},
        headers=headers,
    )

    assert invalid.status_code == 422

    result = admin_client.post(
        path, json=payload, headers=headers
    )

    assert result.status_code == 200
    assert result.json()["status"] == "released"
    assert result.json()["wallet_changed"] is False
    assert "no-store" in result.headers["cache-control"]


@pytest.mark.parametrize("seconds", [1, 30, 90, 864000])
def test_committed_payment_status_locked(
    db, checkout_customer,
    reserved_attempt, seconds
):
    transition(
        db, checkout_customer,
        reserved_attempt, "commit"
    )

    item = gold_payment_state(
        db, checkout_customer,
        NOW + timedelta(seconds=seconds)
    )

    assert item["status"] == "payment_unknown"
    assert item["authorization_stage"] == "committed"
    assert item["repurchase_blocked"] is True
    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50


def test_released_payment_status(
    db, checkout_customer, reserved_attempt
):
    transition(
        db, checkout_customer,
        reserved_attempt, "release"
    )

    item = gold_payment_state(
        db, checkout_customer, NOW
    )

    assert item["status"] == "prepared"
    assert item["authorization_stage"] == "none"
    assert item["repurchase_blocked"] is False

    attempt = db.get(
        WelcomeLaunchAttempt,
        reserved_attempt["permit_id"]
    )

    assert attempt.state == "released"


def test_replacement_payment_status(
    db, checkout_customer, reserved_attempt
):
    transition(
        db, checkout_customer,
        reserved_attempt, "release"
    )

    replacement = checkout.reserve_launch(
        db, checkout_customer.id,
        "gold", "b" * 32, NOW
    )

    assert replacement["permit_id"] != \
        reserved_attempt["permit_id"]

    item = gold_payment_state(
        db, checkout_customer, NOW
    )

    assert item["status"] == "authorization_reserved"
    assert item["authorization_stage"] == "reserved"
    assert item["repurchase_blocked"] is True


def test_legacy_payment_status_locked(
    db, checkout_customer, reserved_attempt
):
    attempt = db.get(
        WelcomeLaunchAttempt,
        reserved_attempt["permit_id"]
    )

    db.delete(attempt)
    db.commit()

    item = gold_payment_state(
        db, checkout_customer, NOW
    )

    assert item["status"] == "payment_unknown"
    assert item["authorization_stage"] == "legacy_unknown"
    assert item["repurchase_blocked"] is True


@pytest.mark.parametrize("invalid_state", [
    "released",
    "wrong_request",
])
def test_inconsistent_payment_status_locked(
    db, checkout_customer,
    reserved_attempt, invalid_state
):
    attempt = db.get(
        WelcomeLaunchAttempt,
        reserved_attempt["permit_id"]
    )

    if invalid_state == "released":
        attempt.state = "released"
    else:
        attempt.request_id = "f" * 32

    db.commit()

    item = gold_payment_state(
        db, checkout_customer, NOW
    )

    assert item["status"] == "payment_unknown"
    assert item["authorization_stage"] == "invalid"
    assert item["repurchase_blocked"] is True


@pytest.mark.parametrize("stage", [
    "reserved",
    "committed",
    "released",
])
def test_da_authorization_stage_lifecycle(
    db, checkout_customer,
    reserved_attempt, stage
):
    from backend.app.welcome_admin import (
        unresolved_authorizations,
    )

    if stage == "committed":

        transition(
            db, checkout_customer,
            reserved_attempt, "commit"
        )

    elif stage == "released":

        transition(
            db, checkout_customer,
            reserved_attempt, "release"
        )

    admin = make_admin(db, "DA")

    result = unresolved_authorizations(
        db, admin,
        public_id=checkout_customer.public_id,
        now=NOW,
    )

    assert result["read_only"] is True
    assert result["wallet_changed"] is False
    assert result["automatic_reissue"] is False

    if stage == "released":

        assert result["items"] == []

    else:

        assert len(result["items"]) == 1

        item = result["items"][0]

        assert item["authorization_stage"] == stage

        assert item["status"] == (
            "authorization_reserved"
            if stage == "reserved"
            else "payment_unknown"
        )

        assert item["repurchase_blocked"] is True
        assert item["receipt_recorded"] is False

        assert "permit_id" not in item
        assert "request_id" not in item
        assert "purchase_token" not in item

    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50


def nonfinal_google_payload(user, state):
    return {
        "purchaseStateContext": {
            "purchaseState": state,
        },
        "obfuscatedExternalAccountId":
            _account_hash(user.id),
        "productLineItem": [{
            "productId": "welcome_gold_v1",
        }],
    }


@pytest.fixture
def committed_nonfinal_payment(
    db, checkout_customer, reserved_attempt
):
    transition(
        db, checkout_customer,
        reserved_attempt, "commit"
    )

    return reserved_attempt


def assert_nonfinal_integrity(db, user, permit):
    from backend.app.system_data import LidyaLedger

    db.expire_all()

    assert user.lidya == 100
    assert user.lidya_gem == 50

    for model in (
        PlayPurchaseRecord,
        WelcomePlayReceipt,
        CosmeticLease,
    ):
        assert not db.scalars(select(model)).all()

    assert not db.scalars(
        select(LidyaLedger).where(
            LidyaLedger.operation == "google_play_credit"
        )
    ).all()

    attempt = db.get(
        WelcomeLaunchAttempt,
        permit["permit_id"]
    )

    assert attempt.state == "committed"

    item = gold_payment_state(db, user, DELIVERED)

    assert item["repurchase_blocked"] is True
    assert item["authorization_stage"] == "committed"


@pytest.mark.parametrize("state,expected", [
    ("PENDING", "google_pending"),
    ("CANCELLED", "google_cancelled"),
])
def test_nonfinal_recovery_integrity(
    db, monkeypatch, checkout_customer,
    committed_nonfinal_payment,
    recovery_enabled, state, expected
):
    data = nonfinal_google_payload(
        checkout_customer, state
    )

    monkeypatch.setattr(
        service, "fetch_from_google",
        lambda token: data,
    )

    for _ in range(3):

        result = recover_call(
            db, uid=checkout_customer.id
        )

        assert result["status"] == expected
        assert result["google_live_verified"] is True
        assert result["credited"] is False
        assert result["already_credited"] is False
        assert result["wallet_changed"] is False
        assert result["automatic_reissue"] is False
        assert result["repurchase_blocked"] is True
        assert result["consumption"] == "not_attempted"

    assert not recovery_enabled

    assert_nonfinal_integrity(
        db, checkout_customer,
        committed_nonfinal_payment
    )


@pytest.mark.parametrize("mode", [
    "foreign_account",
    "missing_account",
    "wrong_product",
    "test_payment",
    "unknown_state",
    "missing_context",
    "multiple_products",
    "invalid_line_item",
])
def test_nonfinal_invalid_google_response(
    db, monkeypatch, checkout_customer,
    committed_nonfinal_payment,
    recovery_enabled, mode
):
    data = nonfinal_google_payload(
        checkout_customer, "PENDING"
    )

    if mode == "foreign_account":
        data["obfuscatedExternalAccountId"] = \
            _account_hash("foreign-user")

    elif mode == "missing_account":
        del data["obfuscatedExternalAccountId"]

    elif mode == "wrong_product":
        data["productLineItem"][0]["productId"] = \
            "welcome_bronze_v1"

    elif mode == "test_payment":
        data["testPurchaseContext"] = {}

    elif mode == "unknown_state":
        data["purchaseStateContext"][
            "purchaseState"
        ] = "UNKNOWN"

    elif mode == "missing_context":
        del data["purchaseStateContext"]

    elif mode == "multiple_products":
        data["productLineItem"].append({
            "productId": "welcome_gold_v1",
        })

    elif mode == "invalid_line_item":
        data["productLineItem"] = [None]

    monkeypatch.setattr(
        service, "fetch_from_google",
        lambda token: data,
    )

    with pytest.raises(HTTPException) as error:
        recover_call(db, uid=checkout_customer.id)

    assert error.value.status_code == 422
    assert not recovery_enabled

    assert_nonfinal_integrity(
        db, checkout_customer,
        committed_nonfinal_payment
    )


@pytest.mark.parametrize("state,expected", [
    ("PENDING", "google_pending"),
    ("CANCELLED", "google_cancelled"),
])
def test_nonfinal_http_security(
    db, monkeypatch, admin_client,
    checkout_customer,
    committed_nonfinal_payment,
    recovery_enabled, state, expected
):
    data = nonfinal_google_payload(
        checkout_customer, state
    )

    monkeypatch.setattr(
        service, "fetch_from_google",
        lambda token: data,
    )

    path = "/v1/welcome-packages/checkout-complete"

    payload = {
        "product_id": "welcome_gold_v1",
        "purchase_token": TOKEN,
    }

    assert admin_client.post(
        path, json=payload
    ).status_code == 401

    response = admin_client.post(
        path,
        json=payload,
        headers=auth_headers(db, checkout_customer),
    )

    assert response.status_code == 200
    assert "no-store" in response.headers["cache-control"]

    result = response.json()

    assert result["status"] == expected
    assert result["credited"] is False
    assert result["repurchase_blocked"] is True
    assert result["automatic_reissue"] is False

    assert TOKEN not in response.text
    assert _account_hash(checkout_customer.id) \
        not in response.text

    assert not recovery_enabled

    assert_nonfinal_integrity(
        db, checkout_customer,
        committed_nonfinal_payment
    )


@pytest.mark.parametrize("scenario", [
    "normal",
    "late_completion",
    "consumption_retry",
])
def test_pending_to_purchased_lifecycle(
    db, monkeypatch, checkout_customer,
    committed_nonfinal_payment,
    recovery_enabled, scenario
):
    from backend.app.system_data import LidyaLedger

    user = checkout_customer

    intent = db.scalars(
        select(WelcomePurchase).where(
            WelcomePurchase.user_id == user.id,
            WelcomePurchase.tier == "gold",
        )
    ).one()

    # Synchronize simulated payment timeline.
    # Production receipt checks remain unchanged.

    intent.created_at = NOW
    db.commit()

    data = nonfinal_google_payload(
        user, "PENDING"
    )

    monkeypatch.setattr(
        service,
        "fetch_from_google",
        lambda token: data,
    )

    for _ in range(3):

        pending = recover_call(
            db, uid=user.id
        )

        assert pending["status"] == "google_pending"
        assert pending["credited"] is False
        assert pending["repurchase_blocked"] is True

    assert_nonfinal_integrity(
        db, user,
        committed_nonfinal_payment
    )

    assert not recovery_enabled

    completed_at = NOW + (
        timedelta(days=8)
        if scenario == "late_completion"
        else timedelta(minutes=1)
    )

    data["purchaseStateContext"][
        "purchaseState"
    ] = "PURCHASED"

    data["purchaseCompletionTime"] = \
        completed_at.isoformat()

    data["orderId"] = "WELCOME-PENDING-ORDER-001"

    data["acknowledgementState"] = \
        "ACKNOWLEDGEMENT_STATE_PENDING"

    data["productLineItem"][0][
        "productOfferDetails"
    ] = {
        "purchaseOptionId": "standart",
        "quantity": 1,
        "refundableQuantity": 1,
        "consumptionState":
            "CONSUMPTION_STATE_YET_TO_BE_CONSUMED",
    }

    if scenario == "consumption_retry":

        def consume_failure(*args):
            raise RuntimeError(
                "Simulated Google consumption failure"
            )

        monkeypatch.setattr(
            recovery,
            "_consume_google",
            consume_failure,
        )

    result = recover_call(
        db, uid=user.id
    )

    if scenario == "late_completion":

        assert result["status"] == "review_required"
        assert result["credited"] is False
        assert user.lidya == 100
        assert user.lidya_gem == 50
        assert not leases(db)
        assert not recovery_enabled

        link = db.scalars(
            select(WelcomePlayReceipt)
        ).one()

        assert link.disposition == "review"

        return

    assert result["status"] == "delivered"
    assert result["credited"] is True
    assert user.lidya == 28100
    assert user.lidya_gem == 50
    assert len(leases(db)) == 5

    if scenario == "consumption_retry":

        assert result["consumption"] == "retry_required"

        monkeypatch.setattr(
            recovery,
            "_consume_google",
            lambda *args: recovery_enabled.append(args),
        )

    else:

        assert result["consumption"] == "completed"

        data["productLineItem"][0][
            "productOfferDetails"
        ]["consumptionState"] = \
            "CONSUMPTION_STATE_CONSUMED"

    repeated = recover_call(
        db, uid=user.id
    )

    assert repeated["status"] == "delivered"
    assert repeated["already_credited"] is True
    assert repeated["credited"] is False
    assert repeated["consumption"] == "completed"

    assert user.lidya == 28100
    assert user.lidya_gem == 50
    assert len(leases(db)) == 5

    assert len(db.scalars(
        select(PlayPurchaseRecord)
    ).all()) == 1

    assert len(db.scalars(
        select(WelcomePlayReceipt)
    ).all()) == 1

    credits = db.scalars(
        select(LidyaLedger).where(
            LidyaLedger.operation == "google_play_credit"
        )
    ).all()

    assert len(credits) == 1
    assert credits[0].delta == 28000

    assert len(recovery_enabled) == 1

    attempt = db.get(
        WelcomeLaunchAttempt,
        committed_nonfinal_payment["permit_id"],
    )

    assert attempt.state == "committed"


from backend.app.welcome_payment_accounts import (
    bind_account,
    resolve_account,
)


def test_payment_account_binding(
    db, checkout_customer
):
    user = checkout_customer

    binding = bind_account(db, user.id)

    assert binding.account_hash == _account_hash(user.id)
    assert binding.user_id == user.id

    db.commit()

    assert resolve_account(
        db, binding.account_hash
    ) == user.id

    assert user.lidya == 100
    assert user.lidya_gem == 50


def test_payment_account_idempotency(
    db, checkout_customer
):
    user = checkout_customer

    for _ in range(5):
        bind_account(db, user.id)
        db.commit()

    rows = db.scalars(
        select(WelcomePaymentAccount)
    ).all()

    assert len(rows) == 1
    assert rows[0].user_id == user.id


@pytest.mark.parametrize("invalid", [
    None,
    "",
    "a" * 63,
    "a" * 65,
    "G" * 64,
    "A" * 64,
    12345,
])
def test_payment_account_invalid_hash(
    db, invalid
):
    with pytest.raises(HTTPException) as error:
        resolve_account(db, invalid)

    assert error.value.status_code == 422


def test_payment_account_unknown_hash(db):
    with pytest.raises(HTTPException) as error:
        resolve_account(db, "f" * 64)

    assert error.value.status_code == 404


def test_payment_account_inactive_binding(
    db, checkout_customer
):
    user = checkout_customer

    user.is_active = False
    db.commit()

    with pytest.raises(HTTPException) as error:
        bind_account(db, user.id)

    assert error.value.status_code == 403

    assert not db.scalars(
        select(WelcomePaymentAccount)
    ).all()


def test_payment_account_inactive_resolution(
    db, checkout_customer
):
    user = checkout_customer

    binding = bind_account(db, user.id)
    fingerprint = binding.account_hash

    db.commit()

    user.is_active = False
    db.commit()

    with pytest.raises(HTTPException) as error:
        resolve_account(db, fingerprint)

    assert error.value.status_code == 403


def test_payment_account_corrupted_binding(
    db, checkout_customer
):
    user = checkout_customer

    db.add(WelcomePaymentAccount(
        account_hash="f" * 64,
        user_id=user.id,
    ))

    db.commit()

    with pytest.raises(HTTPException) as error:
        bind_account(db, user.id)

    assert error.value.status_code == 409

    with pytest.raises(HTTPException) as error:
        resolve_account(db, "f" * 64)

    assert error.value.status_code == 409

    assert user.lidya == 100
    assert user.lidya_gem == 50


def test_payment_account_atomic_reservation(
    db, checkout_customer, launch_ready
):
    user = checkout_customer

    result = checkout.reserve_launch(
        db, user.id,
        "gold", REQUEST_ID, NOW
    )

    binding = db.get(
        WelcomePaymentAccount,
        result["account_hash"],
    )

    assert binding is not None
    assert binding.user_id == user.id

    assert result["account_hash"] == \
        _account_hash(user.id)

    assert resolve_account(
        db, result["account_hash"]
    ) == user.id

    assert result["credited"] is False
    assert result["launch_allowed"] is False

    assert user.lidya == 100
    assert user.lidya_gem == 50

    assert not leases(db)


def test_payment_account_atomic_rollback(
    db, monkeypatch,
    checkout_customer, launch_ready
):
    user_id = checkout_customer.id

    original = checkout.bind_account

    def fail_after_binding(session, uid):

        original(session, uid)

        raise RuntimeError(
            "Simulated transaction interruption"
        )

    monkeypatch.setattr(
        checkout,
        "bind_account",
        fail_after_binding,
    )

    with pytest.raises(RuntimeError):
        checkout.reserve_launch(
            db, user_id,
            "gold", REQUEST_ID, NOW
        )

    for model in (
        WelcomePaymentAccount,
        WelcomePurchase,
        WelcomeLaunchPermit,
        WelcomeLaunchAttempt,
        WelcomePlayReceipt,
        PlayPurchaseRecord,
        CosmeticLease,
    ):
        assert not db.scalars(
            select(model)
        ).all()

    user = db.get(User, user_id)

    assert user.lidya == 100
    assert user.lidya_gem == 50


import base64
import json

from backend.app.welcome_rtdn import parse_rtdn

RTDN_PACKAGE = "com.erischat.app"
RTDN_SUBSCRIPTION = (
    "projects/test-project/subscriptions/welcome-test"
)
RTDN_TOKEN = "welcome-rtdn-test-token-001"


def rtdn_payload(product="welcome_gold_v1", kind=1):
    return {
        "version": "1.0",
        "packageName": RTDN_PACKAGE,
        "eventTimeMillis": "1795824000000",
        "oneTimeProductNotification": {
            "version": "1.0",
            "notificationType": kind,
            "purchaseToken": RTDN_TOKEN,
            "sku": product,
        },
    }


def rtdn_envelope(data):
    return {
        "subscription": RTDN_SUBSCRIPTION,
        "message": {
            "messageId": "test-message-001",
            "data": base64.b64encode(
                json.dumps(data).encode()
            ).decode(),
        },
    }


def parse_test_rtdn(envelope):
    return parse_rtdn(
        envelope,
        RTDN_PACKAGE,
        RTDN_SUBSCRIPTION,
    )


@pytest.mark.parametrize("tier", [
    "bronze", "silver", "gold",
])
@pytest.mark.parametrize("kind,expected", [
    (1, "purchase"),
    (2, "cancel"),
])
def test_rtdn_valid_payment(tier, kind, expected):

    product = f"welcome_{tier}_v1"

    event = parse_test_rtdn(
        rtdn_envelope(rtdn_payload(product, kind))
    )

    assert event.kind == expected
    assert event.product_id == product
    assert event.purchase_token == RTDN_TOKEN
    assert event.message_id == "test-message-001"
    assert event.event_time_ms == 1795824000000

    assert RTDN_TOKEN not in repr(event)


def test_rtdn_test_notification():

    data = rtdn_payload()

    del data["oneTimeProductNotification"]

    data["testNotification"] = {
        "version": "1.0",
    }

    event = parse_test_rtdn(
        rtdn_envelope(data)
    )

    assert event.kind == "test"
    assert event.purchase_token == ""
    assert event.product_id == ""


@pytest.mark.parametrize("kind", [
    "standard_product",
    "subscription",
    "voided_purchase",
])
def test_rtdn_unhandled_notification(kind):

    data = rtdn_payload()

    if kind == "standard_product":

        data["oneTimeProductNotification"][
            "sku"
        ] = "lidya_001"

    else:

        del data["oneTimeProductNotification"]

        key = (
            "subscriptionNotification"
            if kind == "subscription"
            else "voidedPurchaseNotification"
        )

        data[key] = {
            "purchaseToken": RTDN_TOKEN,
        }

    event = parse_test_rtdn(
        rtdn_envelope(data)
    )

    assert event.kind == "unhandled"
    assert event.purchase_token == ""


@pytest.mark.parametrize("mode", [
    "invalid_envelope",
    "wrong_subscription",
    "invalid_message",
    "missing_message_id",
    "invalid_message_id",
    "invalid_base64",
    "oversized_data",
    "wrong_package",
    "wrong_version",
    "integer_time",
    "zero_time",
    "negative_time",
    "multiple_notifications",
    "missing_notification",
    "wrong_inner_version",
    "boolean_type",
    "unknown_type",
    "short_token",
    "unsafe_token",
    "missing_product",
])
def test_rtdn_invalid_notification(mode):

    data = rtdn_payload()

    item = data["oneTimeProductNotification"]

    if mode == "wrong_package":
        data["packageName"] = "foreign.application"

    elif mode == "wrong_version":
        data["version"] = "2.0"

    elif mode == "integer_time":
        data["eventTimeMillis"] = 1795824000000

    elif mode == "zero_time":
        data["eventTimeMillis"] = "0"

    elif mode == "negative_time":
        data["eventTimeMillis"] = "-1"

    elif mode == "multiple_notifications":
        data["testNotification"] = {
            "version": "1.0",
        }

    elif mode == "missing_notification":
        del data["oneTimeProductNotification"]

    elif mode == "wrong_inner_version":
        item["version"] = "2.0"

    elif mode == "boolean_type":
        item["notificationType"] = True

    elif mode == "unknown_type":
        item["notificationType"] = 999

    elif mode == "short_token":
        item["purchaseToken"] = "short"

    elif mode == "unsafe_token":
        item["purchaseToken"] = RTDN_TOKEN + "\n"

    elif mode == "missing_product":
        del item["sku"]

    envelope = rtdn_envelope(data)

    if mode == "invalid_envelope":
        envelope = []

    elif mode == "wrong_subscription":
        envelope["subscription"] = "foreign"

    elif mode == "invalid_message":
        envelope["message"] = None

    elif mode == "missing_message_id":
        del envelope["message"]["messageId"]

    elif mode == "invalid_message_id":
        envelope["message"]["messageId"] = "\n"

    elif mode == "invalid_base64":
        envelope["message"]["data"] = "@@@"

    elif mode == "oversized_data":
        envelope["message"]["data"] = "A" * 16385

    with pytest.raises(ValueError) as error:
        parse_test_rtdn(envelope)

    assert str(error.value) == \
        "Invalid RTDN notification"

    assert RTDN_TOKEN not in str(error.value)


@pytest.mark.parametrize("raw", [
    b'{"version":"1.0","version":"2.0"}',
    b'{"version":NaN}',
    b'\xff\xfe\xff',
])
def test_rtdn_malformed_raw_data(raw):

    envelope = rtdn_envelope(rtdn_payload())

    envelope["message"]["data"] = \
        base64.b64encode(raw).decode()

    with pytest.raises(ValueError) as error:
        parse_test_rtdn(envelope)

    assert str(error.value) == \
        "Invalid RTDN notification"


from backend.app import welcome_rtdn_auth as rtdn_auth

RTDN_AUTH_AUDIENCE = "https://example.invalid/rtdn"
RTDN_AUTH_EMAIL = "rtdn@test.iam.gserviceaccount.com"
RTDN_AUTH_SUBJECT = "123456789012345678901"
RTDN_AUTH_HEADER = "Bearer fake.token.signature"


@pytest.fixture
def rtdn_auth_config(monkeypatch):

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_RTDN_ENABLED", "true"
    )

    monkeypatch.setenv(
        "LIDYACHAT_RTDN_AUDIENCE", RTDN_AUTH_AUDIENCE
    )

    monkeypatch.setenv(
        "LIDYACHAT_RTDN_SERVICE_EMAIL", RTDN_AUTH_EMAIL
    )

    monkeypatch.setenv(
        "LIDYACHAT_RTDN_SERVICE_SUBJECT", RTDN_AUTH_SUBJECT
    )


def rtdn_auth_claims():

    return {
        "iss": "https://accounts.google.com",
        "aud": RTDN_AUTH_AUDIENCE,
        "email": RTDN_AUTH_EMAIL,
        "email_verified": True,
        "sub": RTDN_AUTH_SUBJECT,
    }


def test_rtdn_auth_valid_sender(
    monkeypatch, rtdn_auth_config
):

    calls = []

    def verify(token, request, **kwargs):

        calls.append(token)

        assert kwargs["audience"] == RTDN_AUTH_AUDIENCE
        assert kwargs["clock_skew_in_seconds"] == 0

        return rtdn_auth_claims()

    monkeypatch.setattr(
        rtdn_auth.id_token,
        "verify_oauth2_token",
        verify,
    )

    assert rtdn_auth.authenticate_push(
        RTDN_AUTH_HEADER
    ) is True

    assert calls == ["fake.token.signature"]


def test_rtdn_auth_disabled(
    monkeypatch, rtdn_auth_config
):

    monkeypatch.delenv(
        "LIDYACHAT_WELCOME_RTDN_ENABLED",
        raising=False,
    )

    with pytest.raises(HTTPException) as error:

        rtdn_auth.authenticate_push(
            RTDN_AUTH_HEADER
        )

    assert error.value.status_code == 503


@pytest.mark.parametrize("variable", [
    "LIDYACHAT_RTDN_AUDIENCE",
    "LIDYACHAT_RTDN_SERVICE_EMAIL",
    "LIDYACHAT_RTDN_SERVICE_SUBJECT",
])
def test_rtdn_auth_missing_configuration(
    monkeypatch, rtdn_auth_config, variable
):

    monkeypatch.delenv(variable, raising=False)

    with pytest.raises(HTTPException) as error:

        rtdn_auth.authenticate_push(
            RTDN_AUTH_HEADER
        )

    assert error.value.status_code == 503


@pytest.mark.parametrize("header", [
    None,
    "",
    "Basic fake.token.signature",
    "Bearer invalid",
    "Bearer fake.token.signature\n",
    "Bearer " + "a" * 8192,
])
def test_rtdn_auth_invalid_header(
    rtdn_auth_config, header
):

    with pytest.raises(HTTPException) as error:

        rtdn_auth.authenticate_push(header)

    assert error.value.status_code == 401


@pytest.mark.parametrize("field,value", [
    ("iss", "https://foreign.invalid"),
    ("aud", "foreign-audience"),
    ("email", "foreign@other.iam.gserviceaccount.com"),
    ("email_verified", False),
    ("email_verified", "true"),
    ("sub", "999999999999999999999"),
    ("sub", None),
    ("email", None),
])
def test_rtdn_auth_invalid_claims(
    monkeypatch, rtdn_auth_config, field, value
):

    claims = rtdn_auth_claims()

    claims[field] = value

    monkeypatch.setattr(
        rtdn_auth.id_token,
        "verify_oauth2_token",
        lambda *args, **kwargs: claims,
    )

    with pytest.raises(HTTPException) as error:

        rtdn_auth.authenticate_push(
            RTDN_AUTH_HEADER
        )

    assert error.value.status_code == 403


def test_rtdn_auth_verification_failure(
    monkeypatch, rtdn_auth_config
):

    def reject(*args, **kwargs):

        raise ValueError(
            "Sensitive JWT verification diagnostic"
        )

    monkeypatch.setattr(
        rtdn_auth.id_token,
        "verify_oauth2_token",
        reject,
    )

    with pytest.raises(HTTPException) as error:

        rtdn_auth.authenticate_push(
            RTDN_AUTH_HEADER
        )

    assert error.value.status_code == 401

    assert error.value.detail == \
        "RTDN authentication failed"

    assert "fake.token.signature" not in str(
        error.value
    )

    assert "Sensitive" not in str(error.value)


@pytest.mark.parametrize("scenario", [
    "valid",
    "wrong_key",
    "expired",
    "future_token",
    "wrong_audience",
])
def test_rtdn_auth_real_rsa_verification(
    monkeypatch, rtdn_auth_config, scenario
):

    import time

    from types import SimpleNamespace

    from google.auth import crypt, jwt

    from cryptography.hazmat.primitives import serialization

    from cryptography.hazmat.primitives.asymmetric import rsa

    trusted_key = rsa.generate_private_key(
        public_exponent=65537,
        key_size=2048,
    )

    signing_key = trusted_key

    if scenario == "wrong_key":

        signing_key = rsa.generate_private_key(
            public_exponent=65537,
            key_size=2048,
        )

    private_pem = signing_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )

    public_pem = trusted_key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    )

    signer = crypt.RSASigner.from_string(
        private_pem,
        key_id="rtdn-test-key",
    )

    current = int(time.time())

    claims = rtdn_auth_claims()

    claims.update(
        iat=current - 10,
        exp=current + 300,
    )

    if scenario == "expired":

        claims["iat"] = current - 600
        claims["exp"] = current - 60

    elif scenario == "future_token":

        claims["iat"] = current + 300
        claims["exp"] = current + 600

    elif scenario == "wrong_audience":

        claims["aud"] = "foreign-audience"

    token = jwt.encode(
        signer, claims
    ).decode("ascii")

    calls = []

    def fake_certificate_response(
        self, url, *args, **kwargs
    ):

        calls.append(url)

        return SimpleNamespace(
            status=200,
            data=json.dumps({
                "rtdn-test-key":
                    public_pem.decode("ascii")
            }).encode("utf-8"),
        )

    monkeypatch.setattr(
        rtdn_auth.BoundedGoogleRequest,
        "__call__",
        fake_certificate_response,
    )

    if scenario == "valid":

        assert rtdn_auth.authenticate_push(
            "Bearer " + token
        ) is True

    else:

        with pytest.raises(HTTPException) as error:

            rtdn_auth.authenticate_push(
                "Bearer " + token
            )

        assert error.value.status_code == 401

        assert token not in str(error.value)

    assert len(calls) == 1


# V10.41.8/9: RTDN orchestration and HTTP boundary regression tests.
from dataclasses import replace as rtdn_replace
from backend.app import welcome_rtdn_service as rtdn_service
from backend.app import welcome_rtdn_routes as rtdn_routes
from backend.app.welcome_rtdn import RTDNEvent
from backend.app.welcome_purchase_models import WelcomeRTDNEvent
from backend.app.welcome_rtdn_events import RTDNEventConflict
from backend.app.welcome_payment_accounts import bind_account


@pytest.fixture
def rtdn_event_db():
    # Separate SQLite engines simulate distinct transactions; the actual
    # production row-lock behavior is tested on PostgreSQL separately.
    engine = create_engine("sqlite://")
    WelcomeRTDNEvent.__table__.create(engine)
    with Session(engine) as session:
        yield session
    engine.dispose()


@pytest.fixture
def rtdn_purchase_setup(db, monkeypatch, recovery_enabled):
    intent, link = seed(db, monkeypatch)
    bind_account(db, "owner")
    db.commit()
    monkeypatch.setenv("LIDYACHAT_WELCOME_RTDN_ENABLED", "true")
    original = recovery.recover
    monkeypatch.setattr(recovery, "recover", lambda db, uid, product, token:
                        original(db, uid, product, token, DELIVERED))
    return RTDNEvent("purchase-001", 1795824000000, "purchase", intent.product_id, TOKEN)


def test_rtdn_real_delivery_and_replay(db, rtdn_event_db, rtdn_purchase_setup, recovery_enabled):
    e = rtdn_purchase_setup
    assert rtdn_service.process_event(rtdn_event_db, db, e) == "delivered"
    assert rtdn_service.process_event(rtdn_event_db, db, e) == "duplicate"
    assert rtdn_service.process_event(rtdn_event_db, db, rtdn_replace(e, message_id="purchase-002")) == "delivered"
    assert db.get(User, "owner").lidya == 28100
    assert db.get(User, "owner").lidya_gem == 50
    assert len(leases(db)) == 5
    assert len(db.scalars(select(PlayPurchaseRecord)).all()) == 1


def test_rtdn_real_missing_receipt(db, rtdn_event_db, rtdn_purchase_setup):
    record = db.scalars(select(PlayPurchaseRecord)).one()
    link = db.get(WelcomePlayReceipt, record.id)
    intent = db.get(WelcomePurchase, link.intent_id)
    db.delete(link)
    db.flush()
    db.delete(record)
    intent.status = "prepared"
    db.commit()
    assert rtdn_service.process_event(rtdn_event_db, db, rtdn_purchase_setup) == "delivered"
    assert db.get(User, "owner").lidya == 28100
    assert len(leases(db)) == 5


def test_rtdn_real_consume_retry(db, rtdn_event_db, rtdn_purchase_setup, monkeypatch):
    e = rtdn_purchase_setup
    def fail(*args):
        raise RuntimeError("Simulated failure")
    monkeypatch.setattr(recovery, "_consume_google", fail)
    with pytest.raises(rtdn_service.RTDNRetry):
        rtdn_service.process_event(rtdn_event_db, db, e)
    assert db.get(User, "owner").lidya == 28100
    assert rtdn_event_db.get(WelcomeRTDNEvent, e.message_id).state == "pending"
    rtdn_event_db.rollback()
    monkeypatch.setattr(recovery, "_consume_google", lambda *args: None)
    assert rtdn_service.process_event(rtdn_event_db, db, e) == "delivered"
    assert db.get(User, "owner").lidya == 28100
    assert len(leases(db)) == 5


def test_rtdn_real_event_commit_failure(db, rtdn_event_db, rtdn_purchase_setup, monkeypatch):
    e = rtdn_purchase_setup
    original = rtdn_service.complete_event
    def fail(*args):
        raise RuntimeError("Interrupted after credit")
    monkeypatch.setattr(rtdn_service, "complete_event", fail)
    with pytest.raises(RuntimeError):
        rtdn_service.process_event(rtdn_event_db, db, e)
    assert db.get(User, "owner").lidya == 28100
    assert rtdn_event_db.get(WelcomeRTDNEvent, e.message_id).state == "pending"
    rtdn_event_db.rollback()
    monkeypatch.setattr(rtdn_service, "complete_event", original)
    assert rtdn_service.process_event(rtdn_event_db, db, e) == "delivered"
    assert db.get(User, "owner").lidya == 28100
    assert len(leases(db)) == 5


@pytest.mark.parametrize("mode", ["account", "product", "test", "pending", "disabled", "cancel_purchased"])
def test_rtdn_real_rejected_payment(db, rtdn_event_db, rtdn_purchase_setup, monkeypatch, mode):
    e = rtdn_purchase_setup
    data = deepcopy(service.fetch_from_google(TOKEN))
    if mode == "account":
        data["obfuscatedExternalAccountId"] = "0" * 64
    elif mode == "product":
        data["productLineItem"][0]["productId"] = "welcome_silver_v1"
    elif mode == "test":
        data["testPurchaseContext"] = {}
    elif mode == "pending":
        data["purchaseStateContext"]["purchaseState"] = "PENDING"
    elif mode == "disabled":
        monkeypatch.setenv("LIDYACHAT_WELCOME_DELIVERY_ENABLED", "false")
    elif mode == "cancel_purchased":
        e = rtdn_replace(e, kind="cancel")
    monkeypatch.setattr(service, "fetch_from_google", lambda token: data)
    with pytest.raises((rtdn_service.RTDNRetry, HTTPException)):
        rtdn_service.process_event(rtdn_event_db, db, e)
    unchanged(db)
    assert not leases(db)
    assert rtdn_event_db.get(WelcomeRTDNEvent, e.message_id).state == "pending"
    rtdn_event_db.rollback()
    with pytest.raises(RTDNEventConflict):
        rtdn_service.process_event(rtdn_event_db, db, rtdn_replace(e, event_time_ms=e.event_time_ms+1))


@pytest.mark.parametrize("credited", [False, True])
def test_rtdn_real_cancel(db, rtdn_event_db, rtdn_purchase_setup, monkeypatch, credited):
    e = rtdn_purchase_setup
    if credited:
        assert rtdn_service.process_event(rtdn_event_db, db, e) == "delivered"
    data = nonfinal_google_payload(db.get(User, "owner"), "CANCELLED")
    monkeypatch.setattr(service, "fetch_from_google", lambda token: data)
    cancelled = rtdn_replace(e, message_id="cancel-001", kind="cancel")
    if credited:
        with pytest.raises(rtdn_service.RTDNRetry):
            rtdn_service.process_event(rtdn_event_db, db, cancelled)
        assert db.get(User, "owner").lidya == 28100
        assert len(leases(db)) == 5
    else:
        assert rtdn_service.process_event(rtdn_event_db, db, cancelled) == "cancelled"
        unchanged(db)
        assert not leases(db)


@pytest.fixture
def rtdn_http(monkeypatch):
    monkeypatch.setenv("LIDYACHAT_RTDN_PACKAGE_NAME", RTDN_PACKAGE)
    monkeypatch.setenv("LIDYACHAT_RTDN_SUBSCRIPTION", RTDN_SUBSCRIPTION)
    calls = []
    def process(event):
        calls.append(event)
        return "ignored"
    monkeypatch.setattr(rtdn_routes, "_process", process)
    app = FastAPI()
    app.include_router(rtdn_routes.router)
    with TestClient(app) as client:
        yield client, calls


@pytest.mark.parametrize("mode,expected", [("disabled",503),("unauthorized",401),("bad_json",400),
    ("wrong_subscription",400),("large",413),("valid",204),("processing_error",503),
    ("duplicate_keys",400),("conflict",409)])
def test_rtdn_http_boundary(rtdn_http, monkeypatch, mode, expected):
    client, calls = rtdn_http
    monkeypatch.setenv("LIDYACHAT_WELCOME_RTDN_ENABLED", "false")
    if mode != "disabled":
        def auth(value):
            if mode == "unauthorized":
                raise HTTPException(401, "RTDN authentication failed")
            return True
        monkeypatch.setattr(rtdn_routes, "authenticate_push", auth)
    env = rtdn_envelope(rtdn_payload())
    body = json.dumps(env)
    if mode == "wrong_subscription":
        env["subscription"] = "wrong"
        body = json.dumps(env)
    elif mode == "bad_json":
        body = "{"
    elif mode == "duplicate_keys":
        body = '{"message":{},"message":{}}'
    elif mode == "large":
        body = "x" * 32769
    elif mode in ("processing_error", "conflict"):
        def fail(event):
            if mode == "conflict":
                raise RTDNEventConflict("secret")
            raise RuntimeError(RTDN_TOKEN)
        monkeypatch.setattr(rtdn_routes, "_process", fail)
    response = client.post("/v1/welcome-packages/rtdn", content=body,
                           headers={"Authorization":"Bearer fake.token.sig"})
    assert response.status_code == expected
    assert RTDN_TOKEN not in response.text
    assert len(calls) == (1 if mode == "valid" else 0)
    if expected == 204:
        assert response.content == b""


def test_rtdn_http_real_delivery(db, rtdn_purchase_setup, monkeypatch):
    e = rtdn_purchase_setup
    event_engine = create_engine("sqlite://", poolclass=StaticPool,
                                 connect_args={"check_same_thread": False})
    WelcomeRTDNEvent.__table__.create(event_engine)
    payment_engine = db.get_bind()
    db.rollback()
    monkeypatch.setenv("LIDYACHAT_RTDN_PACKAGE_NAME", RTDN_PACKAGE)
    monkeypatch.setenv("LIDYACHAT_RTDN_SUBSCRIPTION", RTDN_SUBSCRIPTION)
    monkeypatch.setattr(rtdn_routes, "authenticate_push", lambda auth: True)
    def process(event):
        with Session(event_engine) as events, Session(payment_engine) as payments:
            return rtdn_service.process_event(events, payments, event)
    monkeypatch.setattr(rtdn_routes, "_process", process)
    app = FastAPI()
    app.include_router(rtdn_routes.router)
    payload = rtdn_payload()
    payload["oneTimeProductNotification"]["purchaseToken"] = e.purchase_token
    envelope = rtdn_envelope(payload)
    try:
        with TestClient(app) as client:
            for _ in range(2):
                response = client.post("/v1/welcome-packages/rtdn", json=envelope,
                                       headers={"Authorization": "Bearer fake.token.sig"})
                assert response.status_code == 204
        assert db.get(User, "owner").lidya == 28100
        assert len(leases(db)) == 5
    finally:
        event_engine.dispose()


def test_rtdn_real_review(db, rtdn_event_db, rtdn_purchase_setup, monkeypatch):
    e = rtdn_purchase_setup
    assert rtdn_service.process_event(rtdn_event_db, db, e) == "delivered"
    data = deepcopy(service.fetch_from_google(TOKEN))
    data["orderId"] = "RTDN-SECOND-ORDER"
    monkeypatch.setattr(service, "fetch_from_google", lambda token: data)
    other = rtdn_replace(e, message_id="second-order", purchase_token="rtdn-second-token")
    assert rtdn_service.process_event(rtdn_event_db, db, other) == "review_required"
    assert db.get(User, "owner").lidya == 28100
    assert len(leases(db)) == 5
    assert len(db.scalars(select(WelcomePlayReceipt)).all()) == 2


@pytest.mark.parametrize("kind", ["test", "unhandled"])
def test_rtdn_ignored_no_payment(db, rtdn_event_db, monkeypatch, kind):
    def fail(*args):
        pytest.fail("Ignored notification entered payment service")
    monkeypatch.setattr(rtdn_service, "handle_payment", fail)
    e = RTDNEvent("ignored-001", 1795824000000, kind)
    assert rtdn_service.process_event(rtdn_event_db, db, e) == "ignored"
    assert rtdn_service.process_event(rtdn_event_db, db, e) == "duplicate"


# V13 pilot selection regressions. Real payment verification is not changed.
@pytest.mark.parametrize("gender", ["male", "female"])
@pytest.mark.parametrize("tier", ["bronze", "silver", "gold"])
def test_v13_selection_all_rewards(db, monkeypatch, appearance_enabled, gender, tier):
    _, link = seed(db, monkeypatch, tier, gender)
    call(db, link)
    user = db.get(User, "owner")
    items = inventory(db, user, DELIVERED)
    assert len(items) == len(rewards_for(gender, tier))
    balance = user.lidya
    for item in items:
        kind, key = item["type"], item["asset_key"]
        assert item["activation_enabled"] and not item["locked"]
        assert appearance.set_preference(db, user.id, kind, key, True, DELIVERED)["equipped"]
        assert next(i for i in inventory(db, user, DELIVERED) if i["asset_key"] == key)["equipped"]
        assert not appearance.set_preference(db, user.id, kind, key, False, DELIVERED)["equipped"]
        assert not appearance.set_preference(db, user.id, kind, key, False, DELIVERED)["equipped"]
    assert user.lidya == balance


def test_v13_pilot_revocation(db, monkeypatch, appearance_enabled):
    _, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)
    monkeypatch.delenv("LIDYACHAT_WELCOME_APPEARANCE_PILOT_USER_IDS", raising=False)
    user = db.get(User, "owner")
    assert len(appearance.clear_invalid(db, user.id, DELIVERED)) == 5
    assert all(i["locked"] and not i["activation_enabled"] for i in inventory(db, user, DELIVERED))
    with pytest.raises(HTTPException) as exc:
        appearance.set_preference(db, user.id, "frame", "welcome_male_gold_frame_v1", True, DELIVERED)
    assert exc.value.status_code == 403


def test_v13_remove_does_not_clear_replacement(db, monkeypatch, appearance_enabled):
    _, link = seed(db, monkeypatch)
    call(db, link)
    user = db.get(User, "owner")
    user.bubble_asset = "shop-expansion/bubble-male-01.svg"
    db.flush()
    assert not appearance.set_preference(db, user.id, "bubble", "welcome_male_gold_bubble_v1", False, DELIVERED)["equipped"]
    assert user.bubble_asset == "shop-expansion/bubble-male-01.svg"


def test_v13_preference_http_auth_and_gate(db, monkeypatch, admin_client, appearance_enabled):
    _, link = seed(db, monkeypatch)
    call(db, link)
    path = "/v1/welcome-packages/appearance/preference"
    payload = {"cosmetic_type": "frame", "asset_key": "welcome_male_gold_frame_v1", "enabled": True}
    assert admin_client.post(path, json=payload).status_code == 401
    headers = auth_headers(db, db.get(User, "owner"))
    monkeypatch.delenv("LIDYACHAT_WELCOME_APPEARANCE_PILOT_USER_IDS", raising=False)
    assert admin_client.post(path, json=payload, headers=headers).status_code == 403
    monkeypatch.setenv("LIDYACHAT_WELCOME_APPEARANCE_ENABLED", "false")
    assert admin_client.post(path, json=payload, headers=headers).status_code == 503
    assert admin_client.post(path, json={**payload, "enabled": "true"}, headers=headers).status_code == 422
    assert admin_client.post(path, json={**payload, "user_id": "other"}, headers=headers).status_code == 422


@pytest.mark.parametrize("kind", ["frame", "bubble", "profile", "entrance", "title"])
def test_v132_public_selection_expiry(db, monkeypatch, appearance_enabled, kind):
    _, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)
    user = db.get(User, "owner")
    key = appearance.selected_key(db, user, kind)
    assert appearance.public_key(db, user, kind, DELIVERED) == key
    assert appearance.public_value(db, user.id, kind, key, DELIVERED) == key
    from datetime import timedelta
    assert appearance.public_key(db, user, kind, DELIVERED + timedelta(days=31)) is None
    assert appearance.selected_key(db, user, kind) == key
    monkeypatch.setenv("LIDYACHAT_WELCOME_APPEARANCE_ENABLED", "false")
    assert appearance.public_key(db, user, kind, DELIVERED) is None
    assert appearance.public_value(db, user.id, kind, key, DELIVERED) is None


def test_v132_public_selection_refund(db, monkeypatch, appearance_enabled):
    intent, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)
    db.add(PlayRefundCase(receipt_id=link.receipt_id, user_id="owner", product_id=intent.product_id))
    db.commit()
    user = db.get(User, "owner")
    for kind in ("frame", "bubble", "profile", "entrance", "title"):
        assert appearance.public_key(db, user, kind, DELIVERED) is None


def test_v132_public_nonwelcome_preserved(db, monkeypatch):
    seed(db, monkeypatch)
    user = db.get(User, "owner")
    user.bubble_asset = "shop-expansion/bubble-male-01.svg"
    assert appearance.public_key(db, user, "bubble") == user.bubble_asset
    assert appearance.public_value(db, user.id, "bubble", user.bubble_asset) == user.bubble_asset


@pytest.fixture
def license_pilot(db, monkeypatch, launch_ready, checkout_customer, recovery_enabled):
    from backend.app import welcome_pilot_test as pilot
    u = checkout_customer
    monkeypatch.setenv("LIDYACHAT_WELCOME_LICENSE_TEST_ENABLED", "true")
    monkeypatch.setenv("LIDYACHAT_WELCOME_LICENSE_TEST_USER_ID", u.id)
    monkeypatch.setenv("LIDYACHAT_WELCOME_LICENSE_TEST_PUBLIC_ID", str(u.public_id))
    monkeypatch.setenv("LIDYACHAT_WELCOME_APPEARANCE_ENABLED", "true")
    monkeypatch.setenv("LIDYACHAT_WELCOME_APPEARANCE_PILOT_USER_IDS", u.id)
    assert pilot.allowed(u)
    return u


def pilot_payload(db, monkeypatch, user, tier):
    permit = checkout.reserve_launch(db, user.id, tier, REQUEST_ID, NOW)
    checkout.transition_launch(db, user.id, tier, permit["permit_id"], REQUEST_ID, "commit", NOW)
    intent = db.get(WelcomePurchase, permit["intent_id"])
    intent.created_at = NOW
    db.commit()
    data = {
        "purchaseStateContext": {"purchaseState": "PURCHASED"},
        "purchaseCompletionTime": (NOW + timedelta(minutes=1)).isoformat(),
        "orderId": "LICENSE-" + tier,
        "obfuscatedExternalAccountId": _account_hash(user.id),
        "acknowledgementState": "ACKNOWLEDGEMENT_STATE_PENDING",
        "testPurchaseContext": {},
        "productLineItem": [{"productId": intent.product_id,
            "productOfferDetails": {"purchaseOptionId": tier + "-buy-v1", "quantity": 1,
                "refundableQuantity": 1, "consumptionState": "CONSUMPTION_STATE_YET_TO_BE_CONSUMED"}}],
    }
    monkeypatch.setattr(service, "fetch_from_google", lambda token: data)
    return intent, data


@pytest.mark.parametrize("tier,amount,count", [("bronze",6000,2),("silver",14000,4),("gold",28000,5)])
def test_v145_license_preview_no_real_balance(db, monkeypatch, license_pilot, recovery_enabled, tier, amount, count):
    from backend.app.welcome_inventory import inventory
    from backend.app.welcome_appearance import set_preference
    from backend.app.system_data import LidyaLedger
    from backend.app.welcome_payment_status import payment_status
    user = license_pilot
    intent, data = pilot_payload(db, monkeypatch, user, tier)
    result = recovery.recover(db, user.id, intent.product_id, TOKEN, DELIVERED)
    assert result["status"] == "pilot_test_verified"
    assert result["test_lidya"] == amount and result["test_cosmetics"] == count
    assert not result["credited"] and not result["wallet_changed"]
    assert result["consumption"] == "completed"
    assert len(recovery_enabled) == 1
    record = db.get(PlayPurchaseRecord, result["receipt_id"])
    assert record.test_purchase and record.purchase_status == "pilot_test_verified"
    assert db.get(User, user.id).lidya == 100 and db.get(User, user.id).lidya_gem == 50
    assert not leases(db)
    assert not db.scalars(select(LidyaLedger).where(LidyaLedger.operation == "google_play_credit")).all()
    t = datetime.now(timezone.utc)
    previews = inventory(db, user, t)
    assert len(previews) == count
    assert all(x["activation_enabled"] and "(Test)" in x["name"] for x in previews)
    for x in previews:
        assert set_preference(db, user.id, x["type"], x["asset_key"], True, t)["equipped"]
    db.commit()
    assert next(x for x in payment_status(db, user)["items"] if x["tier"] == tier)["status"] == "pilot_test_verified"
    data["productLineItem"][0]["productOfferDetails"]["consumptionState"] = "CONSUMPTION_STATE_CONSUMED"
    again = recovery.recover(db, user.id, intent.product_id, TOKEN, DELIVERED)
    assert again["status"] == result["status"] and len(recovery_enabled) == 1
    assert inventory(db, user, t + timedelta(hours=25)) == []
    monkeypatch.setenv("LIDYACHAT_WELCOME_LICENSE_TEST_ENABLED", "false")
    assert inventory(db, user, t) == []
    with pytest.raises(HTTPException):
        recovery.recover(db, user.id, intent.product_id, TOKEN, DELIVERED)
    assert db.get(User, user.id).lidya == 100


@pytest.mark.parametrize("scenario", ["real", "wrong_account", "wrong_product", "refunded", "wrong_option"])
def test_v145_bad_pilot_receipt(db, monkeypatch, license_pilot, recovery_enabled, scenario):
    user = license_pilot
    intent, data = pilot_payload(db, monkeypatch, user, "gold")
    offer = data["productLineItem"][0]["productOfferDetails"]
    if scenario == "real": del data["testPurchaseContext"]
    elif scenario == "wrong_account": data["obfuscatedExternalAccountId"] = "x"*64
    elif scenario == "wrong_product": data["productLineItem"][0]["productId"] = "welcome_silver_v1"
    elif scenario == "refunded": offer["refundableQuantity"] = 0
    elif scenario == "wrong_option": offer["purchaseOptionId"] = "silver-buy-v1"
    with pytest.raises(HTTPException):
        recovery.recover(db, user.id, intent.product_id, TOKEN, DELIVERED)
    assert not recovery_enabled and not leases(db)
    assert db.get(User, user.id).lidya == 100
    assert not db.scalars(select(PlayPurchaseRecord)).all()


def test_v145_dual_allowlist(db, monkeypatch, license_pilot):
    from backend.app import welcome_pilot_test as pilot
    assert checkout.launch_enabled(license_pilot)
    monkeypatch.setenv("LIDYACHAT_WELCOME_LICENSE_TEST_USER_ID", "different-id")
    assert not pilot.allowed(license_pilot)
    assert not checkout.launch_enabled(license_pilot)
    with pytest.raises(HTTPException):
        checkout.prepare_checkout(db, license_pilot.id, "bronze", NOW)



def test_v145_consumption_retry_no_preview(db, monkeypatch, license_pilot, recovery_enabled):
    from backend.app.welcome_inventory import inventory
    user = license_pilot
    intent, data = pilot_payload(db, monkeypatch, user, "gold")
    def fail(*args):
        raise RuntimeError("Google temporarily unavailable")
    monkeypatch.setattr(recovery, "_consume_google", fail)
    result = recovery.recover(db, user.id, intent.product_id, TOKEN, DELIVERED)
    assert result["status"] == "pilot_test_pending_consume"
    assert result["consumption"] == "retry_required"
    assert inventory(db, user) == []
    assert db.get(User, user.id).lidya == 100
    monkeypatch.setattr(recovery, "_consume_google", lambda *args: recovery_enabled.append(args))
    result = recovery.recover(db, user.id, intent.product_id, TOKEN, DELIVERED)
    assert result["status"] == "pilot_test_verified"
    assert len(inventory(db, user)) == 5
    assert len(recovery_enabled) == 1
    assert not leases(db)


def test_paid_package_normal_user(db, monkeypatch, appearance_enabled):
    monkeypatch.setenv("LIDYACHAT_WELCOME_APPEARANCE_PILOT_USER_IDS", "")
    monkeypatch.setenv("LIDYACHAT_WELCOME_PAID_APPEARANCE_ENABLED", "true")
    intent, link = seed(db, monkeypatch)
    call(db, link)
    equip_all(db)
    user = db.get(User, "owner")
    for reward in rewards_for("male", "gold"):
        kind, key = reward["type"], reward["asset_key"]
        assert appearance.public_key(db, user, kind, DELIVERED) == key
        assert not appearance.set_preference(
            db, "owner", kind, key, False, DELIVERED
        )["equipped"]
        assert appearance.set_preference(
            db, "owner", kind, key, True, DELIVERED
        )["equipped"]


@pytest.mark.parametrize("mode", ["unpaid", "expired", "disabled"])
def test_paid_package_denied(db, monkeypatch, appearance_enabled, mode):
    from datetime import timedelta
    monkeypatch.setenv("LIDYACHAT_WELCOME_APPEARANCE_PILOT_USER_IDS", "")
    monkeypatch.setenv("LIDYACHAT_WELCOME_PAID_APPEARANCE_ENABLED",
                       "false" if mode == "disabled" else "true")
    intent, link = seed(db, monkeypatch)
    if mode != "unpaid":
        call(db, link)
    now = DELIVERED + timedelta(days=31) if mode == "expired" else DELIVERED
    with pytest.raises(HTTPException) as error:
        appearance.select_reward(
            db, "owner", "frame",
            "welcome_male_gold_frame_v1", now
        )
    assert error.value.status_code == 403


def test_sales_management_v267(db, monkeypatch):
    from backend.app.welcome_sales import (
        read_sales, update_sales, SalesUpdate
    )
    from backend.app.welcome_purchase_models import (
        WelcomeSalesConfig, WelcomeSalesAudit
    )

    for model in (WelcomeSalesConfig, WelcomeSalesAudit):
        model.__table__.create(db.get_bind(), checkfirst=True)

    seed(db, monkeypatch)
    admin = make_admin(db)
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_SALES_CONTROL_ENABLED", "true"
    )

    assert not read_sales(db)["enabled"]
    assert not checkout.managed_tier_allowed(db, "gold")

    data = dict(revision=0, enabled=True, bronze=True,
                silver=False, gold=True, mode="pilot")

    result = update_sales(db, admin, SalesUpdate(**data))
    db.commit()

    assert result["revision"] == 1
    assert checkout.managed_tier_allowed(db, "bronze")
    assert checkout.managed_tier_allowed(db, "gold")
    assert not checkout.managed_tier_allowed(db, "silver")

    with pytest.raises(HTTPException) as error:
        update_sales(db, admin, SalesUpdate(**data))
    assert error.value.status_code == 409

    with pytest.raises(HTTPException) as error:
        update_sales(db, db.get(User, "owner"), SalesUpdate(**data))
    assert error.value.status_code == 403

    data.update(revision=1, enabled=False)
    update_sales(db, admin, SalesUpdate(**data))
    db.commit()

    for tier in ("bronze", "silver", "gold"):
        assert not checkout.managed_tier_allowed(db, tier)

    assert len(db.scalars(select(WelcomeSalesAudit)).all()) == 2


def test_sales_http_v27(db, monkeypatch, admin_client):
    from backend.app.welcome_purchase_models import (
        WelcomeSalesConfig, WelcomeSalesAudit
    )
    for model in (WelcomeSalesConfig, WelcomeSalesAudit):
        model.__table__.create(db.get_bind(), checkfirst=True)

    seed(db, monkeypatch)
    admin = make_admin(db)
    headers = auth_headers(db, admin)
    owner = auth_headers(db, db.get(User, "owner"))
    db.commit()

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_SALES_CONTROL_ENABLED", "true"
    )
    path = ADMIN_PATH + "/sales-settings"
    data = dict(revision=0, enabled=True, bronze=True,
                silver=False, gold=True, mode="pilot")

    assert admin_client.get(path).status_code == 401
    assert admin_client.put(path, json=data).status_code == 401
    assert admin_client.get(path, headers=owner).status_code == 403
    assert admin_client.put(path, headers=owner, json=data).status_code == 403
    assert admin_client.get(path, headers=headers).status_code == 200

    result = admin_client.put(path, headers=headers, json=data)
    assert result.status_code == 200
    assert result.json()["revision"] == 1

    assert admin_client.put(path, headers=headers, json=data).status_code == 409

    data.update(revision=1, mode="general")
    assert admin_client.put(path, headers=headers, json=data).status_code == 422

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_SALES_CONTROL_ENABLED", "false"
    )
    data.update(mode="pilot", enabled=False)
    assert admin_client.put(path, headers=headers, json=data).status_code == 503


def test_closed_sales_checkout_v271(db, monkeypatch, admin_client):
    from backend.app.welcome_purchase_models import WelcomeSalesConfig
    WelcomeSalesConfig.__table__.create(db.get_bind(), checkfirst=True)

    seed(db, monkeypatch)
    headers = auth_headers(db, db.get(User, "owner"))
    db.commit()

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_SALES_CONTROL_ENABLED", "true"
    )
    monkeypatch.setenv("LIDYACHAT_WELCOME_LAUNCH_ENABLED", "true")
    monkeypatch.setattr(checkout, "preparation_enabled", lambda: True)
    monkeypatch.setattr(checkout, "launch_enabled", lambda user: True)

    path = "/v1/welcome-packages"

    for tier in ("bronze", "silver", "gold"):
        response = admin_client.post(
            path + "/prepare", headers=headers,
            json={"tier": tier}
        )
        assert response.status_code == 503

        response = admin_client.post(
            path + "/launch-authorize", headers=headers,
            json={"tier": tier, "request_id": "a"*32}
        )
        assert response.status_code == 403


def test_sales_stop_reserved_permit_v272(
    db, monkeypatch, checkout_customer, reserved_attempt
):
    from backend.app.welcome_purchase_models import WelcomeSalesConfig
    WelcomeSalesConfig.__table__.create(db.get_bind(), checkfirst=True)

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_SALES_CONTROL_ENABLED", "true"
    )

    with pytest.raises(HTTPException) as error:
        transition(
            db, checkout_customer, reserved_attempt, "commit"
        )
    assert error.value.status_code == 403

    transition(
        db, checkout_customer, reserved_attempt, "release"
    )


@pytest.mark.parametrize("blocked", [
    None, "GENERAL_SALES", "APPEARANCE",
    "PAID_APPEARANCE", "pilot", "tier"
])
def test_general_sales_v292(
    db, monkeypatch, launch_ready, checkout_customer, blocked
):
    from backend.app.welcome_purchase_models import WelcomeSalesConfig

    WelcomeSalesConfig.__table__.create(db.get_bind(), checkfirst=True)

    for flag in ("SALES_CONTROL", "GENERAL_SALES",
                 "APPEARANCE", "PAID_APPEARANCE"):
        monkeypatch.setenv(
            f"LIDYACHAT_WELCOME_{flag}_ENABLED",
            "false" if blocked == flag else "true"
        )

    monkeypatch.setenv("LIDYACHAT_WELCOME_LAUNCH_PILOT_IDS", "")
    monkeypatch.setattr(checkout.pilot, "enabled", lambda: blocked == "pilot")

    db.add(WelcomeSalesConfig(
        id=1, revision=1, enabled=True,
        gold=blocked != "tier", mode="general"
    ))
    db.commit()

    user = checkout_customer

    if blocked:
        with pytest.raises(HTTPException) as error:
            checkout.reserve_launch(db, user.id, "gold", REQUEST_ID, NOW)
        assert error.value.status_code == 403
    else:
        permit = checkout.reserve_launch(
            db, user.id, "gold", REQUEST_ID, NOW
        )
        result = transition(db, user, permit, "commit")
        assert result["launch_allowed"] is True


def test_general_sales_admin_v296(
    db, monkeypatch, admin_client, launch_ready
):
    from backend.app.welcome_purchase_models import (
        WelcomeSalesConfig, WelcomeSalesAudit
    )
    for model in (WelcomeSalesConfig, WelcomeSalesAudit):
        model.__table__.create(db.get_bind(), checkfirst=True)

    headers = auth_headers(db, make_admin(db))
    db.commit()

    for flag in ("SALES_CONTROL", "GENERAL_SALES",
                 "APPEARANCE", "PAID_APPEARANCE"):
        monkeypatch.setenv(
            f"LIDYACHAT_WELCOME_{flag}_ENABLED", "true"
        )

    monkeypatch.setattr(checkout.pilot, "enabled", lambda: False)

    path = ADMIN_PATH + "/sales-settings"
    data = dict(revision=0, enabled=True, bronze=True,
                silver=True, gold=True, mode="general")

    assert admin_client.get(path, headers=headers).json()["general_supported"]
    assert admin_client.put(path, headers=headers, json=data).status_code == 200

    monkeypatch.setenv("LIDYACHAT_WELCOME_GENERAL_SALES_ENABLED", "false")

    data["revision"] = 1
    assert admin_client.put(path, headers=headers, json=data).status_code == 422

    data["enabled"] = False
    assert admin_client.put(path, headers=headers, json=data).status_code == 200


def test_recovery_v32_expired_reservation_replaced(
    db, launch_ready, checkout_customer
):
    first = checkout.reserve_launch(
        db, checkout_customer.id,
        "gold", REQUEST_ID, NOW
    )

    second = checkout.reserve_launch(
        db, checkout_customer.id,
        "gold", "b" * 32,
        NOW + timedelta(seconds=91)
    )

    assert first["permit_id"] != second["permit_id"]
    assert first["intent_id"] == second["intent_id"]

    old = db.get(
        WelcomeLaunchAttempt, first["permit_id"]
    )

    assert old.state == "released"
    assert old.resolved_at is not None

    current = db.get(
        WelcomeLaunchAttempt, second["permit_id"]
    )

    assert current.state == "reserved"
    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50


def test_recovery_v32_committed_never_auto_released(
    db, checkout_customer, reserved_attempt
):
    transition(
        db, checkout_customer,
        reserved_attempt, "commit"
    )

    now = NOW + timedelta(seconds=120)

    result = checkout.checkout_status(
        db, checkout_customer, now
    )

    assert "gold" not in result["launch_tiers"]

    with pytest.raises(HTTPException) as error:
        checkout.reserve_launch(
            db, checkout_customer.id,
            "gold", "b" * 32, now
        )

    assert error.value.status_code == 409

    attempt = db.get(
        WelcomeLaunchAttempt,
        reserved_attempt["permit_id"]
    )

    assert attempt.state == "committed"
    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50


def test_v22_cancellation_evidence_idempotent(
    db, checkout_customer, committed_nonfinal_payment
):
    import hashlib
    from backend.app.welcome_cancellation import observe_cancelled

    token = "welcome-v22-cancellation-test"
    data = nonfinal_google_payload(
        checkout_customer, "CANCELLED"
    )

    for _ in range(3):
        observe_cancelled(
            db, checkout_customer.id,
            "welcome_gold_v1", token, data,
        )
        db.commit()

    rows = db.scalars(
        select(WelcomeCancellationObservation)
    ).all()

    assert len(rows) == 1
    assert rows[0].token_sha256 == hashlib.sha256(
        token.encode("utf-8")
    ).hexdigest()
    assert rows[0].user_id == checkout_customer.id
    assert rows[0].product_id == "welcome_gold_v1"

    assert_nonfinal_integrity(
        db, checkout_customer,
        committed_nonfinal_payment,
    )


@pytest.mark.parametrize("mode", [
    "pending",
    "purchased",
    "foreign_account",
    "wrong_product",
    "test_payment",
])
def test_v22_cancellation_invalid_evidence(
    db, checkout_customer, committed_nonfinal_payment, mode
):
    from backend.app.welcome_cancellation import observe_cancelled

    data = nonfinal_google_payload(
        checkout_customer, "CANCELLED"
    )

    if mode == "pending":
        data["purchaseStateContext"]["purchaseState"] = "PENDING"
    elif mode == "purchased":
        data["purchaseStateContext"]["purchaseState"] = "PURCHASED"
    elif mode == "foreign_account":
        data["obfuscatedExternalAccountId"] = "f" * 64
    elif mode == "wrong_product":
        data["productLineItem"][0]["productId"] = "welcome_silver_v1"
    elif mode == "test_payment":
        data["testPurchaseContext"] = {}

    with pytest.raises(ValueError):
        observe_cancelled(
            db, checkout_customer.id,
            "welcome_gold_v1",
            "welcome-v22-invalid-token",
            data,
        )

    db.rollback()

    assert not db.scalars(
        select(WelcomeCancellationObservation)
    ).all()

    assert_nonfinal_integrity(
        db, checkout_customer,
        committed_nonfinal_payment,
    )


def test_v23_missing_payment_evidence(
    db, checkout_customer,
    committed_nonfinal_payment
):
    item = gold_payment_state(
        db, checkout_customer, DELIVERED
    )

    assert item["status"] == "payment_unknown"
    assert item["reconciliation"] == (
        "missing_payment_evidence"
    )
    assert item["repurchase_blocked"] is True

    assert_nonfinal_integrity(
        db, checkout_customer,
        committed_nonfinal_payment
    )


def test_v23_unmatched_cancellation(
    db, checkout_customer,
    committed_nonfinal_payment
):
    from backend.app.welcome_cancellation import (
        observe_cancelled,
    )

    observe_cancelled(
        db,
        checkout_customer.id,
        "welcome_gold_v1",
        "welcome-v23-cancel-token",
        nonfinal_google_payload(
            checkout_customer, "CANCELLED"
        ),
    )

    db.commit()

    item = gold_payment_state(
        db, checkout_customer, DELIVERED
    )

    assert item["reconciliation"] == (
        "unmatched_cancellation_evidence"
    )

    assert_nonfinal_integrity(
        db, checkout_customer,
        committed_nonfinal_payment
    )


def test_v23_foreign_product_evidence(
    db, checkout_customer,
    committed_nonfinal_payment
):
    from backend.app.welcome_cancellation import (
        observe_cancelled,
    )

    data = nonfinal_google_payload(
        checkout_customer, "CANCELLED"
    )

    data["productLineItem"][0]["productId"] = (
        "welcome_silver_v1"
    )

    observe_cancelled(
        db,
        checkout_customer.id,
        "welcome_silver_v1",
        "welcome-v23-silver-token",
        data,
    )

    db.commit()

    item = gold_payment_state(
        db, checkout_customer, DELIVERED
    )

    assert item["reconciliation"] == (
        "missing_payment_evidence"
    )

    assert_nonfinal_integrity(
        db, checkout_customer,
        committed_nonfinal_payment
    )


def test_v23_unlinked_receipt(
    db, checkout_customer,
    committed_nonfinal_payment
):
    db.add(PlayPurchaseRecord(
        user_id=checkout_customer.id,
        product_id="welcome_gold_v1",
        token_sha256="a" * 64,
        google_order_id="V23-UNLINKED-ORDER",
        purchase_status="verified_no_credit",
        test_purchase=False,
    ))

    db.commit()

    item = gold_payment_state(
        db, checkout_customer, DELIVERED
    )

    assert item["reconciliation"] == (
        "receipt_link_missing"
    )

    assert item["repurchase_blocked"] is True
    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50


def test_v23_da_reconciliation(
    db, checkout_customer,
    committed_nonfinal_payment,
    admin_client
):
    path = ADMIN_PATH + "/unresolved-authorizations"

    assert admin_client.get(
        path,
        headers=auth_headers(db, checkout_customer),
    ).status_code == 403

    admin = make_admin(db, "DA")

    response = admin_client.get(
        path,
        headers=auth_headers(db, admin),
    )

    assert response.status_code == 200

    item = next(
        x for x in response.json()["items"]
        if x["public_id"] == checkout_customer.public_id
    )

    assert item["reconciliation"] == (
        "missing_payment_evidence"
    )

    assert item["repurchase_blocked"] is True
    assert response.json()["wallet_changed"] is False
    assert "purchase_token" not in item
    assert "token_sha256" not in item


@pytest.fixture
def v23_order_setup(
    db, monkeypatch, checkout_customer,
    committed_nonfinal_payment,
    recovery_enabled
):
    from backend.app import welcome_order_recovery as orders
    from backend.app.admin_models import AdminAuditLog

    db.commit()

    from backend.app.room_models import Room

    Room.__table__.create(
        db.get_bind(), checkfirst=True
    )

    AdminAuditLog.__table__.create(
        db.get_bind(), checkfirst=True
    )

    admin = make_admin(db, "DA")

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_ORDER_RECOVERY_ENABLED",
        "true"
    )

    permit = committed_nonfinal_payment

    intent = db.get(
        WelcomePurchase, permit["intent_id"]
    )

    intent.created_at = NOW
    db.commit()

    order_id = "GPA.1234-5678-9012-34567"
    token = "welcome-v23-order-token"

    order = {
        "orderId": order_id,
        "purchaseToken": token,
        "state": "PROCESSED",
        "lineItems": [{
            "productId": intent.product_id,
        }],
    }

    data = {
        "orderId": order_id,
        "purchaseStateContext": {
            "purchaseState": "PURCHASED"
        },
        "purchaseCompletionTime": (
            NOW + timedelta(minutes=1)
        ).isoformat(),
        "obfuscatedExternalAccountId":
            _account_hash(checkout_customer.id),
        "acknowledgementState":
            "ACKNOWLEDGEMENT_STATE_PENDING",
        "productLineItem": [{
            "productId": intent.product_id,
            "productOfferDetails": {
                "purchaseOptionId": "standart",
                "quantity": 1,
                "refundableQuantity": 1,
                "consumptionState":
                    "CONSUMPTION_STATE_YET_TO_BE_CONSUMED",
            },
        }],
    }

    monkeypatch.setattr(
        orders, "fetch_order",
        lambda oid: order
    )

    monkeypatch.setattr(
        service, "fetch_from_google",
        lambda receipt: data
    )

    original = recovery.recover

    monkeypatch.setattr(
        recovery, "recover",
        lambda session, uid, product, receipt:
            original(
                session, uid, product,
                receipt, DELIVERED
            )
    )

    payload = orders.OrderRecoveryPayload(
        order_id=order_id
    )

    return orders, admin, payload, order, data


def test_v23_order_delivery_and_replay(
    db, checkout_customer, v23_order_setup
):
    from backend.app.admin_models import AdminAuditLog

    orders, admin, payload, order, data = (
        v23_order_setup
    )

    first = orders.recover_order(
        db, admin, payload
    )

    second = orders.recover_order(
        db, admin, payload
    )

    assert first["status"] == "delivered"
    assert first["credited"] is True

    assert second["status"] == "delivered"
    assert second["already_credited"] is True

    assert checkout_customer.lidya == 28100
    assert checkout_customer.lidya_gem == 50

    assert len(leases(db)) == 5

    assert len(db.scalars(
        select(PlayPurchaseRecord)
    ).all()) == 1

    assert len(db.scalars(
        select(AdminAuditLog).where(
            AdminAuditLog.action ==
            "welcome_order_recovery_requested"
        )
    ).all()) == 2

    assert order["purchaseToken"] not in str(first)
    assert order["purchaseToken"] not in str(second)


@pytest.mark.parametrize("mode", [
    "refunded",
    "partial_refund",
    "pending_refund",
    "refund_history",
    "wrong_order",
    "wrong_product",
    "wrong_account",
    "test_payment",
    "state_mismatch",
    "missing_token",
])
def test_v23_order_rejects_unsafe_payment(
    db, checkout_customer,
    committed_nonfinal_payment,
    v23_order_setup, mode
):
    orders, admin, payload, order, data = (
        v23_order_setup
    )

    if mode == "refunded":
        order["state"] = "REFUNDED"

    elif mode == "partial_refund":
        order["state"] = "PARTIALLY_REFUNDED"

    elif mode == "pending_refund":
        order["state"] = "PENDING_REFUND"

    elif mode == "refund_history":
        order["orderHistory"] = {
            "refundEvent": {"eventTime": "test"}
        }

    elif mode == "wrong_order":
        order["orderId"] = "different-order"

    elif mode == "wrong_product":
        order["lineItems"][0]["productId"] = (
            "welcome_bronze_v1"
        )

    elif mode == "wrong_account":
        data["obfuscatedExternalAccountId"] = (
            "f" * 64
        )

    elif mode == "test_payment":
        data["testPurchaseContext"] = {}

    elif mode == "state_mismatch":
        order["state"] = "PENDING"

    elif mode == "missing_token":
        del order["purchaseToken"]

    with pytest.raises(HTTPException):
        orders.recover_order(
            db, admin, payload
        )

    assert_nonfinal_integrity(
        db, checkout_customer,
        committed_nonfinal_payment
    )


def test_v23_order_non_da_blocked(
    db, checkout_customer, v23_order_setup
):
    orders, _, payload, _, _ = v23_order_setup

    with pytest.raises(HTTPException) as error:
        orders.recover_order(
            db, checkout_customer, payload
        )

    assert error.value.status_code == 403
    assert checkout_customer.lidya == 100


def test_v23_order_disabled(
    db, monkeypatch, checkout_customer,
    v23_order_setup
):
    orders, admin, payload, _, _ = (
        v23_order_setup
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_ORDER_RECOVERY_ENABLED",
        "false"
    )

    with pytest.raises(HTTPException) as error:
        orders.recover_order(
            db, admin, payload
        )

    assert error.value.status_code == 503
    assert checkout_customer.lidya == 100


@pytest.mark.parametrize("state,receipt_state,expected", [
    ("PENDING", "PENDING", "google_pending"),
    ("CANCELED", "CANCELLED", "google_cancelled"),
])
def test_v23_order_nonfinal_preserves_lock(
    db, checkout_customer,
    committed_nonfinal_payment,
    v23_order_setup, state,
    receipt_state, expected
):
    orders, admin, payload, order, data = (
        v23_order_setup
    )

    order["state"] = state
    data["purchaseStateContext"]["purchaseState"] = (
        receipt_state
    )

    result = orders.recover_order(
        db, admin, payload
    )

    assert result["status"] == expected
    assert result["credited"] is False
    assert result["repurchase_unlocked"] is False

    assert_nonfinal_integrity(
        db, checkout_customer,
        committed_nonfinal_payment
    )


@pytest.mark.parametrize("mode,unlocked", [
    ("matched", True),
    ("missing_profile", False),
    ("wrong_profile", False),
    ("foreign_receipt", False),
])
def test_v237_cancel_resolution(
    db, monkeypatch, checkout_customer,
    committed_nonfinal_payment,
    v23_order_setup, mode, unlocked
):
    orders, admin, payload, order, data = (
        v23_order_setup
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_CANCEL_RESOLUTION_ENABLED",
        "true"
    )

    permit = committed_nonfinal_payment

    order["state"] = "CANCELED"

    data["purchaseStateContext"]["purchaseState"] = (
        "CANCELLED"
    )

    if mode != "missing_profile":
        data["obfuscatedExternalProfileId"] = (
            "welcome-attempt:" + permit["permit_id"]
        )

    if mode == "wrong_profile":
        data["obfuscatedExternalProfileId"] = (
            "welcome-attempt:wrong"
        )

    if mode == "foreign_receipt":
        db.add(PlayPurchaseRecord(
            user_id=checkout_customer.id,
            product_id="welcome_gold_v1",
            token_sha256="b" * 64,
            google_order_id="V237-OTHER-ORDER",
            purchase_status="verified_no_credit",
            test_purchase=False,
        ))
        db.commit()

    payload = payload.model_copy(
        update={"release_cancellation": True}
    )

    result = orders.recover_order(
        db, admin, payload
    )

    assert result["status"] == "google_cancelled"
    assert result["repurchase_unlocked"] is unlocked
    assert result["credited"] is False
    assert result["automatic_reissue"] is False

    db.expire_all()

    attempt = db.get(
        WelcomeLaunchAttempt,
        permit["permit_id"]
    )

    assert attempt.state == (
        "released" if unlocked else "committed"
    )

    current = db.get(
        WelcomeLaunchPermit,
        permit["intent_id"]
    )

    assert (current is None) is unlocked

    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50
    assert not leases(db)

    item = gold_payment_state(
        db, checkout_customer, DELIVERED
    )

    assert item["repurchase_blocked"] is not unlocked


def test_v237_release_disabled(
    db, monkeypatch, checkout_customer,
    v23_order_setup
):
    orders, admin, payload, order, data = (
        v23_order_setup
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_CANCEL_RESOLUTION_ENABLED",
        "false"
    )

    payload = payload.model_copy(
        update={"release_cancellation": True}
    )

    with pytest.raises(HTTPException) as error:
        orders.recover_order(
            db, admin, payload
        )

    assert error.value.status_code == 503
    assert checkout_customer.lidya == 100


def test_v237_old_cancellation_cannot_release_new(
    db, monkeypatch, checkout_customer,
    committed_nonfinal_payment,
    v23_order_setup
):
    orders, admin, payload, order, data = (
        v23_order_setup
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_CANCEL_RESOLUTION_ENABLED",
        "true"
    )

    old = committed_nonfinal_payment

    order["state"] = "CANCELED"

    data["purchaseStateContext"]["purchaseState"] = (
        "CANCELLED"
    )

    data["obfuscatedExternalProfileId"] = (
        "welcome-attempt:" + old["permit_id"]
    )

    payload = payload.model_copy(
        update={"release_cancellation": True}
    )

    first = orders.recover_order(
        db, admin, payload
    )

    assert first["repurchase_unlocked"]

    new = checkout.reserve_launch(
        db,
        checkout_customer.id,
        "gold",
        "b" * 32,
        NOW + timedelta(minutes=3)
    )

    transition(
        db, checkout_customer, new,
        "commit",
        NOW + timedelta(minutes=3)
    )

    repeated = orders.recover_order(
        db, admin, payload
    )

    assert repeated["repurchase_unlocked"] is False

    attempt = db.get(
        WelcomeLaunchAttempt,
        new["permit_id"]
    )

    assert attempt.state == "committed"
    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50



@pytest.mark.parametrize("tier", [
    "bronze", "silver", "gold"
])
def test_v2310_timeout(
    db, monkeypatch, launch_ready,
    checkout_customer, tier
):
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_TIMEOUT_30S_ENABLED",
        "true"
    )

    first = checkout.reserve_launch(
        db, checkout_customer.id,
        tier, "a" * 32, NOW
    )

    assert datetime.fromisoformat(
        first["expires_at"]
    ) == NOW + timedelta(seconds=30)

    before = checkout.checkout_status(
        db, checkout_customer,
        NOW + timedelta(seconds=29)
    )

    assert tier not in before["available_tiers"]

    after = checkout.checkout_status(
        db, checkout_customer,
        NOW + timedelta(seconds=30)
    )

    assert tier in after["available_tiers"]

    second = checkout.reserve_launch(
        db, checkout_customer.id,
        tier, "b" * 32,
        NOW + timedelta(seconds=30)
    )

    assert first["permit_id"] != second["permit_id"]
    assert first["intent_id"] == second["intent_id"]

    assert db.get(
        WelcomeLaunchAttempt,
        first["permit_id"]
    ).state == "released"

    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50


def test_v2310_committed_payment_protected(
    db, monkeypatch, launch_ready,
    checkout_customer
):
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_TIMEOUT_30S_ENABLED",
        "true"
    )

    permit = checkout.reserve_launch(
        db, checkout_customer.id,
        "gold", "a" * 32, NOW
    )

    transition(
        db, checkout_customer,
        permit, "commit"
    )

    after = checkout.checkout_status(
        db, checkout_customer,
        NOW + timedelta(seconds=31)
    )

    assert "gold" not in after["available_tiers"]

    assert db.get(
        WelcomeLaunchAttempt,
        permit["permit_id"]
    ).state == "committed"

    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50



@pytest.mark.parametrize("enabled,matched,state,expected", [
    (True, True, "CANCELLED", True),
    (False, True, "CANCELLED", False),
    (True, False, "CANCELLED", False),
    (True, True, "PENDING", False),
])
def test_v2311_automatic_cancel(
    db, monkeypatch, checkout_customer,
    committed_nonfinal_payment,
    recovery_enabled,
    enabled, matched, state, expected
):
    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_AUTO_CANCEL_ENABLED",
        str(enabled).lower()
    )

    permit = committed_nonfinal_payment

    data = nonfinal_google_payload(
        checkout_customer, state
    )

    if matched:
        data["obfuscatedExternalProfileId"] = (
            "welcome-attempt:" + permit["permit_id"]
        )

    monkeypatch.setattr(
        service,
        "fetch_from_google",
        lambda token: data
    )

    result = checkout.recover_purchase(
        db,
        checkout_customer.id,
        "welcome_gold_v1",
        "v2311-automatic-token"
    )

    assert result["repurchase_blocked"] is not expected
    assert result["credited"] is False
    assert result["wallet_changed"] is False
    assert result["automatic_reissue"] is False

    db.expire_all()

    assert db.get(
        WelcomeLaunchAttempt,
        permit["permit_id"]
    ).state == (
        "released" if expected else "committed"
    )

    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50

    assert not db.scalars(
        select(CosmeticLease)
    ).all()



@pytest.mark.parametrize("enabled", [True, False])
def test_v2313_pending_evidence(
    db, monkeypatch, checkout_customer,
    committed_nonfinal_payment,
    recovery_enabled, enabled
):
    from backend.app.welcome_purchase_models import (
        WelcomePendingObservation,
    )

    WelcomePendingObservation.__table__.create(
        db.get_bind(), checkfirst=True
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_PENDING_EVIDENCE_ENABLED",
        str(enabled).lower()
    )

    data = nonfinal_google_payload(
        checkout_customer, "PENDING"
    )

    monkeypatch.setattr(
        service, "fetch_from_google",
        lambda token: data
    )

    for _ in range(3):

        result = recover_call(
            db, uid=checkout_customer.id
        )

        assert result["status"] == "google_pending"
        assert result["credited"] is False
        assert result["repurchase_blocked"] is True
        assert result["wallet_changed"] is False

    rows = db.scalars(
        select(WelcomePendingObservation)
    ).all()

    assert len(rows) == (1 if enabled else 0)

    if enabled:
        assert rows[0].user_id == checkout_customer.id
        assert rows[0].product_id == "welcome_gold_v1"
        assert len(rows[0].token_sha256) == 64
        assert rows[0].token_sha256 != TOKEN

    assert not recovery_enabled

    assert_nonfinal_integrity(
        db, checkout_customer,
        committed_nonfinal_payment
    )


def test_v2313_foreign_pending_rejected(
    db, monkeypatch, checkout_customer,
    committed_nonfinal_payment,
    recovery_enabled
):
    from backend.app.welcome_purchase_models import (
        WelcomePendingObservation,
    )

    WelcomePendingObservation.__table__.create(
        db.get_bind(), checkfirst=True
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_PENDING_EVIDENCE_ENABLED",
        "true"
    )

    data = nonfinal_google_payload(
        checkout_customer, "PENDING"
    )

    data["obfuscatedExternalAccountId"] = (
        _account_hash("foreign-user")
    )

    monkeypatch.setattr(
        service, "fetch_from_google",
        lambda token: data
    )

    with pytest.raises(HTTPException):
        recover_call(db, uid=checkout_customer.id)

    assert not db.scalars(
        select(WelcomePendingObservation)
    ).all()

    assert_nonfinal_integrity(
        db, checkout_customer,
        committed_nonfinal_payment
    )



def test_v23135_late_pending_guard(
    db, monkeypatch, launch_ready,
    checkout_customer
):
    from backend.app.welcome_purchase_models import (
        WelcomePendingObservation,
    )
    from backend.app.welcome_pending import observe_pending
    from backend.app.welcome_cancellation import observe_cancelled

    WelcomePendingObservation.__table__.create(
        db.get_bind(), checkfirst=True
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_PENDING_EVIDENCE_ENABLED",
        "true"
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_TIMEOUT_30S_ENABLED",
        "true"
    )

    permit = checkout.reserve_launch(
        db, checkout_customer.id,
        "gold", "a" * 32, NOW
    )

    data = nonfinal_google_payload(
        checkout_customer, "PENDING"
    )

    observe_pending(
        db, checkout_customer.id,
        "welcome_gold_v1", TOKEN, data
    )

    db.commit()

    after = NOW + timedelta(seconds=31)

    result = checkout.checkout_status(
        db, checkout_customer, after
    )

    assert "gold" not in result["available_tiers"]
    assert "bronze" in result["available_tiers"]

    with pytest.raises(HTTPException) as error:
        checkout.reserve_launch(
            db, checkout_customer.id,
            "gold", "b" * 32, after
        )

    assert error.value.status_code == 409

    with pytest.raises(HTTPException) as error:
        transition(
            db, checkout_customer,
            permit, "commit",
            NOW + timedelta(seconds=10)
        )

    assert error.value.status_code == 409

    data["purchaseStateContext"][
        "purchaseState"
    ] = "CANCELLED"

    observe_cancelled(
        db, checkout_customer.id,
        "welcome_gold_v1",
        "unrelated-cancellation-token", data
    )

    db.commit()

    result = checkout.checkout_status(
        db, checkout_customer, after
    )

    assert "gold" not in result["available_tiers"]

    observe_cancelled(
        db, checkout_customer.id,
        "welcome_gold_v1", TOKEN, data
    )

    db.commit()

    result = checkout.checkout_status(
        db, checkout_customer, after
    )

    assert "gold" in result["available_tiers"]
    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50



@pytest.mark.parametrize("mode,expected", [
    ("valid", 200),
    ("disabled", 503),
    ("non_da", 403),
    ("no_confirmation", 422),
    ("risk_not_accepted", 422),
    ("stale_key", 409),
    ("too_early", 409),
    ("pending", 409),
    ("receipt_exists", 409),
])
def test_v2314_reviewed_retry(
    db, monkeypatch, checkout_customer,
    committed_nonfinal_payment,
    mode, expected
):
    from backend.app.room_models import Room
    from backend.app.admin_models import AdminAuditLog
    from backend.app.welcome_purchase_models import (
        WelcomePendingObservation,
    )
    from backend.app.welcome_pending import observe_pending
    from backend.app.welcome_retry_review import (
        RetryReviewPayload,
        reviewed_retry,
        review_key,
        ACTION,
    )

    Room.__table__.create(
        db.get_bind(), checkfirst=True
    )

    AdminAuditLog.__table__.create(
        db.get_bind(), checkfirst=True
    )

    WelcomePendingObservation.__table__.create(
        db.get_bind(), checkfirst=True
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_REVIEWED_RETRY_ENABLED",
        str(mode != "disabled").lower()
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_PENDING_EVIDENCE_ENABLED",
        "true"
    )

    permit = committed_nonfinal_payment

    intent = db.get(
        WelcomePurchase, permit["intent_id"]
    )

    grant = db.get(
        WelcomeLaunchPermit, intent.id
    )

    key = review_key(intent, grant)

    admin = make_admin(
        db, "SA" if mode == "non_da" else "DA"
    )

    if mode == "pending":
        observe_pending(
            db, checkout_customer.id,
            "welcome_gold_v1", TOKEN,
            nonfinal_google_payload(
                checkout_customer, "PENDING"
            )
        )
        db.commit()

    if mode == "receipt_exists":
        db.add(PlayPurchaseRecord(
            user_id=checkout_customer.id,
            product_id="welcome_gold_v1",
            token_sha256="d" * 64,
            google_order_id="V2314-TEST-ORDER",
            purchase_status="verified_no_credit",
            test_purchase=False,
        ))
        db.commit()

    payload = RetryReviewPayload(
        public_id=checkout_customer.public_id,
        tier="gold",
        review_key=(
            "f" * 64 if mode == "stale_key" else key
        ),
        google_console_reviewed=(
            mode != "no_confirmation"
        ),
        duplicate_charge_risk_accepted=(
            mode != "risk_not_accepted"
        ),
    )

    current = (
        NOW + timedelta(seconds=10)
        if mode == "too_early"
        else DELIVERED
    )

    if expected == 200:

        result = reviewed_retry(
            db, admin, payload, current
        )

        assert result["repurchase_unlocked"] is True
        assert result["google_live_verified"] is False
        assert result["wallet_changed"] is False
        assert result["credited"] is False
        assert result["automatic_reissue"] is False

        assert db.get(
            WelcomeLaunchPermit, intent.id
        ) is None

        with pytest.raises(HTTPException) as error:
            reviewed_retry(
                db, admin, payload, current
            )

        assert error.value.status_code == 409

    else:

        with pytest.raises(HTTPException) as error:
            reviewed_retry(
                db, admin, payload, current
            )

        assert error.value.status_code == expected

        assert db.get(
            WelcomeLaunchPermit, intent.id
        ) is not None

    db.expire_all()

    assert db.get(
        WelcomeLaunchAttempt, permit["permit_id"]
    ).state == (
        "released" if expected == 200
        else "committed"
    )

    audits = db.scalars(
        select(AdminAuditLog).where(
            AdminAuditLog.action == ACTION
        )
    ).all()

    assert len(audits) == (
        1 if expected == 200 else 0
    )

    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50

    assert not db.scalars(
        select(CosmeticLease)
    ).all()



@pytest.mark.parametrize("mode,expected", [
    ("valid", 200),
    ("disabled", 503),
    ("early", 409),
    ("wrong_request", 409),
    ("wrong_permit", 409),
    ("pending", 409),
    ("already_used", 409),
])
def test_v2319_client_retry(
    db, monkeypatch, checkout_customer,
    committed_nonfinal_payment,
    mode, expected
):
    from backend.app.welcome_purchase_models import (
        WelcomePendingObservation,
        WelcomeClientRetry,
    )
    from backend.app.welcome_pending import observe_pending
    from backend.app.welcome_client_retry import cancel_reported

    for model in (
        WelcomePendingObservation,
        WelcomeClientRetry,
    ):
        model.__table__.create(
            db.get_bind(), checkfirst=True
        )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_CLIENT_RETRY_ENABLED",
        str(mode != "disabled").lower()
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_PENDING_EVIDENCE_ENABLED",
        "true"
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_TIMEOUT_30S_ENABLED",
        "true"
    )

    permit = committed_nonfinal_payment

    if mode == "pending":
        observe_pending(
            db, checkout_customer.id,
            "welcome_gold_v1", TOKEN,
            nonfinal_google_payload(
                checkout_customer, "PENDING"
            )
        )
        db.commit()

    if mode == "already_used":
        db.add(WelcomeClientRetry(
            intent_id=permit["intent_id"],
            permit_id="00000000-0000-0000-0000-000000000001",
        ))
        db.commit()

    payload = checkout.LaunchTransitionPayload(
        tier="gold",
        permit_id=(
            "00000000-0000-0000-0000-000000000002"
            if mode == "wrong_permit"
            else permit["permit_id"]
        ),
        request_id=(
            "f" * 32
            if mode == "wrong_request"
            else permit["request_id"]
        ),
    )

    current = (
        NOW + timedelta(seconds=10)
        if mode == "early"
        else DELIVERED
    )

    if expected == 200:

        result = cancel_reported(
            db, checkout_customer.id,
            payload, current
        )

        assert result["repurchase_unlocked"] is True
        assert result["google_live_verified"] is False
        assert result["credited"] is False
        assert result["wallet_changed"] is False
        assert result["automatic_reissue"] is False

        assert db.get(
            WelcomeLaunchPermit,
            permit["intent_id"]
        ) is None

        assert db.get(
            WelcomeClientRetry,
            permit["intent_id"]
        ) is not None

        with pytest.raises(HTTPException):
            cancel_reported(
                db, checkout_customer.id,
                payload, current
            )

    else:

        with pytest.raises(HTTPException) as error:
            cancel_reported(
                db, checkout_customer.id,
                payload, current
            )

        assert error.value.status_code == expected

        assert db.get(
            WelcomeLaunchPermit,
            permit["intent_id"]
        ) is not None

    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50

    assert not db.scalars(
        select(CosmeticLease)
    ).all()


@pytest.mark.parametrize("enabled", [True, False])
@pytest.mark.parametrize("tier,try_price,azn_price", [
    ("bronze", 9999, 349),
    ("silver", 24999, 849),
    ("gold", 49999, 1699),
])
def test_international_v1_prices(
    db, monkeypatch, launch_ready,
    checkout_customer, enabled,
    tier, try_price, azn_price
):
    from backend.app.welcome_packages import offer_status

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_AZN_ENABLED",
        str(enabled).lower()
    )

    catalog = offer_status(checkout_customer, NOW)

    item = next(
        p for p in catalog["packages"]
        if p["id"] == tier
    )

    grant = checkout.reserve_launch(
        db, checkout_customer.id,
        tier, REQUEST_ID, NOW
    )

    assert item["currency"] == "TRY"
    assert item["price_kurus"] == try_price

    assert grant["currency"] == "TRY"
    assert grant["price_micros"] == try_price * 10000

    if enabled:
        assert item["azn_price_qepik"] == azn_price
        assert grant["azn_price_micros"] == azn_price * 10000
    else:
        assert "azn_price_qepik" not in item
        assert "azn_price_micros" not in grant

    assert grant["launch_allowed"] is False
    assert grant["credited"] is False
    assert checkout_customer.lidya == 100
    assert checkout_customer.lidya_gem == 50
