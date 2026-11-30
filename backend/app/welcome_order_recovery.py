"""DA-only, Google-authoritative order recovery."""

import json
from urllib.parse import quote

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from google.auth.transport.requests import AuthorizedSession
from google.oauth2 import service_account

from . import welcome_recovery
from . import welcome_fulfillment
from .play_billing import settings, SCOPE
from .welcome_checkout import flag
from .welcome_payment_accounts import resolve_account
from .welcome_play_verifier import PRODUCTS
from .welcome_purchase_models import WelcomePurchase
from .admin_models import AdminAuditLog
from .models import User


class OrderRecoveryPayload(BaseModel):

    model_config = ConfigDict(extra="forbid")

    release_cancellation: bool = Field(
        default=False, strict=True
    )

    order_id: str = Field(
        pattern=r"^GPA\.[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{5}$",
        min_length=24,
        max_length=32,
    )


def fetch_order(order_id):

    raw = json.loads(
        settings.google_play_service_account_json
    )

    if raw.get("type") != "service_account":
        raise ValueError("Invalid credentials")

    credentials = (
        service_account.Credentials
        .from_service_account_info(
            raw, scopes=[SCOPE]
        )
    )

    url = (
        "https://androidpublisher.googleapis.com"
        "/androidpublisher/v3/applications/"
        + quote(
            settings.google_play_package_name,
            safe=""
        )
        + "/orders/"
        + quote(order_id, safe="")
    )

    with AuthorizedSession(credentials) as session:

        response = session.get(url, timeout=12)

        if response.status_code != 200:
            raise RuntimeError("Order lookup failed")

        return response.json()


def recover_order(db, actor, payload):

    from .welcome_admin import require_da

    require_da(db, actor)

    if not flag(
        "LIDYACHAT_WELCOME_ORDER_RECOVERY_ENABLED"
    ):
        raise HTTPException(
            503, "Order recovery disabled"
        )

    if (
        payload.release_cancellation
        and not flag(
            "LIDYACHAT_WELCOME_CANCEL_RESOLUTION_ENABLED"
        )
    ):
        raise HTTPException(
            503, "Cancellation resolution disabled"
        )

    actor_id = actor.id
    order_id = payload.order_id

    db.rollback()

    try:

        order = fetch_order(order_id)

        if (
            not isinstance(order, dict)
            or order.get("orderId") != order_id
        ):
            raise ValueError("Order mismatch")

        order_state = order.get("state")

        expected_states = {
            "PROCESSED": "PURCHASED",
            "PENDING": "PENDING",
            "CANCELED": "CANCELLED",
        }

        if (
            payload.release_cancellation
            and order_state != "CANCELED"
        ):
            raise ValueError("Cancellation required")

        if order_state not in expected_states:
            raise ValueError("Order requires review")

        history = order.get("orderHistory", {})

        if not isinstance(history, dict):
            raise ValueError("Invalid order history")

        if (
            history.get("refundEvent")
            or history.get("partialRefundEvents")
        ):
            raise ValueError("Refund review required")

        token = order.get("purchaseToken")

        if (
            not isinstance(token, str)
            or not 8 <= len(token) <= 4096
        ):
            raise ValueError("Invalid token")

        data = welcome_fulfillment.fetch_from_google(
            token
        )

        if (
            not isinstance(data, dict)
            or data.get("orderId") != order_id
            or "testPurchaseContext" in data
        ):
            raise ValueError("Receipt mismatch")

        context = data.get("purchaseStateContext")

        if (
            not isinstance(context, dict)
            or context.get("purchaseState")
                != expected_states[order_state]
        ):
            raise ValueError("Payment state mismatch")

        items = data.get("productLineItem")

        if (
            not isinstance(items, list)
            or len(items) != 1
            or not isinstance(items[0], dict)
        ):
            raise ValueError("Invalid product")

        product = items[0].get("productId")

        if (
            not isinstance(product, str)
            or product not in PRODUCTS
        ):
            raise ValueError("Unknown product")

        order_items = order.get("lineItems")

        if (
            not isinstance(order_items, list)
            or len(order_items) != 1
            or not isinstance(order_items[0], dict)
            or order_items[0].get("productId") != product
        ):
            raise ValueError("Order product mismatch")

    except ValueError:
        raise HTTPException(
            422, "Google order mismatch"
        ) from None

    except Exception:
        raise HTTPException(
            503, "Google order verification unavailable"
        ) from None

    try:

        current_actor = db.get(
            User, actor_id,
            populate_existing=True
        )

        if current_actor is None:
            raise HTTPException(
                403, "Invalid administrator"
            )

        require_da(db, current_actor)

        owner_id = resolve_account(
            db,
            data.get("obfuscatedExternalAccountId")
        )

        intent = db.scalar(
            select(WelcomePurchase).where(
                WelcomePurchase.user_id == owner_id,
                WelcomePurchase.product_id == product
            )
        )

        if intent is None:
            raise HTTPException(
                404, "Purchase intent missing"
            )

        db.add(AdminAuditLog(
            admin_id=actor_id,
            action="welcome_order_recovery_requested",
            target_user_id=owner_id,
            target_id=intent.id,
            details="Google order and account matched",
        ))

        db.commit()

        result = welcome_recovery.recover(
            db,
            owner_id,
            product,
            token
        )

        unlocked = False

        if (
            payload.release_cancellation
            and result["status"] == "google_cancelled"
        ):
            from .welcome_lock_resolution import (
                release_verified_cancellation,
            )

            unlocked = release_verified_cancellation(
                db, actor_id, owner_id,
                product, token, data,
            )

            db.commit()

        return {
            "status": result["status"],
            "product_id": product,
            "credited": (
                result.get("credited") is True
            ),
            "already_credited": (
                result.get("already_credited") is True
            ),
            "google_order_matched": True,
            "automatic_reissue": False,
            "repurchase_unlocked": unlocked,
        }

    except HTTPException as error:

        db.rollback()

        raise HTTPException(
            error.status_code,
            "Order recovery not completed"
        ) from None

    except Exception:

        db.rollback()

        raise HTTPException(
            503, "Order recovery unavailable"
        ) from None
