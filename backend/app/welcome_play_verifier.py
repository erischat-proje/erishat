"""Welcome Play receipt verification. No money or balance writes."""
from datetime import datetime

from .play_billing import verify_payload, _account_hash
from .welcome_packages import PACKAGES, utc

PRODUCTS = {
    p["product_id"]: p for p in PACKAGES
}


def verify_welcome_receipt(
    data, intent, user_id, *, test_mode=False
):
    if intent.user_id != user_id:
        raise ValueError("Account mismatch")

    if intent.status not in ("prepared", "verified", "review", "credited"):
        raise ValueError("Invalid intent status")

    package = PRODUCTS.get(intent.product_id)

    if not package:
        raise ValueError("Unknown welcome product")

    if (
        intent.tier != package["id"]
        or intent.lidya != package["lidya"]
        or intent.price_kurus != package["price_kurus"]
        or intent.duration_days != package["duration_days"]
        or intent.gender not in ("male", "female")
    ):
        raise ValueError("Invalid package snapshot")

    if isinstance(data, dict) and "testPurchaseContext" in data and not isinstance(data["testPurchaseContext"], dict):
        raise ValueError("Invalid test context")

    verdict = verify_payload(
        data,
        intent.product_id,
        _account_hash(user_id),
    )

    if verdict["test_purchase"] != test_mode:
        raise ValueError("Payment mode mismatch")

    details = data["productLineItem"][0]["productOfferDetails"]

    if details.get("offerId") not in (None, ""):
        raise ValueError("Unexpected promotional offer")

    try:
        completed = datetime.fromisoformat(
            data["purchaseCompletionTime"].replace("Z", "+00:00")
        )

        if completed.tzinfo is None:
            raise ValueError("Missing timezone")

        completed = utc(completed)

    except (ValueError, TypeError, AttributeError):
        raise ValueError("Invalid completion time") from None

    created = utc(intent.created_at)
    expires = utc(intent.offer_expires_at)

    if created >= expires:
        raise ValueError("Invalid intent window")

    if completed < created:
        raise ValueError("Payment predates purchase intent")

    return {
        **verdict,
        "intent_id": intent.id,
        "user_id": user_id,
        "tier": intent.tier,
        "gender": intent.gender,
        "lidya": intent.lidya,
        "duration_days": intent.duration_days,
        "completion_time": completed.isoformat(),
        "requires_review": (
            completed >= expires
            or verdict["acknowledged"]
        ),
        "credited": False,
        "delivery_enabled": False,
    }


def verify_nonfinal_payment(data, product_id, user_id):
    """Verify Google payment state without granting rewards."""

    if product_id not in PRODUCTS:
        raise ValueError("Unknown welcome product")

    if not isinstance(data, dict):
        raise ValueError("Invalid Google response")

    context = data.get("purchaseStateContext")

    if not isinstance(context, dict):
        raise ValueError("Missing purchase state")

    state = context.get("purchaseState")

    if state == "PURCHASED":
        # Existing full receipt verification remains mandatory.
        return None

    if state not in ("PENDING", "CANCELLED"):
        raise ValueError("Unknown purchase state")

    if "testPurchaseContext" in data:
        raise ValueError("Test payment rejected")

    items = data.get("productLineItem")

    if (
        not isinstance(items, list)
        or len(items) != 1
        or not isinstance(items[0], dict)
        or items[0].get("productId") != product_id
    ):
        raise ValueError("Product mismatch")

    if data.get("obfuscatedExternalAccountId") != _account_hash(user_id):
        raise ValueError("Account mismatch")

    return {
        "status": (
            "google_pending"
            if state == "PENDING"
            else "google_cancelled"
        ),
        "product_id": product_id,
        "google_live_verified": True,
        "credited": False,
        "already_credited": False,
        "wallet_changed": False,
        "consumption": "not_attempted",
        "automatic_reissue": False,
        "repurchase_blocked": True,
    }
