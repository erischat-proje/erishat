"""Internal welcome appearance selection and expiry enforcement."""
import os
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import select

from .models import User
from .platform_models import VipStatus
from .welcome_inventory import inventory, is_welcome_key
from .welcome_cosmetics import find_reward as find_package_reward
from .welcome_wheel_rewards import find_reward as find_wheel_reward
from .db import get_db
from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from typing import Literal
from . import staff_identity


COLUMNS = {
    "frame": "frame_asset",
    "bubble": "bubble_asset",
    "profile": "profile_asset",
    "title": "title_asset",
}


def find_reward(asset_key, kind):
    return (
        find_package_reward(asset_key, kind)
        or find_wheel_reward(asset_key, kind)
    )


def enabled():
    return os.getenv(
        "LIDYACHAT_WELCOME_APPEARANCE_ENABLED",
        "false",
    ).strip().lower() == "true"


def pilot_allowed(user):
    # Internal account IDs only. Empty allowlist is fail closed.
    allowed = {v.strip() for v in os.getenv(
        "LIDYACHAT_WELCOME_APPEARANCE_PILOT_USER_IDS", ""
    ).split(",") if v.strip()}
    return bool(enabled() and user.is_active and str(user.id) in allowed
                and not staff_identity.role_for(user))


def paid_package_allowed(user):
    return bool(
        enabled()
        and os.getenv("LIDYACHAT_WELCOME_PAID_APPEARANCE_ENABLED",
                      "false").strip().lower() == "true"
        and user.is_active
        and not staff_identity.role_for(user)
    )


def paid_package_keys(db, user, now=None):
    if not paid_package_allowed(user):
        return set()
    from .welcome_inventory import _package_inventory
    return {
        (i["type"], i["asset_key"])
        for i in _package_inventory(db, user, now)
        if i["activation_enabled"]
    }


def selected_key(db, user, kind):
    if kind == "entrance":
        status = db.get(VipStatus, user.id)
        return status.entry_effect if status else None
    return getattr(user, COLUMNS[kind], None)


