"""Welcome Premium V10.5 - gated purchase preparation."""

import os
from datetime import datetime, timezone, timedelta
from uuid import uuid4
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, SecretStr, Field
from sqlalchemy import select
from fastapi.routing import APIRoute
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


from .db import get_db
from .models import User
from .admin_models import AdminRole
from .dealer_routes import DealerInventory
from .welcome_purchase_service import prepare_intent
from .welcome_payment_accounts import bind_account
from .welcome_cosmetics import utc
from .welcome_regional_prices import regional_grant
from .play_billing import _account_hash
from .play_billing import _checkout_ready, settings
from . import welcome_pilot_test as pilot


def flag(name):
    return os.getenv(name, "false").strip().lower() == "true"


def general_sales_ready():
    return (
        flag("LIDYACHAT_WELCOME_GENERAL_SALES_ENABLED")
        and flag("LIDYACHAT_WELCOME_APPEARANCE_ENABLED")
        and flag("LIDYACHAT_WELCOME_PAID_APPEARANCE_ENABLED")
        and preparation_enabled()
        and flag("LIDYACHAT_WELCOME_LAUNCH_ENABLED")
        and not pilot.enabled()
    )


def managed_launch_enabled(db, user, tier=None, lock=False):
    if not flag("LIDYACHAT_WELCOME_SALES_CONTROL_ENABLED"):
        return launch_enabled(user)
    from .welcome_sales import read_sales
    cfg = read_sales(db, lock=lock)
    if not cfg["enabled"]:
        return False
    if tier is not None and not cfg.get(tier, False):
        return False
    if cfg["mode"] == "general":
        return general_sales_ready()
    return cfg["mode"] == "pilot" and launch_enabled(user)


def managed_tier_allowed(db, tier, lock=False):
    if not flag("LIDYACHAT_WELCOME_SALES_CONTROL_ENABLED"):
        return True
    from .welcome_sales import read_sales
    config = read_sales(db, lock=lock)
    return bool(
        tier in ("bronze", "silver", "gold")
        and config["enabled"]
        and (config["mode"] == "pilot" or
             (config["mode"] == "general" and general_sales_ready()))
        and config[tier]
    )


def preparation_enabled():
    return (
        flag("LIDYACHAT_WELCOME_PREPARE_ENABLED")
        and flag("LIDYACHAT_WELCOME_DELIVERY_ENABLED")
        and flag("LIDYACHAT_WELCOME_RECOVERY_ENABLED")
        and _checkout_ready()
        and not settings.google_play_test_mode
    )


