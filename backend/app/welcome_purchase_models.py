"""Welcome package purchase intent and immutable offer snapshot."""
from datetime import datetime

import sqlalchemy as sa

from sqlalchemy import (
    CheckConstraint, DateTime, ForeignKey,
    Integer, String, UniqueConstraint, func,
)
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class WelcomePurchase(Base):
    __tablename__ = "welcome_package_purchases"

    __table_args__ = (
        UniqueConstraint(
            "user_id", "tier",
            name="uq_welcome_user_tier",
        ),
        CheckConstraint(
            "tier IN ('bronze','silver','gold')",
            name="ck_welcome_tier",
        ),
        CheckConstraint(
            "gender IN ('male','female')",
            name="ck_welcome_gender",
        ),
        CheckConstraint(
            "lidya > 0 AND price_kurus > 0",
            name="ck_welcome_value",
        ),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False, index=True,
    )

    tier: Mapped[str] = mapped_column(
        String(16), nullable=False
    )

    gender: Mapped[str] = mapped_column(
        String(16), nullable=False
    )

    product_id: Mapped[str] = mapped_column(
        String(32), nullable=False
    )

    price_kurus: Mapped[int] = mapped_column(
        Integer, nullable=False
    )

    lidya: Mapped[int] = mapped_column(
        Integer, nullable=False
    )

    duration_days: Mapped[int] = mapped_column(
        Integer, nullable=False
    )

    status: Mapped[str] = mapped_column(
        String(32), default="prepared", nullable=False
    )

    offer_expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(), nullable=False,
    )


class WelcomePlayReceipt(Base):
    __tablename__ = "welcome_package_play_receipts"

    __table_args__ = (
        UniqueConstraint(
            "google_order_id",
            name="uq_welcome_google_order",
        ),
        CheckConstraint(
            "disposition IN ('verified','review')",
            name="ck_welcome_receipt_disposition",
        ),
    )

    receipt_id: Mapped[int] = mapped_column(
        ForeignKey("google_play_purchase_records.id"),
        primary_key=True,
    )

    intent_id: Mapped[str] = mapped_column(
        ForeignKey("welcome_package_purchases.id"),
        nullable=False,
        index=True,
    )

    google_order_id: Mapped[str] = mapped_column(
        String(128), nullable=False
    )

    disposition: Mapped[str] = mapped_column(
        String(16), nullable=False
    )

    review_reason: Mapped[str] = mapped_column(
        String(64), default="", nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class WelcomeLaunchPermit(Base):
    __tablename__ = "welcome_package_launch_permits"

    intent_id: Mapped[str] = mapped_column(
        ForeignKey(
            "welcome_package_purchases.id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )

    permit_id: Mapped[str] = mapped_column(
        String(36),
        unique=True,
        nullable=False,
    )

    request_id: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )

    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )


class WelcomeLaunchAttempt(Base):
    __tablename__ = "welcome_package_launch_attempts"

    __table_args__ = (
        CheckConstraint(
            "state IN ('reserved','committed','released')",
            name="ck_welcome_launch_attempt_state",
        ),
    )

    permit_id: Mapped[str] = mapped_column(
        String(36), primary_key=True
    )

    intent_id: Mapped[str] = mapped_column(
        ForeignKey(
            "welcome_package_purchases.id",
            ondelete="CASCADE",
        ),
        nullable=False,
        index=True,
    )

    request_id: Mapped[str] = mapped_column(
        String(32), nullable=False
    )

    state: Mapped[str] = mapped_column(
        String(16), nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )

    resolved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )


class WelcomePaymentAccount(Base):
    """Persistent Google Play account binding.

    Stores no purchase tokens or payment credentials.
    """

    __tablename__ = "welcome_payment_accounts"

    account_hash: Mapped[str] = mapped_column(
        String(64),
        primary_key=True,
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey(
            "users.id",
            ondelete="CASCADE",
        ),
        unique=True,
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class WelcomeRTDNEvent(Base):
    """Persistent RTDN notification identity."""

    __tablename__ = "welcome_rtdn_events"

    __table_args__ = (
        sa.CheckConstraint(
            "length(event_sha256) = 64",
            name="ck_welcome_rtdn_digest",
        ),
        sa.CheckConstraint(
            "state IN ('pending','completed')",
            name="ck_welcome_rtdn_state",
        ),
        sa.CheckConstraint(
            "(state = 'pending' AND completed_at IS NULL) OR "
            "(state = 'completed' AND completed_at IS NOT NULL)",
            name="ck_welcome_rtdn_completion",
        ),
    )

    message_id = sa.Column(
        sa.String(128),
        primary_key=True,
        nullable=False,
    )

    event_sha256 = sa.Column(
        sa.String(64),
        nullable=False,
    )

    state = sa.Column(
        sa.String(16),
        nullable=False,
        server_default="pending",
    )

    created_at = sa.Column(
        sa.DateTime(timezone=True),
        nullable=False,
        server_default=sa.func.now(),
    )

    completed_at = sa.Column(
        sa.DateTime(timezone=True),
        nullable=True,
    )


class WelcomeSalesConfig(Base):
    __tablename__ = "welcome_sales_config"
    __table_args__ = (
        CheckConstraint("id = 1"),
        CheckConstraint("mode IN ('pilot','general')"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, default=0)
    enabled: Mapped[bool] = mapped_column(sa.Boolean, default=False)
    bronze: Mapped[bool] = mapped_column(sa.Boolean, default=False)
    silver: Mapped[bool] = mapped_column(sa.Boolean, default=False)
    gold: Mapped[bool] = mapped_column(sa.Boolean, default=False)
    mode: Mapped[str] = mapped_column(String(12), default="pilot")


class WelcomeSalesAudit(Base):
    __tablename__ = "welcome_sales_audit"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    actor: Mapped[str] = mapped_column(String(128), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    payload: Mapped[dict] = mapped_column(sa.JSON, nullable=False)


class WelcomeCancellationObservation(Base):
    """Google-verified cancellation evidence, never a launch permission."""

    __tablename__ = "welcome_cancellation_observations"

    __table_args__ = (
        CheckConstraint(
            "length(token_sha256) = 64",
            name="ck_welcome_cancel_digest",
        ),
        CheckConstraint(
            "product_id IN ('welcome_bronze_v1',"
            "'welcome_silver_v1','welcome_gold_v1')",
            name="ck_welcome_cancel_product",
        ),
    )

    token_sha256: Mapped[str] = mapped_column(
        String(64), primary_key=True
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False, index=True,
    )

    product_id: Mapped[str] = mapped_column(
        String(32), nullable=False
    )

    observed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )



class WelcomePendingObservation(Base):
    """Durable evidence of a Google-verified pending payment."""

    __tablename__ = "welcome_pending_observations"

    __table_args__ = (
        CheckConstraint(
            "length(token_sha256) = 64",
            name="ck_welcome_pending_digest",
        ),
    )

    token_sha256: Mapped[str] = mapped_column(
        String(64), primary_key=True
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False, index=True,
    )

    product_id: Mapped[str] = mapped_column(
        String(32), nullable=False,
    )

    observed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )



class WelcomeClientRetry(Base):
    """One bounded retry based on unverified client cancellation."""

    __tablename__ = "welcome_client_retries"

    intent_id: Mapped[str] = mapped_column(
        ForeignKey(
            "welcome_package_purchases.id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )

    permit_id: Mapped[str] = mapped_column(
        String(36), nullable=False, unique=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )
