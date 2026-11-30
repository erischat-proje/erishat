"""Read-only welcome payment reconciliation status."""

from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import select

from .welcome_cosmetics import utc
from .welcome_purchase_models import (
    WelcomePurchase,
    WelcomeLaunchPermit,
    WelcomeLaunchAttempt,
    WelcomePlayReceipt,
)
from .play_billing_models import PlayPurchaseRecord
from .play_refund_models import PlayRefundCase


TIERS = ("bronze", "silver", "gold")



def authorization_stage(permit, attempt):

    if permit is None:
        return "none"

    if attempt is None:
        return "legacy_unknown"

    if (
        attempt.permit_id != permit.permit_id
        or attempt.intent_id != permit.intent_id
        or attempt.request_id != permit.request_id
    ):
        return "invalid"

    if attempt.state in ("reserved", "committed"):
        return attempt.state

    return "invalid"


def reconciliation_state(db, intent, status):
    """Read-only payment evidence classification."""

    from .welcome_purchase_models import (
        WelcomeCancellationObservation,
    )
    from .play_billing_models import PlayPurchaseRecord
    from sqlalchemy import select

    if status != "payment_unknown":
        return "not_required"

    payment = db.scalar(
        select(PlayPurchaseRecord.id)
        .where(
            PlayPurchaseRecord.user_id == intent.user_id,
            PlayPurchaseRecord.product_id == intent.product_id,
        )
        .limit(1)
    )

    if payment is not None:
        return "receipt_link_missing"

    cancellation = db.scalar(
        select(WelcomeCancellationObservation.token_sha256)
        .where(
            WelcomeCancellationObservation.user_id == intent.user_id,
            WelcomeCancellationObservation.product_id == intent.product_id,
        )
        .limit(1)
    )

    if cancellation is not None:
        return "unmatched_cancellation_evidence"

    return "missing_payment_evidence"


def payment_status(db, user, now=None):

    if not user.is_active:
        raise HTTPException(403, "Hesap uygun degil")

    now = utc(now or datetime.now(timezone.utc))

    rows = db.execute(
        select(
            WelcomePurchase,
            WelcomeLaunchPermit,
            WelcomeLaunchAttempt,
            WelcomePlayReceipt,
            PlayPurchaseRecord,
            PlayRefundCase,
        )
        .outerjoin(
            WelcomeLaunchPermit,
            WelcomeLaunchPermit.intent_id ==
            WelcomePurchase.id,
        )
        .outerjoin(
            WelcomeLaunchAttempt,
            WelcomeLaunchAttempt.permit_id ==
            WelcomeLaunchPermit.permit_id,
        )
        .outerjoin(
            WelcomePlayReceipt,
            WelcomePlayReceipt.intent_id ==
            WelcomePurchase.id,
        )
        .outerjoin(
            PlayPurchaseRecord,
            PlayPurchaseRecord.id ==
            WelcomePlayReceipt.receipt_id,
        )
        .outerjoin(
            PlayRefundCase,
            PlayRefundCase.receipt_id ==
            PlayPurchaseRecord.id,
        )
        .where(
            WelcomePurchase.user_id == user.id
        )
    ).all()

    grouped = {tier: [] for tier in TIERS}

    for row in rows:
        grouped[row[0].tier].append(row)

    items = []

    for tier in TIERS:

        entries = grouped[tier]

        state = "not_started"
        expires = None
        blocked = False
        stage = "none"

        if entries:

            intent, permit, attempt, _, _, _ = entries[0]

            stage = authorization_stage(
                permit, attempt
            )

            blocked = True

            if permit is not None:
                expires = utc(permit.expires_at)

            states = set()

            for _, _, _, link, receipt, refund in entries:

                if link is None:
                    continue

                if (
                    receipt is None
                    or receipt.user_id != user.id
                    or receipt.product_id != intent.product_id
                    or receipt.google_order_id != link.google_order_id
                ):
                    states.add("review_required")
                    continue

                if receipt.test_purchase and not (
                    receipt.purchase_status in ("pilot_test_verified", "pilot_test_pending_consume")
                    and intent.status == receipt.purchase_status
                    and link.disposition == "verified"
                ):
                    states.add("review_required")
                    continue

                if refund is not None:

                    if (
                        refund.user_id != user.id
                        or refund.product_id != intent.product_id
                    ):
                        states.add("review_required")
                    else:
                        states.add("refund_recorded")

                elif receipt.test_purchase:
                    if (receipt.purchase_status in ("pilot_test_verified", "pilot_test_pending_consume")
                        and intent.status == receipt.purchase_status
                        and link.disposition == "verified"):
                        states.add(receipt.purchase_status)
                    else:
                        states.add("review_required")

                elif link.disposition == "review":
                    states.add("review_required")

                elif (
                    receipt.purchase_status == "credited"
                    and intent.status == "credited"
                    and link.disposition == "verified"
                ):
                    states.add("delivered")

                elif (
                    receipt.purchase_status == "verified_no_credit"
                    and link.disposition == "verified"
                ):
                    states.add("delivery_pending")

                else:
                    states.add("review_required")

            if states:

                for candidate in (
                    "review_required",
                    "delivery_pending",
                    "delivered",
                    "pilot_test_pending_consume",
                    "pilot_test_verified",
                    "refund_recorded",
                ):
                    if candidate in states:
                        state = candidate
                        break

            elif intent.status != "prepared":
                state = "review_required"

            elif permit is None:
                state = "prepared"
                blocked = False

            elif stage == "reserved" and expires > now:
                state = "authorization_reserved"

            elif stage == "reserved":
                from .welcome_checkout import expired_reservation_reusable

                if expired_reservation_reusable(
                    db, intent, permit, now
                ):
                    state = "reservation_expired"
                    blocked = False
                else:
                    state = "payment_unknown"

            else:
                state = "payment_unknown"

        items.append({
            "tier": tier,
            "product_id": f"welcome_{tier}_v1",
            "status": state,
            "repurchase_blocked": blocked,
            "reconciliation": (
                reconciliation_state(db, intent, state)
                if entries else "not_required"
            ),
            "authorization_stage": stage,
            "authorization_expires_at": (
                expires.isoformat()
                if expires else None
            ),
        })

    return {
        "items": items,
        "read_only": True,
        "google_live_verified": False,
        "wallet_changed": False,
        "automatic_reissue": False,
    }