def require_customer(db, user_id):
    user = db.scalar(
        select(User)
        .where(User.id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )

    if user is None or not user.is_active:
        raise HTTPException(403, "Hesap uygun degil")

    role = db.get(
        AdminRole, user_id,
        populate_existing=True,
    )

    if role is not None:
        raise HTTPException(403, "Yetkili hesap uygun degil")

    dealer = db.get(
        DealerInventory, user_id,
        populate_existing=True,
    )

    if dealer is not None and dealer.active:
        raise HTTPException(403, "Bayi hesabi uygun degil")

    return user


def prepare_checkout(db, user_id, tier, now=None):
    if not managed_tier_allowed(db, tier):
        raise HTTPException(503, "Paket satisi kapali")
    if not preparation_enabled():
        raise HTTPException(503, "Paket satisi kapali")

    now = utc(now or datetime.now(timezone.utc))

    try:
        user = require_customer(db, user_id)
        if pilot.enabled() and not pilot.allowed(user):
            raise HTTPException(403, "License test unavailable")

        intent = prepare_intent(
            db, user.id, tier, now
        )

        result = {
            "intent_id": intent.id,
            "product_id": intent.product_id,
            "tier": intent.tier,
            "collection": intent.gender,
            "account_hash": _account_hash(user.id),
            "catalog_price_kurus": intent.price_kurus,
            "lidya": intent.lidya,
            "duration_days": intent.duration_days,
            "offer_expires_at": utc(
                intent.offer_expires_at
            ).isoformat(),
            "status": "prepared",
            "launch_allowed": False,
            "credited": False,
        }

        db.commit()
        return result

    except Exception:
        db.rollback()
        raise




def expired_reservation_reusable(db, intent, permit, now):
    from .welcome_purchase_models import (
        WelcomeLaunchAttempt, WelcomePlayReceipt,
    )
    from .play_billing_models import PlayPurchaseRecord

    if (
        intent is None
        or permit is None
        or intent.status != "prepared"
        or permit.intent_id != intent.id
        or utc(permit.expires_at) > now
    ):
        return False

    attempt = db.get(
        WelcomeLaunchAttempt,
        permit.permit_id,
        populate_existing=True,
    )

    if (
        attempt is None
        or attempt.state != "reserved"
        or attempt.intent_id != intent.id
        or attempt.request_id != permit.request_id
    ):
        return False

    receipt = db.scalar(
        select(WelcomePlayReceipt.receipt_id)
        .where(
            WelcomePlayReceipt.intent_id == intent.id
        ).limit(1)
    )

    if receipt is not None:
        return False

    payment = db.scalar(
        select(PlayPurchaseRecord.id)
        .where(
            PlayPurchaseRecord.user_id == intent.user_id,
            PlayPurchaseRecord.product_id == intent.product_id,
        ).limit(1)
    )

    return payment is None


def checkout_status(db, user, now=None):
    from .welcome_packages import offer_status
    from .welcome_purchase_models import (
        WelcomePurchase, WelcomeLaunchPermit,
    )

    now = utc(now or datetime.now(timezone.utc))

    result = {
        "preparation_enabled": False,
        "launch_allowed": False,
        "available_tiers": [],
        "launch_tiers": [],
        "read_only": True,
    }

    if not preparation_enabled():
        return result

    if pilot.enabled() and not pilot.allowed(user):
        return result
    if pilot.allowed(user):
        result["license_test"] = True

    if not offer_status(user, now)["eligible_for_offer"]:
        return result

    if db.get(AdminRole, user.id, populate_existing=True):
        return result

    dealer = db.get(
        DealerInventory, user.id,
        populate_existing=True,
    )

    if dealer and dealer.active:
        return result

    rows = db.scalars(
        select(WelcomePurchase).where(
            WelcomePurchase.user_id == user.id
        )
    ).all()

    previous = {row.tier: row for row in rows}

    reserved = set()

    if rows:
        permits = db.scalars(
            select(WelcomeLaunchPermit).where(
                WelcomeLaunchPermit.intent_id.in_(
                    [row.id for row in rows]
                )
            )
        ).all()

        intents = {row.id: row for row in rows}

        reserved = {
            permit.intent_id
            for permit in permits
            if not expired_reservation_reusable(
                db, intents[permit.intent_id], permit, now
            )
        }

    for tier in ("bronze", "silver", "gold"):
        if not managed_tier_allowed(db, tier):
            continue
        row = previous.get(tier)

        from .welcome_pending import has_unresolved_pending

        if has_unresolved_pending(
            db, user.id, f"welcome_{tier}_v1"
        ):
            continue

        if row is None or (
            row.status == "prepared"
            and row.id not in reserved
            and row.gender == user.gender
        ):
            result["available_tiers"].append(tier)

    result["preparation_enabled"] = bool(
        result["available_tiers"]
    )


    if managed_launch_enabled(db, user):
        result["launch_tiers"] = list(
            result["available_tiers"]
        )

    result["launch_allowed"] = bool(
        result["launch_tiers"]
    )

    return result



def launch_enabled(user):
    pilots = {
        value.strip()
        for value in os.getenv(
            "LIDYACHAT_WELCOME_LAUNCH_PILOT_IDS", ""
        ).split(",")
        if value.strip()
    }

    return (
        preparation_enabled()
        and flag("LIDYACHAT_WELCOME_LAUNCH_ENABLED")
        and str(user.public_id) in pilots
        and (not pilot.enabled() or pilot.allowed(user))
    )


def reserve_launch(
    db, user_id, tier, request_id, now=None
):
    import re
    from .welcome_purchase_models import (
        WelcomeLaunchPermit, WelcomeLaunchAttempt,
    )

    if not isinstance(request_id, str) or not re.fullmatch(
        r"[a-f0-9]{32}", request_id
    ):
        raise HTTPException(422, "Gecersiz istek")

    if not preparation_enabled() or not flag(
        "LIDYACHAT_WELCOME_LAUNCH_ENABLED"
    ):
        raise HTTPException(503, "Odeme baslatma kapali")

    now = utc(now or datetime.now(timezone.utc))

    try:
        user = require_customer(db, user_id)

        if not managed_launch_enabled(db, user, tier, lock=True):
            raise HTTPException(403, "Odeme izni bulunmuyor")

        intent = prepare_intent(
            db, user.id, tier, now
        )

        from .welcome_pending import has_unresolved_pending

        if has_unresolved_pending(
            db, user.id, intent.product_id
        ):
            raise HTTPException(
                409, "Bekleyen Google Play odemesi mevcut"
            )

        previous = db.get(
            WelcomeLaunchPermit,
            intent.id,
            populate_existing=True,
        )

        if previous is not None:
            if not expired_reservation_reusable(
                db, intent, previous, now
            ):
                raise HTTPException(
                    409,
                    "Onceki odeme oturumu kontrol edilmeli",
                )

            attempt = db.get(
                WelcomeLaunchAttempt,
                previous.permit_id,
                with_for_update=True,
            )

            attempt.state = "released"
            attempt.resolved_at = now

            db.delete(previous)
            db.flush()

        expiry = min(
            now + timedelta(seconds=(
                30 if flag(
                    "LIDYACHAT_WELCOME_TIMEOUT_30S_ENABLED"
                ) else 90
            )),
            utc(intent.offer_expires_at),
        )

        if expiry <= now:
            raise HTTPException(403, "Kampanya sona erdi")

        # Persist account binding in the same transaction.
        binding = bind_account(db, user.id)

        permit = WelcomeLaunchPermit(
            intent_id=intent.id,
            permit_id=str(uuid4()),
            request_id=request_id,
            created_at=now,
            expires_at=expiry,
        )

        db.add(permit)

        db.add(WelcomeLaunchAttempt(
            permit_id=permit.permit_id,
            intent_id=intent.id,
            request_id=request_id,
            state="reserved",
            created_at=now,
        ))

        db.flush()

        result = {
            "permit_id": permit.permit_id,
            "intent_id": intent.id,
            "request_id": request_id,
            "product_id": intent.product_id,
            "account_hash": binding.account_hash,
            "tier": intent.tier,
            "currency": "TRY",
            "catalog_price_kurus": intent.price_kurus,
            "price_micros": intent.price_kurus * 10000,
            **regional_grant(intent.tier),
            "expires_at": expiry.isoformat(),
            "launch_allowed": False,
            "reservation_created": True,
            "commit_required": True,
            "credited": False,
        }

        db.commit()

        return result

    except Exception:
        db.rollback()
        raise



def transition_launch(
    db, user_id, tier, permit_id, request_id,
    action, now=None,
):
    from .welcome_purchase_models import (
        WelcomePurchase, WelcomeLaunchPermit,
        WelcomeLaunchAttempt, WelcomePlayReceipt,
    )

    if action not in ("commit", "release"):
        raise HTTPException(422, "Gecersiz islem")

    try:

        user = db.scalar(
            select(User)
            .where(User.id == user_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )

        if user is None or not user.is_active:
            raise HTTPException(403, "Hesap uygun degil")

        if action == "commit":

            require_customer(db, user_id)

            if not managed_launch_enabled(db, user, tier, lock=True):
                raise HTTPException(
                    403, "Odeme baslatma kapali"
                )

        intent = db.scalar(
            select(WelcomePurchase)
            .where(
                WelcomePurchase.user_id == user_id,
                WelcomePurchase.tier == tier,
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )

        if intent is None:
            raise HTTPException(404, "Odeme izni yok")

        permit = db.get(
            WelcomeLaunchPermit,
            intent.id,
            populate_existing=True,
        )

        if (
            permit is None
            or permit.permit_id != permit_id
            or permit.request_id != request_id
        ):
            raise HTTPException(409, "Odeme izni eslesmiyor")

        attempt = db.get(
            WelcomeLaunchAttempt,
            permit_id,
            populate_existing=True,
        )

        if (
            attempt is None
            or attempt.intent_id != intent.id
            or attempt.request_id != request_id
            or attempt.state != "reserved"
        ):
            raise HTTPException(
                409, "Odeme incelemesi gerekiyor"
            )

        receipt = db.scalar(
            select(WelcomePlayReceipt.receipt_id)
            .where(
                WelcomePlayReceipt.intent_id == intent.id
            )
            .limit(1)
        )

        if receipt is not None or intent.status != "prepared":
            raise HTTPException(
                409, "Odeme kaydi mevcut"
            )

        current = utc(
            now or datetime.now(timezone.utc)
        )

        if action == "commit":

            from .welcome_pending import has_unresolved_pending

            if has_unresolved_pending(
                db, user_id, intent.product_id
            ):
                raise HTTPException(
                    409, "Bekleyen Google Play odemesi mevcut"
                )

            if (
                current >= utc(permit.expires_at)
                or current >= utc(intent.offer_expires_at)
                or user.gender != intent.gender
            ):
                raise HTTPException(
                    409, "Odeme izni gecersiz"
                )

            attempt.state = "committed"

        else:

            # Only a reservation that never reached
            # server-side launch commitment may be released.
            attempt.state = "released"
            db.delete(permit)

        attempt.resolved_at = current

        result = {
            "permit_id": permit_id,
            "request_id": request_id,
            "product_id": intent.product_id,
            "account_hash": _account_hash(user_id),
            "status": attempt.state,
            "launch_allowed": action == "commit",
            "credited": False,
            "wallet_changed": False,
        }

        db.commit()

        return result

    except Exception:
        db.rollback()
        raise


class LaunchTransitionPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tier: Literal["bronze", "silver", "gold"]

    permit_id: str = Field(
        pattern=r"^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$",
        min_length=36,
        max_length=36,
    )

    request_id: str = Field(
        pattern=r"^[a-f0-9]{32}$",
        min_length=32,
        max_length=32,
    )


class LaunchPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tier: Literal["bronze", "silver", "gold"]

    request_id: str = Field(
        pattern=r"^[a-f0-9]{32}$",
        min_length=32,
        max_length=32,
    )


class PreparePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tier: Literal["bronze", "silver", "gold"]



class CompletePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_id: Literal[
        "welcome_bronze_v1",
        "welcome_silver_v1",
        "welcome_gold_v1",
    ]

    purchase_token: SecretStr


def recover_purchase(db, user_id, product_id, token):
    from .welcome_recovery import recover

    if flag("LIDYACHAT_WELCOME_AUTO_CANCEL_ENABLED"):
        return recover(
            db, user_id, product_id, token,
            auto_cancel=True,
        )

    return recover(
        db, user_id, product_id, token
    )



class PrivateCheckoutRoute(APIRoute):

    def get_route_handler(self):

        original = super().get_route_handler()

        async def private_handler(request):

            try:
                return await original(request)

            except RequestValidationError:

                return JSONResponse(
                    status_code=422,
                    content={
                        "detail": "Gecersiz odeme istegi"
                    },
                    headers={
                        "Cache-Control": "private, no-store",
                        "Vary": "Authorization",
                    },
                )

        return private_handler


def register_auth(current_user):
    router = APIRouter(
        prefix="/v1/welcome-packages",
        tags=["welcome-checkout"],
        route_class=PrivateCheckoutRoute,
    )



    @router.get("/payment-status")
    def owner_payment_status(
        response: Response,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        from .welcome_payment_status import payment_status

        response.headers["Cache-Control"] = "private, no-store"
        response.headers["Vary"] = "Authorization"

        return payment_status(db, user)

    @router.get("/checkout-status")
    def status(
        response: Response,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["Vary"] = "Authorization"

        return checkout_status(db, user)

    @router.post("/prepare")
    def prepare(
        payload: PreparePayload,
        response: Response,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["Vary"] = "Authorization"

        return prepare_checkout(
            db, user.id, payload.tier
        )



    @router.post("/launch-authorize")
    def authorize_launch(
        payload: LaunchPayload,
        response: Response,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["Vary"] = "Authorization"

        return reserve_launch(
            db,
            user.id,
            payload.tier,
            payload.request_id,
        )



    @router.post("/launch-commit")
    def commit_launch(
        payload: LaunchTransitionPayload,
        response: Response,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["Vary"] = "Authorization"

        return transition_launch(
            db, user.id, payload.tier,
            payload.permit_id, payload.request_id,
            "commit",
        )

    @router.post("/launch-release")
    def release_launch(
        payload: LaunchTransitionPayload,
        response: Response,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["Vary"] = "Authorization"

        return transition_launch(
            db, user.id, payload.tier,
            payload.permit_id, payload.request_id,
            "release",
        )

    @router.post("/launch-cancel-reported")
    def client_cancel_reported(
        payload: LaunchTransitionPayload,
        response: Response,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        from .welcome_client_retry import cancel_reported

        response.headers["Cache-Control"] = "private, no-store"
        response.headers["Vary"] = "Authorization"

        return cancel_reported(db, user.id, payload)


    @router.post("/checkout-complete")
    def complete(
        payload: CompletePayload,
        response: Response,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        headers = {
            "Cache-Control": "private, no-store",
            "Vary": "Authorization",
        }

        response.headers.update(headers)

        token = payload.purchase_token.get_secret_value()

        if not 8 <= len(token) <= 4096:
            raise HTTPException(
                422,
                "Gecersiz odeme makbuzu",
                headers=headers,
            )

        try:
            return recover_purchase(
                db,
                user.id,
                payload.product_id,
                token,
            )

        except HTTPException as error:
            db.rollback()

            raise HTTPException(
                error.status_code,
                "Odeme dogrulamasi tamamlanamadi",
                headers=headers,
            ) from None

        except Exception:
            db.rollback()

            raise HTTPException(
                503,
                "Odeme teslimati gecici olarak bekliyor",
                headers=headers,
            ) from None

    return router
