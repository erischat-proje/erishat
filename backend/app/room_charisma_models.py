"""Room charisma: active state only, no historical rankings."""

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    String,
)

from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class RoomCharismaState(Base):
    __tablename__ = "room_charisma_states"

    __table_args__ = (
        CheckConstraint(
            "duration_minutes IN (0,15,30,60,120,180)",
            name="ck_charisma_duration",
        ),
        CheckConstraint(
            "(duration_minutes = 0 AND ends_at IS NULL)"
            " OR "
            "(duration_minutes > 0 AND ends_at IS NOT NULL AND ends_at > starts_at)",
            name="ck_charisma_window",
        ),
    )

    room_id: Mapped[str] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"),
        primary_key=True,
    )

    round_id: Mapped[str] = mapped_column(
        String(64), unique=True, nullable=False
    )

    duration_minutes: Mapped[int] = mapped_column(
        Integer, nullable=False
    )

    starts_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )

    ends_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )


class RoomCharismaScore(Base):
    __tablename__ = "room_charisma_scores"

    __table_args__ = (
        CheckConstraint(
            "points >= 0",
            name="ck_charisma_points",
        ),
    )

    room_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_charisma_states.room_id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )

    points: Mapped[int] = mapped_column(
        BigInteger,
        default=0,
        server_default="0",
        nullable=False,
    )


class RoomCharismaModeratorPermission(Base):
    __tablename__ = "room_charisma_moderator_permissions"

    moderator_id: Mapped[int] = mapped_column(
        ForeignKey(
            "room_moderators.id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )


class RoomCharismaGiftCredit(Base):
    """Temporary deduplication, deleted when the round ends."""

    __tablename__ = "room_charisma_gift_credits"

    event_id: Mapped[int] = mapped_column(
        ForeignKey(
            "room_gift_events.id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )

    room_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_charisma_states.room_id",
            ondelete="CASCADE",
        ),
        index=True,
        nullable=False,
    )
