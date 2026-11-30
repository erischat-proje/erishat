"""Evidence-bound cancellation resolution."""

from datetime import datetime, timezone
from sqlalchemy import select

from .models import User
from .admin_models import AdminAuditLog
from .play_billing_models import PlayPurchaseRecord
from .welcome_purchase_models import (
    WelcomePurchase,
    WelcomeLaunchPermit,
    WelcomeLaunchAttempt,
    WelcomePlayReceipt,
)
from .welcome_cancellation import observe_cancelled
from .welcome_checkout import flag


def release_verified_cancellation(
    db, actor_id, user_id, product, token, data
):
    from .welcome_admin import require_da

    if not flag(
        "LIDYACHAT_WELCOME_CANCEL_RESOLUTION_ENABLED"
    ):
        return False

    actor = db.get(
        User, actor_id,
        populate_existing=True
    )

    if actor is None:
        return False

    require_da(db, actor)

    return _release_matched_cancellation(
        db, actor_id, user_id, product, token, data
    )


def release_automatic_cancellation(
    db, user_id, product, token, data
):
    if not flag(
        "LIDYACHAT_WELCOME_AUTO_CANCEL_ENABLED"
    ):
        return False

    return _release_matched_cancellation(
        db, None, user_id, product, token, data
    )


def _release_matched_cancellation(
    db, actor_id, user_id, product, token, data
):
    observe_cancelled(
        db, user_id, product, token, data
    )

    intent = db.scalar(
        select(WelcomePurchase)
        .where(
            WelcomePurchase.user_id == user_id,
            WelcomePurchase.product_id == product,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )

    if intent is None or intent.status != "prepared":
        return False

    permit = db.get(
        WelcomeLaunchPermit,
        intent.id,
        with_for_update=True,
        populate_existing=True,
    )

    if permit is None:
        return False

    expected = "welcome-attempt:" + permit.permit_id

    if data.get("obfuscatedExternalProfileId") != expected:
        return False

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
    ):
        return False

    other = db.scalar(
        select(WelcomeLaunchAttempt.permit_id)
        .where(
            WelcomeLaunchAttempt.intent_id == intent.id,
            WelcomeLaunchAttempt.state == "committed",
            WelcomeLaunchAttempt.permit_id != permit.permit_id,
        )
        .limit(1)
    )

    if other is not None:
        return False

    receipt = db.scalar(
        select(WelcomePlayReceipt.receipt_id)
        .where(
            WelcomePlayReceipt.intent_id == intent.id
        )
        .limit(1)
    )

    payment = db.scalar(
        select(PlayPurchaseRecord.id)
        .where(
            PlayPurchaseRecord.user_id == user_id,
            PlayPurchaseRecord.product_id == product,
        )
        .limit(1)
    )

    if receipt is not None or payment is not None:
        return False

    from .welcome_pending import has_unresolved_pending

    if has_unresolved_pending(db, user_id, product):
        return False

    attempt.state = "released"
    attempt.resolved_at = datetime.now(timezone.utc)

    if actor_id is not None:
        db.add(AdminAuditLog(
            admin_id=actor_id,
            action="welcome_cancel_lock_resolved",
            target_user_id=user_id,
            target_id=permit.permit_id,
            details="Matched Google cancellation",
        ))

    db.delete(permit)
    db.flush()

    return True
