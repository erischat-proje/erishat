"""Explicit, non-economic Google Play license-test pilot. Default deny."""
import hashlib
import os
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from fastapi import HTTPException
from sqlalchemy import select

from .welcome_cosmetics import rewards_for, utc
from .welcome_purchase_models import (
    WelcomePurchase, WelcomePlayReceipt, WelcomeLaunchPermit, WelcomeLaunchAttempt,
)
from .play_billing_models import PlayPurchaseRecord
from .play_refund_models import PlayRefundCase

STATE = "pilot_test_verified"
PENDING = "pilot_test_pending_consume"


def enabled():
    return os.getenv("LIDYACHAT_WELCOME_LICENSE_TEST_ENABLED", "false").strip().lower() == "true"


def allowed(user):
    # Both identifiers must match one explicitly configured account.
    uid = os.getenv("LIDYACHAT_WELCOME_LICENSE_TEST_USER_ID", "").strip()
    pid = os.getenv("LIDYACHAT_WELCOME_LICENSE_TEST_PUBLIC_ID", "").strip()
    return bool(enabled() and uid and pid and user is not None
                and user.is_active and str(user.id) == uid
                and str(user.public_id) == pid)


def verified_rows(db, user):
    return db.execute(select(WelcomePurchase, PlayPurchaseRecord)
        .join(WelcomePlayReceipt, WelcomePlayReceipt.intent_id == WelcomePurchase.id)
        .join(PlayPurchaseRecord, PlayPurchaseRecord.id == WelcomePlayReceipt.receipt_id)
        .where(WelcomePurchase.user_id == user.id,
               WelcomePurchase.gender == user.gender,
               WelcomePurchase.status == STATE,
               WelcomePlayReceipt.disposition == "verified",
               PlayPurchaseRecord.user_id == user.id,
               PlayPurchaseRecord.product_id == WelcomePurchase.product_id,
               PlayPurchaseRecord.google_order_id == WelcomePlayReceipt.google_order_id,
               PlayPurchaseRecord.test_purchase.is_(True),
               PlayPurchaseRecord.purchase_status == STATE,
               ~select(PlayRefundCase.id).where(PlayRefundCase.receipt_id == PlayPurchaseRecord.id).exists())).all()


def preview_leases(db, user, now):
    # No real lease, wallet, or ledger row is created. A short-lived preview
    # exists only while both the test and appearance pilots remain enabled.
    from .admin_models import AdminRole
    from .dealer_routes import DealerInventory
    if not allowed(user):
        return []
    if db.get(AdminRole, user.id, populate_existing=True) is not None:
        return []
    dealer = db.get(DealerInventory, user.id, populate_existing=True)
    if dealer is not None and dealer.active:
        return []
    result = []
    for intent, record in verified_rows(db, user):
        expires = utc(record.created_at) + timedelta(hours=24)
        if expires <= utc(now):
            continue
        for item in rewards_for(intent.gender, intent.tier):
            result.append(SimpleNamespace(user_id=user.id, cosmetic_type=item["type"],
                asset_key=item["asset_key"], expires_at=expires))
    return result


