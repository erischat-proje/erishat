"""Controlled retry after administrator review."""

import hashlib
import hmac
from datetime import datetime, timezone, timedelta
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select

from .models import User
from .admin_models import AdminAuditLog
from .play_billing_models import PlayPurchaseRecord
from .welcome_checkout import flag
from .welcome_cosmetics import utc
from .welcome_pending import has_unresolved_pending
from .welcome_purchase_models import (
    WelcomePurchase,
    WelcomeLaunchPermit,
    WelcomeLaunchAttempt,
    WelcomePlayReceipt,
)

ACTION = "welcome_unverified_retry_reviewed"


class RetryReviewPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    public_id: str = Field(
        min_length=1, max_length=32
    )

    tier: Literal["bronze", "silver", "gold"]

    review_key: str = Field(
        pattern=r"^[a-f0-9]{64}$"
    )

    google_console_reviewed: bool = Field(
        strict=True
    )

    duplicate_charge_risk_accepted: bool = Field(
        strict=True
    )


def enabled():
    return (
        flag("LIDYACHAT_WELCOME_REVIEWED_RETRY_ENABLED")
        and flag("LIDYACHAT_WELCOME_PENDING_EVIDENCE_ENABLED")
    )


def review_key(intent, permit):
    raw = (
        intent.id + ":" +
        permit.permit_id + ":" +
        permit.request_id
    )

    return hashlib.sha256(
        raw.encode("utf-8")
    ).hexdigest()


def reviewed_retry(db, actor, payload, now=None):
    from .welcome_admin import require_da

    try:
        require_da(db, actor)

        if not enabled():
            raise HTTPException(503, "Retry review disabled")

        if (
            payload.google_console_reviewed is not True
            or payload.duplicate_charge_risk_accepted is not True
        ):
            raise HTTPException(422, "Review confirmation required")

        now = utc(now or datetime.now(timezone.utc))

        owner = db.scalar(
            select(User)
            .where(User.public_id == payload.public_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )

        if owner is None or not owner.is_active:
            raise HTTPException(404, "Account unavailable")

        require_da(db, actor)

        intent = db.scalar(
            select(WelcomePurchase)
            .where(
                WelcomePurchase.user_id == owner.id,
                WelcomePurchase.tier == payload.tier,
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )

        if (
            intent is None
            or intent.status != "prepared"
            or intent.gender != owner.gender
            or utc(intent.offer_expires_at) <= now
        ):
            raise HTTPException(409, "Intent unavailable")

        permit = db.get(
            WelcomeLaunchPermit,
            intent.id,
            with_for_update=True,
            populate_existing=True,
        )

        if permit is None:
            raise HTTPException(409, "Permit unavailable")

        if not hmac.compare_digest(
            review_key(intent, permit),
            payload.review_key,
        ):
            raise HTTPException(409, "Review is stale")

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
            or now < utc(permit.expires_at)
            or now < utc(attempt.resolved_at)
                + timedelta(seconds=30)
        ):
            raise HTTPException(409, "Attempt not eligible")

        if has_unresolved_pending(
            db, owner.id, intent.product_id
        ):
            raise HTTPException(409, "Pending payment exists")

        receipt = db.scalar(
            select(WelcomePlayReceipt.receipt_id)
            .where(
                WelcomePlayReceipt.intent_id == intent.id
            ).limit(1)
        )

        payment = db.scalar(
            select(PlayPurchaseRecord.id)
            .where(
                PlayPurchaseRecord.user_id == owner.id,
                PlayPurchaseRecord.product_id == intent.product_id,
            ).limit(1)
        )

        if receipt is not None or payment is not None:
            raise HTTPException(409, "Payment evidence exists")

        other = db.scalar(
            select(WelcomeLaunchAttempt.permit_id)
            .where(
                WelcomeLaunchAttempt.intent_id == intent.id,
                WelcomeLaunchAttempt.state == "committed",
                WelcomeLaunchAttempt.permit_id != permit.permit_id,
            ).limit(1)
        )

        if other is not None:
            raise HTTPException(409, "Other committed attempt exists")

        previous = db.scalar(
            select(AdminAuditLog.id)
            .where(
                AdminAuditLog.action == ACTION,
                AdminAuditLog.target_id == intent.id,
            ).limit(1)
        )

        if previous is not None:
            raise HTTPException(409, "Retry review already used")

        db.add(AdminAuditLog(
            admin_id=actor.id,
            action=ACTION,
            target_user_id=owner.id,
            target_id=intent.id,
            details=(
                "Administrator reviewed Google Console; "
                "absence of payment not independently verified; "
                "attempt=" + permit.permit_id
            ),
        ))

        attempt.state = "released"
        attempt.resolved_at = now

        db.delete(permit)
        db.commit()

        return {
            "status": "reviewed_retry_released",
            "google_live_verified": False,
            "repurchase_unlocked": True,
            "wallet_changed": False,
            "credited": False,
            "automatic_reissue": False,
        }

    except Exception:
        db.rollback()
        raise
