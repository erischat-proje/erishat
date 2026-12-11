"""Authoritative Radio playback state."""

from sqlalchemy import (
    BigInteger,
    String,
    ForeignKey,
    CheckConstraint,
)

from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class RoomRadioPlayback(Base):
    __tablename__ = "room_radio_playback"

    __table_args__ = (
        CheckConstraint(
            "state IN ('playing','paused')"
        ),
        CheckConstraint(
            "(kind = 'finite' "
            "AND duration_ms IS NOT NULL "
            "AND duration_ms > 0 "
            "AND position_ms >= 0 "
            "AND position_ms <= duration_ms)"
            " OR "
            "(kind = 'live' "
            "AND duration_ms IS NULL "
            "AND position_ms = 0 "
            "AND state = 'playing')",
            name="ck_radio_playback_kind",
        ),
        CheckConstraint(
            "(state = 'playing' AND anchor_ms IS NOT NULL)"
            " OR "
            "(state = 'paused' AND anchor_ms IS NULL)"
        ),
    )

    room_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_radio_modes.room_id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )

    session_id: Mapped[str] = mapped_column(
        String(64), nullable=False
    )

    source_id: Mapped[str] = mapped_column(
        String(128), nullable=False
    )

    kind: Mapped[str] = mapped_column(
        String(16),
        default="finite",
        nullable=False,
    )

    state: Mapped[str] = mapped_column(
        String(16), nullable=False
    )

    duration_ms: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )

    position_ms: Mapped[int] = mapped_column(
        BigInteger, nullable=False
    )

    anchor_ms: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )
