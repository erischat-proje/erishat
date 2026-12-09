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
