"""RTDN orchestration; payment engine owns its independent transaction."""
import hashlib
import os

from sqlalchemy import select, text
from fastapi import HTTPException
from .welcome_cancellation import observe_cancelled

from . import welcome_fulfillment as fulfillment
from . import welcome_recovery as recovery
from .play_billing_models import PlayPurchaseRecord
from .welcome_payment_accounts import resolve_account
from .welcome_play_verifier import PRODUCTS, verify_nonfinal_payment
from .welcome_rtdn_auth import enabled
from .welcome_rtdn_events import begin_event, complete_event


class RTDNRetry(RuntimeError):
    pass


def handle_payment(db, event):
    if (
        not enabled()
        or os.getenv("LIDYACHAT_WELCOME_RECOVERY_ENABLED", "false").strip().lower() != "true"
        or os.getenv("LIDYACHAT_WELCOME_DELIVERY_ENABLED", "false").strip().lower() != "true"
        or not fulfillment._checkout_ready()
        or fulfillment.settings.google_play_test_mode
    ):
        raise RTDNRetry("Payment processing disabled")

    if event.kind not in ("purchase", "cancel") or event.product_id not in PRODUCTS:
        raise RTDNRetry("Invalid payment event")

    # Google, not the push body, identifies the account and current state.
    data = fulfillment.fetch_from_google(event.purchase_token)
    if not isinstance(data, dict) or "testPurchaseContext" in data:
        raise RTDNRetry("Invalid Google payment")
    items = data.get("productLineItem")
    if (not isinstance(items, list) or len(items) != 1
            or not isinstance(items[0], dict)
            or items[0].get("productId") != event.product_id):
        raise RTDNRetry("Product mismatch")

    user_id = resolve_account(db, data.get("obfuscatedExternalAccountId"))
    nonfinal = verify_nonfinal_payment(data, event.product_id, user_id)

    if nonfinal is not None:
        if nonfinal["status"] != "google_cancelled":

            from .welcome_checkout import flag

            if (
                nonfinal["status"] == "google_pending"
                and flag(
                    "LIDYACHAT_WELCOME_PENDING_EVIDENCE_ENABLED"
                )
            ):
                from .welcome_pending import observe_pending

                observe_pending(
                    db, user_id, event.product_id,
                    event.purchase_token, data,
                )

                db.commit()

            raise RTDNRetry("Payment not final")
        # No wallet or intent mutation on cancellation. Credited purchases
        # require the separate verified refund workflow, not an RTDN debit.
        fingerprint = hashlib.sha256(event.purchase_token.encode("utf-8")).hexdigest()
        record = db.scalar(select(PlayPurchaseRecord).where(
            PlayPurchaseRecord.token_sha256 == fingerprint
        ))
        if record is not None and (
            record.user_id != user_id or record.product_id != event.product_id
            or record.test_purchase or record.purchase_status == "credited"
        ):
            raise RTDNRetry("Cancellation requires reconciliation")
        try:
            observe_cancelled(
                db, user_id, event.product_id,
                event.purchase_token, data,
            )
            from .welcome_lock_resolution import (
                release_automatic_cancellation,
            )

            release_automatic_cancellation(
                db, user_id, event.product_id,
                event.purchase_token, data,
            )

            db.commit()
        except HTTPException:
            db.rollback()
            raise RTDNRetry(
                "Cancellation requires reconciliation"
            ) from None

        return "cancelled"

    if event.kind == "cancel":
        raise RTDNRetry("Cancellation not confirmed")

    # Recovery performs fresh Google verification, receipt/user/intent locks,
    # atomic credit, and consumption. It may commit multiple times.
    db.rollback()
    result = recovery.recover(db, user_id, event.product_id, event.purchase_token)
    if result.get("status") == "review_required":
        return "review_required"
    if (result.get("status") == "delivered"
            and (result.get("credited") or result.get("already_credited"))
            and result.get("consumption") == "completed"):
        return "delivered"
    # Includes consumption retry, pending state, and unexpected results.
    raise RTDNRetry("Payment processing incomplete")


def process_event(events, payments, event):
    """Use distinct sessions/connections; hold event lock across payment commits.

    A crash after a payment commit but before event commit is safe to retry:
    the existing receipt/intent idempotency remains authoritative.
    """
    if events is payments:
        raise RTDNRetry("Independent sessions required")
    try:
        # Persist identity even if the payment later fails. Reacquire the
        # lock because the registration commit releases it.
        begin_event(events, event)
        events.commit()
        if events.get_bind().dialect.name == "postgresql":
            events.execute(text("SET LOCAL lock_timeout = '5s'"))
        if begin_event(events, event) == "completed":
            events.commit()
            return "duplicate"
        if event.kind in ("test", "unhandled"):
            outcome = "ignored"
        elif event.kind in ("purchase", "cancel"):
            outcome = handle_payment(payments, event)
        else:
            raise RTDNRetry("Unknown event")
        complete_event(events, event)
        events.commit()
        return outcome
    except Exception:
        events.rollback()
        raise
    finally:
        payments.rollback()
