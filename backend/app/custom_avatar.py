"""Transactional custom avatar entitlement."""

from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import (
    BigInteger, Integer, String,
    DateTime, ForeignKey,
    CheckConstraint, select,
)
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import User
from . import staff_identity
from .custom_avatar_policy import (
    PRICES, active, next_expiry,
)


class CustomAvatarLease(Base):
    __tablename__ = "custom_avatar_leases_v1"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )

    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )


class CustomAvatarPurchase(Base):
    __tablename__ = "custom_avatar_purchases_v1"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )

    request_key: Mapped[str] = mapped_column(
        String(36), primary_key=True
    )

    months: Mapped[int] = mapped_column(
        Integer, nullable=False
    )

    price: Mapped[int] = mapped_column(
        BigInteger, nullable=False
    )

    ad_spent: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0
    )

    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )

    __table_args__ = (
        CheckConstraint(
            "months IN (1,3,6,12)",
            name="custom_avatar_months_v1",
        ),
        CheckConstraint(
            "price > 0 AND ad_spent >= 0 "
            "AND ad_spent <= price",
            name="custom_avatar_payment_v1",
        ),
    )


def purchase(
    db, user_id, months,
    expected_price, request_key,
    ad_reward_spend=0,
):
    """Payment and entitlement share one transaction."""

    if type(months) is not int or months not in PRICES:
        raise HTTPException(422, "Geçersiz süre.")

    price = PRICES[months]

    if (
        type(expected_price) is not int
        or expected_price != price
    ):
        raise HTTPException(409, "Fiyat değişti.")

    if (
        type(ad_reward_spend) is not int
        or not 0 <= ad_reward_spend <= price
    ):
        raise HTTPException(422, "Geçersiz ödeme.")

    try:
        key = str(UUID(request_key))
    except (ValueError, TypeError, AttributeError):
        raise HTTPException(
            422, "Geçersiz işlem anahtarı."
        )

    from .dealer_routes import (
        require_role_cosmetics_unlocked
    )
    from .admob_reward_routes import (
        AdmobRestrictedWallet
    )
    from .vip_spending import record_spend

    require_role_cosmetics_unlocked(db, user_id)

    user = db.scalar(
        select(User)
        .where(User.id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )

    if user is None or not user.is_active:
        raise HTTPException(
            404, "Kullanıcı bulunamadı."
        )

    staff_identity.require_editable(user)

    previous = db.get(
        CustomAvatarPurchase,
        (user_id, key),
        populate_existing=True,
    )

    if previous is not None:
        if (
            previous.months != months
            or previous.price != price
            or previous.ad_spent != ad_reward_spend
        ):
            raise HTTPException(
                409, "İşlem bilgileri değiştirilemez."
            )
        return previous

    normal_spent = price - ad_reward_spend

    if user.lidya < normal_spent:
        raise HTTPException(
            400, "Yeterli Lidya yok."
        )

    wallet = None

    if ad_reward_spend:
        wallet = db.scalar(
            select(AdmobRestrictedWallet)
            .where(
                AdmobRestrictedWallet.user_id
                == user_id
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )

        if (
            wallet is None
            or wallet.balance < ad_reward_spend
        ):
            raise HTTPException(
                400, "Yeterli Reklam Lidya yok."
            )

    lease = db.get(
        CustomAvatarLease,
        user_id,
        populate_existing=True,
    )

    now = datetime.now(timezone.utc)

    until = next_expiry(
        lease.expires_at if lease else None,
        months,
        now,
    )

    if lease is None:
        lease = CustomAvatarLease(
            user_id=user_id,
            expires_at=until,
        )
        db.add(lease)
    else:
        lease.expires_at = until

    user.lidya -= normal_spent

    if wallet is not None:
        wallet.balance -= ad_reward_spend

    receipt = CustomAvatarPurchase(
        user_id=user_id,
        request_key=key,
        months=months,
        price=price,
        ad_spent=ad_reward_spend,
        expires_at=until,
    )

    db.add(receipt)

    if normal_spent:
        record_spend(
            db,
            user_id,
            normal_spent,
            "cosmetic",
            reference="custom-avatar:" + key,
        )

    db.flush()
    return receipt


def require_active(db, user_id):
    lease = db.get(
        CustomAvatarLease,
        user_id,
        populate_existing=True,
    )

    if not lease or not active(lease.expires_at):
        raise HTTPException(
            403, "Aktif özel avatar hakkı gerekli."
        )

    return lease
