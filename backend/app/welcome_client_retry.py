"""Bounded retry; client cancellation is not Google verification."""

from datetime import datetime, timezone, timedelta

from fastapi import HTTPException
from sqlalchemy import select

from .welcome_checkout import flag, require_customer
from .welcome_cosmetics import utc
from .welcome_pending import has_unresolved_pending
from .play_billing_models import PlayPurchaseRecord

from .welcome_purchase_models import (
    WelcomePurchase,
    WelcomeLaunchPermit,
    WelcomeLaunchAttempt,
    WelcomePlayReceipt,
    WelcomeClientRetry,
)


def cancel_reported(db, user_id, payload, now=None):

    try:

        if not all(flag(name) for name in (
            "LIDYACHAT_WELCOME_CLIENT_RETRY_ENABLED",
            "LIDYACHAT_WELCOME_PENDING_EVIDENCE_ENABLED",
            "LIDYACHAT_WELCOME_TIMEOUT_30S_ENABLED",
        )):
            raise HTTPException(503, "Retry disabled")

        user = require_customer(db, user_id)

        current = utc(now or datetime.now(timezone.utc))

        intent = db.scalar(
            select(WelcomePurchase)
            .where(
                WelcomePurchase.user_id == user.id,
                WelcomePurchase.tier == payload.tier,
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )

        if (
            intent is None
            or intent.status != "prepared"
            or intent.gender != user.gender
            or utc(intent.offer_expires_at) <= current
        ):
            raise HTTPException(409, "Intent unavailable")

        permit = db.get(
            WelcomeLaunchPermit,
            intent.id,
            with_for_update=True,
            populate_existing=True,
        )

        if (
            permit is None
            or permit.permit_id != payload.permit_id
            or permit.request_id != payload.request_id
        ):
            raise HTTPException(409, "Attempt mismatch")

        attempt = db.get(
            WelcomeLaunchAttempt,
            permit.permit_id,
            with_for_update=True,
            populate_existing=True,
        )

        if (
            attempt is None
            or attempt.state != "committed"
            or attempt.intent_id != intent.id
            or attempt.request_id != permit.request_id
            or attempt.resolved_at is None
            or current < utc(permit.expires_at)
            or current < utc(attempt.resolved_at)
                + timedelta(seconds=30)
        ):
            raise HTTPException(409, "Attempt unavailable")

        if db.get(WelcomeClientRetry, intent.id):
            raise HTTPException(409, "Retry limit reached")

        if has_unresolved_pending(
            db, user.id, intent.product_id
        ):
            raise HTTPException(409, "Pending payment")

        receipt = db.scalar(
            select(WelcomePlayReceipt.receipt_id)
            .where(
                WelcomePlayReceipt.intent_id == intent.id
            ).limit(1)
        )

        payment = db.scalar(
            select(PlayPurchaseRecord.id)
            .where(
                PlayPurchaseRecord.user_id == user.id,
                PlayPurchaseRecord.product_id == intent.product_id,
            ).limit(1)
        )

        other = db.scalar(
            select(WelcomeLaunchAttempt.permit_id)
            .where(
                WelcomeLaunchAttempt.intent_id == intent.id,
                WelcomeLaunchAttempt.state == "committed",
                WelcomeLaunchAttempt.permit_id != permit.permit_id,
            ).limit(1)
        )

        if any(x is not None for x in (
            receipt, payment, other
        )):
            raise HTTPException(409, "Payment review required")

        db.add(WelcomeClientRetry(
            intent_id=intent.id,
            permit_id=permit.permit_id,
        ))

        attempt.state = "released"
        attempt.resolved_at = current

        db.delete(permit)
        db.commit()

        return {
            "status": "client_retry_released",
            "permit_id": payload.permit_id,
            "request_id": payload.request_id,
            "google_live_verified": False,
            "repurchase_unlocked": True,
            "credited": False,
            "wallet_changed": False,
            "automatic_reissue": False,
        }

    except Exception:
        db.rollback()
        raise
