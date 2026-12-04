"""Authenticated paid custom avatar API."""

import os

from uuid import UUID
from datetime import datetime, timezone

from fastapi import (
    APIRouter, Depends, File,
    HTTPException, UploadFile, Response,
)
from pydantic import BaseModel, ConfigDict, StrictInt
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import User
from . import staff_identity
from .custom_avatar import (
    CustomAvatarLease, purchase,
)
from .custom_avatar_policy import (
    PRICES, active, aware,
)
from .custom_avatar_media import (
    CustomAvatarMedia, submit_image,
)
from .custom_avatar_image import MAX_BYTES
from .dealer_routes import (
    DealerInventory, designation,
)
from .admob_reward_routes import AdmobRestrictedWallet
from .moderation import active_ban


def enabled():
    return os.getenv(
        "LIDYACHAT_CUSTOM_AVATAR_ENABLED",
        "false",
    ).strip().lower() == "true"


def require_enabled():
    if not enabled():
        raise HTTPException(
            503, "Özel avatar henüz aktif değil."
        )


def eligible(db, user):
    if user is None or not user.is_active:
        return False

    if staff_identity.role_for(user):
        return False

    dealer = db.get(DealerInventory, user.id)

    if (
        dealer is not None
        and dealer.active
        and designation(db, user.id)
        in ("dealer", "support")
    ):
        return False

    return True


def require_available(db, user):
    require_enabled()

    if not eligible(db, user):
        raise HTTPException(
            403, "Avatar değiştirme yetkiniz yok."
        )

    if active_ban(db, user.id):
        raise HTTPException(
            403, "Bu özellik kullanılamıyor."
        )

    if db.get_bind().dialect.name != "postgresql":
        raise HTTPException(
            503, "İşlem geçici olarak kullanılamıyor."
        )


def status_data(db, user):
    lease = db.get(
        CustomAvatarLease,
        user.id,
        populate_existing=True,
    )

    media = db.get(
        CustomAvatarMedia,
        user.id,
        populate_existing=True,
    )

    wallet = db.get(
        AdmobRestrictedWallet,
        user.id,
        populate_existing=True,
    )

    permitted = eligible(db, user)
    permitted = permitted and not active_ban(db, user.id)

    valid = bool(
        lease and active(lease.expires_at)
    )

    asset_id = (
        media.approved_id
        if media and valid and permitted and enabled()
        else None
    )

    normal = int(user.lidya or 0)
    reward = int(wallet.balance or 0) if wallet else 0

    return {
        "enabled": enabled(),
        "eligible": bool(permitted),
        "active": valid,
        "prices": dict(PRICES),
        "expires_at": (
            aware(lease.expires_at).isoformat()
            if lease else None
        ),
        "approved_id": asset_id,
        "pending": bool(media and media.pending_id),
        "rejection_reason": (
            media.rejection_reason if media else None
        ),
        "image_path": (
            "/custom-avatar/image/" + asset_id
            if asset_id else None
        ),
        "lidya": normal,
        "ad_reward_balance": reward,
        "total_lidya": normal + reward,
        "unlimited_changes": valid,
        "change_price": 0,
    }


class PurchaseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    months: StrictInt
    expected_price: StrictInt
    request_key: UUID
    ad_reward_spend: StrictInt = 0


def register_auth(current_user):
    router = APIRouter(
        prefix="/v1",
        tags=["custom-avatar"],
    )

    @router.get("/me/custom-avatar")
    def my_status(
        response: Response,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        response.headers["Cache-Control"] = "no-store"
        return status_data(db, user)

    @router.post("/me/custom-avatar/purchase")
    def buy(
        payload: PurchaseRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        try:
            require_available(db, user)

            receipt = purchase(
                db,
                user.id,
                payload.months,
                payload.expected_price,
                str(payload.request_key),
                payload.ad_reward_spend,
            )

            result = {
                "ok": True,
                "request_key": receipt.request_key,
                "spent": receipt.price,
                "months": receipt.months,
                "expires_at": aware(
                    receipt.expires_at
                ).isoformat(),
            }

            db.commit()
            return result

        except Exception:
            db.rollback()
            raise

    @router.post("/me/custom-avatar/upload")
    def upload(
        file: UploadFile = File(...),
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        try:
            require_available(db, user)

            data = file.file.read(MAX_BYTES + 1)

            result = submit_image(
                db, user.id, data
            )

            db.commit()
            return result

        except Exception:
            db.rollback()
            raise

        finally:
            file.file.close()

    @router.get("/custom-avatar/image/{asset_id}")
    def read_image(
        asset_id: UUID,
        db: Session = Depends(get_db),
    ):
        if not enabled():
            raise HTTPException(404, "Görsel bulunamadı.")

        row = db.execute(
            select(
                CustomAvatarMedia.user_id,
                CustomAvatarMedia.approved_image,
            )
            .join(
                CustomAvatarLease,
                CustomAvatarLease.user_id
                == CustomAvatarMedia.user_id,
            )
            .where(
                CustomAvatarMedia.approved_id
                == str(asset_id),
                CustomAvatarLease.expires_at
                > datetime.now(timezone.utc),
            )
        ).one_or_none()

        if row is None:
            raise HTTPException(404, "Görsel bulunamadı.")

        user = db.get(User, row.user_id)

        if (
            row.approved_image is None
            or not eligible(db, user)
            or active_ban(db, row.user_id)
        ):
            raise HTTPException(404, "Görsel bulunamadı.")

        return Response(
            content=row.approved_image,
            media_type="image/webp",
            headers={
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )

    return router