def locked_user(db, user_id):
    user = db.scalar(
        select(User)
        .where(User.id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )

    if user is None:
        raise HTTPException(404, "Account not found")

    return user


def wheel_allowed(user):
    from .welcome_wheel import appearance_allowed
    return appearance_allowed(user)


def wheel_enabled():
    from .welcome_wheel import enabled
    return enabled()


def permanent_owned(db, user, kind, key):
    if not find_wheel_reward(key, kind):
        return False

    from .welcome_wheel_paid import permanent_items

    return any(
        item["type"] == kind
        and item["asset_key"] == key
        for item in permanent_items(db, user)
    )


def active_keys(db, user, now=None):
    if not (pilot_allowed(user) or wheel_allowed(user)):
        from .welcome_wheel_paid import permanent_keys
        return set(permanent_keys(db, user, now)) | paid_package_keys(db, user, now)

    return {
        (item["type"], item["asset_key"])
        for item in inventory(db, user, now)
        if item["activation_enabled"]
    }


def select_reward(db, user_id, kind, key, now=None):
    # Internal service only. Caller owns transaction.
    if not find_reward(key, kind):
        raise HTTPException(404, "Reward not found")

    user = locked_user(db, user_id)

    if not (enabled() or wheel_enabled()):
        if not permanent_owned(db, user, kind, key):
            raise HTTPException(503, "Appearance disabled")

    if not user.is_active:
        raise HTTPException(403, "Inactive account")

    if staff_identity.role_for(user):
        raise HTTPException(403, "Management identity locked")

    if kind == "frame":
        from .dealer_routes import require_role_cosmetics_unlocked
        require_role_cosmetics_unlocked(db, user.id)

    if (kind, key) not in active_keys(db, user, now):
        raise HTTPException(403, "Reward not available")

    if kind == "entrance":
        status = db.get(VipStatus, user.id)

        if status is None:
            status = VipStatus(
                user_id=user.id,
                level=0,
                total_spent=0,
            )
            db.add(status)

        status.entry_effect = key

    else:
        setattr(user, COLUMNS[kind], key)

    db.flush()

    return {
        "ok": True,
        "cosmetic_type": kind,
        "asset_key": key,
    }


def clear_invalid(db, user_id, now=None):
    """Clear only invalid welcome selections; preserve other cosmetics."""
    now = now or datetime.now(timezone.utc)
    user = locked_user(db, user_id)

    allowed = active_keys(db, user, now)
    removed = []

    for kind, column in COLUMNS.items():
        if kind == "frame" and staff_identity.role_for(user):
            continue

        key = getattr(user, column, None)

        if (
            is_welcome_key(key)
            and (kind, key) not in allowed
        ):
            setattr(user, column, None)
            removed.append(kind)

    status = db.get(VipStatus, user.id)

    if status:
        key = status.entry_effect

        if (
            is_welcome_key(key)
            and ("entrance", key) not in allowed
        ):
            status.entry_effect = None
            removed.append("entrance")

    db.flush()

    return removed


def cleanup_if_selected(db, user, now=None):
    """Avoid entitlement queries for ordinary appearances."""

    has_selection = any(
        is_welcome_key(getattr(user, column, None))
        for column in COLUMNS.values()
    )

    if not has_selection:
        status = db.get(VipStatus, user.id)

        has_selection = bool(
            status and is_welcome_key(
                status.entry_effect
            )
        )

    if not has_selection:
        return []

    db.flush()

    return clear_invalid(db, user.id, now)


class WelcomePreference(BaseModel):
    model_config = ConfigDict(extra="forbid")
    cosmetic_type: Literal["frame", "bubble", "profile", "entrance", "title"]
    asset_key: str = Field(min_length=1, max_length=128)
    enabled: bool = Field(strict=True)


def set_preference(db, user_id, kind, key, activate, now=None):
    if not find_reward(key, kind):
        raise HTTPException(404, "Reward not found")

    user = locked_user(db, user_id)

    permanent = permanent_owned(db, user, kind, key)

    if not (enabled() or wheel_enabled() or permanent):
        raise HTTPException(503, "Appearance disabled")

    if not (
        pilot_allowed(user)
        or wheel_allowed(user)
        or permanent
        or (kind, key) in paid_package_keys(db, user, now)
    ):
        raise HTTPException(403, "Appearance pilot unavailable")
    if kind == "frame":
        from .dealer_routes import require_role_cosmetics_unlocked
        require_role_cosmetics_unlocked(db, user.id)
    if activate:
        select_reward(db, user.id, kind, key, now)
    elif selected_key(db, user, kind) == key:
        # Never clear a replacement (shop, VIP, asalet or another reward).
        if kind == "entrance":
            db.get(VipStatus, user.id).entry_effect = None
        else:
            setattr(user, COLUMNS[kind], None)
        db.flush()
    return {"ok": True, "cosmetic_type": kind, "asset_key": key,
            "equipped": selected_key(db, user, kind) == key}


def register_auth(current_user):
    router = APIRouter(prefix="/v1/welcome-packages", tags=["welcome-appearance"])

    @router.post("/appearance/preference")
    def preference(payload: WelcomePreference, user=Depends(current_user),
                   db=Depends(get_db)):
        try:
            result = set_preference(db, user.id, payload.cosmetic_type,
                                    payload.asset_key, payload.enabled)
            db.commit()
            return result
        except Exception:
            db.rollback()
            raise

    return router


def public_key(db, user, kind, now=None):
    """Project a selected appearance without writes or trusting a raw key."""
    if user is None:
        return None
    key = selected_key(db, user, kind)
    if not is_welcome_key(key):
        return key
    if not find_reward(key, kind):
        return None
    return key if (kind, key) in active_keys(db, user, now) else None


def public_value(db, user_id, kind, key, now=None):
    """Validate a key from a bounded row projection; ordinary assets unchanged."""
    if not is_welcome_key(key):
        return key
    current = public_key(db, db.get(User, user_id), kind, now)
    return key if current == key else None
