"""Exclusive welcome inventory. Read-only projection."""
from datetime import datetime, timezone
from sqlalchemy import select

from .cosmetic_leases import CosmeticLease
from .welcome_cosmetics import (
    entitlement_valid, find_reward,
)
from .welcome_purchase_models import (
    WelcomePurchase, WelcomePlayReceipt,
)
from .play_billing_models import PlayPurchaseRecord
from .play_refund_models import PlayRefundCase


def is_welcome_key(key):
    return isinstance(key, str) and key.startswith("welcome_")


def _package_inventory(db, user, now=None):
    now = now or datetime.now(timezone.utc)

    if not user.is_active:
        return []

    leases = db.scalars(
        select(CosmeticLease).where(
            CosmeticLease.user_id == user.id
        )
    ).all()

    leases = [
        lease for lease in leases
        if is_welcome_key(lease.asset_key)
        and entitlement_valid(user, lease, now)
    ]

    from .welcome_appearance import pilot_allowed, selected_key, paid_package_allowed
    from .welcome_pilot_test import preview_leases
    previews = preview_leases(db, user, now) if pilot_allowed(user) else []
    if not leases and not previews:
        return []

    purchases = db.execute(
        select(WelcomePurchase, PlayPurchaseRecord)
        .join(
            WelcomePlayReceipt,
            WelcomePlayReceipt.intent_id == WelcomePurchase.id,
        )
        .join(
            PlayPurchaseRecord,
            PlayPurchaseRecord.id == WelcomePlayReceipt.receipt_id,
        )
        .where(
            WelcomePurchase.user_id == user.id,
            WelcomePurchase.gender == user.gender,
            WelcomePurchase.status == "credited",
            WelcomePlayReceipt.disposition == "verified",
            PlayPurchaseRecord.user_id == user.id,
            PlayPurchaseRecord.product_id == WelcomePurchase.product_id,
            PlayPurchaseRecord.purchase_status == "credited",
            PlayPurchaseRecord.test_purchase.is_(False),
            PlayPurchaseRecord.google_order_id == WelcomePlayReceipt.google_order_id,
            ~select(PlayRefundCase.id).where(
                PlayRefundCase.receipt_id == PlayPurchaseRecord.id
            ).exists(),
        )
    ).all()

    paid_tiers = {purchase.tier for purchase, _ in purchases}

    # Imported here to avoid an import cycle with the selection service.
    activation = pilot_allowed(user)
    result = []

    for lease in leases + previews:
        is_preview = any(lease is preview for preview in previews)
        item = find_reward(
            lease.asset_key, lease.cosmetic_type
        )

        if not item or (not is_preview and item["tier"] not in paid_tiers):
            continue

        if not entitlement_valid(user, lease, now):
            continue

        if is_preview and any(x["asset_key"] == lease.asset_key for x in result):
            continue

        expires = lease.expires_at

        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)

        can_activate = activation or (not is_preview and paid_package_allowed(user))
        if can_activate and item["type"] == "frame":
            from fastapi import HTTPException
            from .dealer_routes import require_role_cosmetics_unlocked
            try:
                require_role_cosmetics_unlocked(db, user.id)
            except HTTPException as exc:
                if exc.status_code != 403:
                    raise
                can_activate = False

        result.append({
            "type": item["type"],
            "asset_key": item["asset_key"],
            "asset": item["preview_asset"],
            "equip_key": item["asset_key"],
            "name": item["name"] + (" (Test)" if is_preview else ""),
            "source": "welcome_package",
            "tier": item["tier"],
            "level": 0,
            "expires_at": expires.isoformat(),
            "expired": False,
            "equipped": bool(can_activate and selected_key(db, user, item["type"]) == item["asset_key"]),
            "locked": not can_activate,
            "compatible": True,
            "activation_enabled": can_activate,
        })

    return result


def inventory(db, user, now=None):
    # Wheel grants use independent records, never paid receipts or paid leases.
    from .welcome_wheel import items
    package = _package_inventory(db, user, now)
    result = {item["asset_key"]: item for item in package}
    for item in items(db, user, now):
        previous = result.get(item["asset_key"])
        if previous is None or (item["activation_enabled"] and (
            not previous["activation_enabled"] or
            datetime.fromisoformat(item["expires_at"]) > datetime.fromisoformat(previous["expires_at"])
        )):
            result[item["asset_key"]] = item
    # Permanent ownership overrides temporary ownership.
    from .welcome_wheel_paid import permanent_items

    for item in permanent_items(db, user, now):
        result[item["asset_key"]] = item

    return list(result.values())