def recover(db, user_id, product_id, token, now, fetch, consume):
    # Called only after existing recovery flags and token/product validation.
    from .welcome_checkout import require_customer, launch_enabled
    from .welcome_play_verifier import verify_welcome_receipt, verify_nonfinal_payment
    from .welcome_receipt_service import capture_verified_receipt
    from .play_billing import verify_credited_payload, _account_hash
    try:
        user = require_customer(db, user_id)
        if not allowed(user) or not launch_enabled(user):
            raise HTTPException(403, "License test unavailable")
        db.rollback()
        try:
            data = fetch(token)
        except Exception:
            raise HTTPException(503, "Google verification unavailable") from None
        if not isinstance(data, dict) or not isinstance(data.get("testPurchaseContext"), dict):
            raise HTTPException(409, "License-test receipt required; no credit issued")
        user = require_customer(db, user_id)
        if not allowed(user) or not launch_enabled(user):
            raise HTTPException(403, "License test unavailable")
        intent = db.scalar(select(WelcomePurchase).where(
            WelcomePurchase.user_id == user_id, WelcomePurchase.product_id == product_id
        ).with_for_update().execution_options(populate_existing=True))
        if intent is None or intent.gender != user.gender:
            raise HTTPException(409, "Test intent mismatch")
        permit = db.get(WelcomeLaunchPermit, intent.id)
        attempt = db.get(WelcomeLaunchAttempt, permit.permit_id) if permit else None
        if (not attempt or attempt.state != "committed" or attempt.intent_id != intent.id
                or attempt.request_id != permit.request_id or attempt.resolved_at is None):
            raise HTTPException(409, "Committed launch required")
        nonfinal = verify_nonfinal_payment({k:v for k,v in data.items() if k != "testPurchaseContext"}, product_id, user_id)
        if nonfinal is not None:
            db.rollback()
            return nonfinal
        fingerprint = hashlib.sha256(token.encode()).hexdigest()
        record = db.scalar(select(PlayPurchaseRecord).where(PlayPurchaseRecord.token_sha256 == fingerprint))
        repeat = record is not None
        consumed = False
        if repeat:
            link = db.get(WelcomePlayReceipt, record.id)
            if (record.user_id != user_id or record.product_id != product_id or not record.test_purchase
                    or record.purchase_status not in (PENDING, STATE) or intent.status != record.purchase_status or link is None
                    or link.intent_id != intent.id or link.disposition != "verified"
                    or link.google_order_id != record.google_order_id):
                raise HTTPException(409, "Test receipt conflict")
            if db.scalar(select(PlayRefundCase.id).where(PlayRefundCase.receipt_id == record.id)) is not None:
                raise HTTPException(409, "Refund recorded")
            consumed = verify_credited_payload(data, product_id, _account_hash(user_id), record.google_order_id, True)
        else:
            verdict = verify_welcome_receipt(data, intent, user_id, test_mode=True)
            completed = datetime.fromisoformat(verdict["completion_time"])
            if (verdict["requires_review"] or completed > utc(now or datetime.now(timezone.utc))
                    or completed < utc(attempt.resolved_at)):
                raise HTTPException(409, "Test payment requires review")
            link = capture_verified_receipt(db, user_id, intent.id, token, data, test_mode=True)
            if link.disposition != "verified":
                raise HTTPException(409, "Test receipt requires review")
            record = db.get(PlayPurchaseRecord, link.receipt_id)
            record.purchase_status = PENDING
            intent.status = PENDING
        rid, iid = record.id, intent.id
        result = {"status": STATE, "receipt_id": rid, "credited": False,
                  "already_credited": False, "wallet_changed": False,
                  "test_purchase": True, "test_lidya": intent.lidya,
                  "test_cosmetics": len(rewards_for(intent.gender, intent.tier)),
                  "consumption": "completed"}
        db.commit()
        if not consumed:
            try:
                consume(product_id, token)
            except Exception:
                result["consumption"] = "retry_required"
                result["status"] = PENDING
                return result
        # Publish the preview only after Google confirmed consumption.
        # If interrupted, a repeat verifies Google's consumed state first.
        user = require_customer(db, user_id)
        if not allowed(user) or not launch_enabled(user):
            raise HTTPException(403, "License test unavailable")
        record = db.get(PlayPurchaseRecord, rid, populate_existing=True)
        intent = db.get(WelcomePurchase, iid, populate_existing=True)
        if (record is None or intent is None or not record.test_purchase
                or record.user_id != user_id or intent.user_id != user_id
                or record.purchase_status not in (PENDING, STATE)
                or intent.status != record.purchase_status):
            raise HTTPException(409, "Test receipt conflict")
        if db.scalar(select(PlayRefundCase.id).where(PlayRefundCase.receipt_id == rid)) is not None:
            raise HTTPException(409, "Refund recorded")
        record.purchase_status = STATE
        intent.status = STATE
        db.commit()
        return result
    except (ValueError, TypeError, AttributeError):
        db.rollback()
        raise HTTPException(422, "Invalid Google test receipt") from None
    except Exception:
        db.rollback()
        raise
