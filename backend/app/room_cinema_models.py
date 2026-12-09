from sqlalchemy import ForeignKeyConstraint

"""Persistent cinema quota and search cache."""

from datetime import date

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    Integer,
    JSON,
    String,
)
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class RoomCinemaYouTubeQuota(Base):
    __tablename__ = "room_cinema_youtube_quota"

    __table_args__ = (
        CheckConstraint(
            "used >= 0",
            name="ck_cinema_quota_nonnegative",
        ),
        CheckConstraint(
            "endpoint IN ('search','videos')",
            name="ck_cinema_quota_endpoint",
        ),
    )

    day: Mapped[date] = mapped_column(
        Date,
        primary_key=True,
    )

    endpoint: Mapped[str] = mapped_column(
        String(16),
        primary_key=True,
    )

    used: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
    )


class RoomCinemaSearchCache(Base):
    __tablename__ = "room_cinema_search_cache"

    key: Mapped[str] = mapped_column(
        String(64),
        primary_key=True,
    )

    payload: Mapped[list | None] = mapped_column(
        JSON(none_as_null=True),
        nullable=True,
    )

    expires_at: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
        index=True,
        default=0,
    )

    lease_token: Mapped[str | None] = mapped_column(
        String(32),
        nullable=True,
    )

    lease_until: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
        default=0,
    )


from datetime import datetime
from sqlalchemy import DateTime, ForeignKey


class RoomCinemaDJ(Base):
    """Membership-scoped DJ grant."""


    __table_args__ = (
        ForeignKeyConstraint(
            ["room_id", "user_id"],
            [
                "room_live_presence_v2.room_id",
                "room_live_presence_v2.user_id",
            ],
            ondelete="CASCADE",
            name="fk_cinema_dj_live_presence",
        ),
    )

    __tablename__ = "room_cinema_djs"

    room_id: Mapped[str] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"),
        primary_key=True,
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    member_id: Mapped[int] = mapped_column(
        ForeignKey("room_members.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )

    member_joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )

    granted_by: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )

    granted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )


    activation_epoch: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
    )


    revocation_snapshot: Mapped[list] = mapped_column(
        JSON,
        nullable=False,
        default=list,
    )


class RoomCinemaRevocation(Base):
    """Durable room/account authorization generation."""

    __tablename__ = "room_cinema_revocations"

    key: Mapped[str] = mapped_column(
        String(160),
        primary_key=True,
    )

    room_id: Mapped[str | None] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )

    user_id: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )

    revision: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
        default=0,
    )


from sqlalchemy import Boolean, Float


class RoomCinemaPlayback(Base):
    """Persistent room-scoped playback state."""

    __tablename__ = "room_cinema_playback"

    __table_args__ = (
        CheckConstraint(
            "(video_id IS NULL AND duration_seconds IS NULL)"
            " OR "
            "(video_id IS NOT NULL "
            "AND duration_seconds IS NOT NULL "
            "AND duration_seconds BETWEEN 1 AND 86400 "
            "AND position <= duration_seconds)",
            name="ck_cinema_playback_duration",
        ),
        CheckConstraint(
            "position >= 0 AND position <= 86400",
            name="ck_cinema_playback_position",
        ),
        CheckConstraint(
            "revision >= 1",
            name="ck_cinema_playback_revision",
        ),
        CheckConstraint(
            "updated_at >= 0 AND updated_at <= 1000000000000",
            name="ck_cinema_playback_timestamp",
        ),
        CheckConstraint(
            "video_id IS NOT NULL OR "
            "(playing = false AND position = 0)",
            name="ck_cinema_playback_empty",
        ),
        CheckConstraint(
            "video_id IS NULL OR length(video_id) = 11",
            name="ck_cinema_playback_video",
        ),
    )

    room_id: Mapped[str] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"),
        primary_key=True,
    )

    activation_epoch: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
    )

    video_id: Mapped[str | None] = mapped_column(
        String(11),
        nullable=True,
    )

    duration_seconds: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
    )

    position: Mapped[float] = mapped_column(
        Float,
        nullable=False,
    )

    playing: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
    )

    updated_at: Mapped[float] = mapped_column(
        Float,
        nullable=False,
    )

    revision: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
    )


class RoomCinemaMode(Base):
    """Persistent room cinema mode."""

    __tablename__ = "room_cinema_modes"

    room_id: Mapped[str] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"),
        primary_key=True,
    )

    activation_epoch: Mapped[str] = mapped_column(
        String(64), nullable=False
    )

    active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )

    revision: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0
    )
