"""Record verified pending payment evidence without unlocking payments."""
import hashlib

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from .models import User
from .play_billing_models import PlayPurchaseRecord
from .welcome_purchase_models import WelcomePendingObservation
from .welcome_play_verifier import verify_nonfinal_payment


def observe_pending(db, user_id, product_id, token, google_data):
    """Internal only. Caller owns transaction and Google verification."""

    if not isinstance(token, str) or not 8 <= len(token) <= 4096:
        raise HTTPException(422, "Invalid purchase token")

    verdict = verify_nonfinal_payment(
        google_data, product_id, user_id
    )

    if verdict is None or verdict["status"] != "google_pending":
        raise ValueError("Pending payment not verified")

    user = db.scalar(
        select(User)
        .where(User.id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )

    if user is None or not user.is_active:
        raise HTTPException(403, "Invalid account")

    digest = hashlib.sha256(
        token.encode("utf-8")
    ).hexdigest()

    record = db.scalar(
        select(PlayPurchaseRecord)
        .where(PlayPurchaseRecord.token_sha256 == digest)
        .execution_options(populate_existing=True)
    )

    if record is not None and (
        record.user_id != user_id
        or record.product_id != product_id
        or record.test_purchase
        or record.purchase_status == "credited"
    ):
        raise HTTPException(409, "Pending payment conflict")

    table = WelcomePendingObservation.__table__
    dialect = db.get_bind().dialect.name

    if dialect == "postgresql":
        insert = pg_insert
    elif dialect == "sqlite":
        insert = sqlite_insert
    else:
        raise RuntimeError("Unsupported pending payment database")

    db.execute(
        insert(table).values(
            token_sha256=digest,
            user_id=user_id,
            product_id=product_id,
        ).on_conflict_do_nothing(
            index_elements=[table.c.token_sha256]
        )
    )

    observation = db.get(
        WelcomePendingObservation,
        digest,
        populate_existing=True,
    )

    if (
        observation is None
        or observation.user_id != user_id
        or observation.product_id != product_id
    ):
        raise HTTPException(409, "Pending payment evidence conflict")

    return observation



def has_unresolved_pending(db, user_id, product_id):
    from .welcome_checkout import flag
    from .welcome_purchase_models import (
        WelcomeCancellationObservation,
    )

    if not flag(
        "LIDYACHAT_WELCOME_PENDING_EVIDENCE_ENABLED"
    ):
        return False

    pending = WelcomePendingObservation
    cancelled = WelcomeCancellationObservation

    return db.scalar(
        select(pending.token_sha256)
        .where(
            pending.user_id == user_id,
            pending.product_id == product_id,
            ~select(cancelled.token_sha256)
            .where(
                cancelled.token_sha256 ==
                    pending.token_sha256,
                cancelled.user_id == pending.user_id,
                cancelled.product_id == pending.product_id,
            ).exists(),
        ).limit(1)
    ) is not None
