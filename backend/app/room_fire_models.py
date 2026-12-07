from datetime import datetime

from sqlalchemy import (
    BigInteger, CheckConstraint, DateTime,
    ForeignKey, String, func,
)
from sqlalchemy.orm import Mapped, mapped_column

from sqlalchemy import Integer, Index, text
from .db import Base


class RoomMembershipSettings(Base):
    __tablename__ = "room_membership_settings"
    __table_args__ = (
        CheckConstraint(
            "price_lidya >= 0",
            name="ck_room_membership_price",
        ),
    )

    room_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("rooms.id", ondelete="CASCADE"),
        primary_key=True,
    )

    price_lidya: Mapped[int] = mapped_column(
        BigInteger, default=0,
        server_default="0", nullable=False,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class RoomPermanentMembership(Base):
    __tablename__ = "room_permanent_memberships"
    __table_args__ = (
        CheckConstraint(
            "paid_lidya >= 0",
            name="ck_room_membership_paid",
        ),
    )

    room_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("rooms.id", ondelete="CASCADE"),
        primary_key=True,
    )

    user_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )

    paid_lidya: Mapped[int] = mapped_column(
        BigInteger, nullable=False,
    )

    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class RoomFireState(Base):
    __tablename__ = "room_fire_states"
    __table_args__ = (
        CheckConstraint(
            "gift_progress >= 0 AND gift_progress < 1500",
            name="ck_room_fire_progress",
        ),
        CheckConstraint(
            "purple_rights >= 0",
            name="ck_room_fire_rights",
        ),
    )

    room_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("rooms.id", ondelete="CASCADE"),
        primary_key=True,
    )

    gift_progress: Mapped[int] = mapped_column(
        BigInteger, default=0,
        server_default="0", nullable=False,
    )

    purple_rights: Mapped[int] = mapped_column(
        BigInteger, default=0,
        server_default="0", nullable=False,
    )

    last_followers_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True,
    )

    last_normal_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class RoomFireCampaign(Base):
    __tablename__ = "room_fire_campaigns"

    close_reason: Mapped[str | None] = mapped_column(
        String(32), nullable=True,
    )

    refund_incident: Mapped[str | None] = mapped_column(
        String(128), nullable=True,
    )

    refunded_rights: Mapped[int] = mapped_column(
        Integer, default=0,
        server_default="0", nullable=False,
    )

    __table_args__ = (
        CheckConstraint(
            "kind IN ('followers','normal','purple')",
            name="ck_fire_campaign_kind",
        ),
        CheckConstraint(
            "status IN ('active','completed','closed')",
            name="ck_fire_campaign_status",
        ),
        CheckConstraint(
            "(kind='followers' AND target=0) OR "
            "(kind='normal' AND target=10) OR "
            "(kind='purple' AND target=30)",
            name="ck_fire_campaign_target",
        ),
        CheckConstraint(
            "arrived >= 0 AND arrived <= target",
            name="ck_fire_campaign_arrived",
        ),
        CheckConstraint(
            "refunded_rights IN (0,1) AND "
            "(refunded_rights=0 OR "
            "(kind='purple' AND status='closed' AND "
            "close_reason IS NOT NULL AND "
            "close_reason='system_incident' AND "
            "refund_incident IS NOT NULL))",
            name="ck_fire_campaign_refund",
        ),
        Index(
            "uq_room_active_fire_campaign",
            "room_id",
            unique=True,
            postgresql_where=text(
                "status='active' AND kind IN ('normal','purple')"
            ),
            sqlite_where=text(
                "status='active' AND kind IN ('normal','purple')"
            ),
        ),
    )

    id: Mapped[str] = mapped_column(
        String(64), primary_key=True,
    )

    room_id: Mapped[str] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"),
        index=True, nullable=False,
    )

    actor_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )

    kind: Mapped[str] = mapped_column(
        String(16), nullable=False,
    )

    status: Mapped[str] = mapped_column(
        String(16), default="active",
        server_default="active", nullable=False,
    )

    target: Mapped[int] = mapped_column(
        Integer, nullable=False,
    )

    arrived: Mapped[int] = mapped_column(
        Integer, default=0,
        server_default="0", nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(), nullable=False,
    )

    next_dispatch_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True,
    )

    completed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True,
    )


class RoomFireDelivery(Base):
    __tablename__ = "room_fire_deliveries"

    __table_args__ = (
        CheckConstraint(
            "status IN ('pending','sent','accepted',"
            "'rejected','arrived','expired','cancelled')",
            name="ck_fire_delivery_status",
        ),
        CheckConstraint(
            "audience IN ('member','follower','general')",
            name="ck_fire_delivery_audience",
        ),
    )

    campaign_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_fire_campaigns.id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True, index=True,
    )

    invitation_id: Mapped[int | None] = mapped_column(
        ForeignKey(
            "room_invitations.id",
            ondelete="SET NULL",
        ),
        unique=True, nullable=True,
    )

    audience: Mapped[str] = mapped_column(
        String(16), nullable=False,
    )

    status: Mapped[str] = mapped_column(
        String(16), default="pending",
        server_default="pending", nullable=False,
    )

    sent_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True,
    )

    answered_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True,
    )

    arrived_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True,
    )
