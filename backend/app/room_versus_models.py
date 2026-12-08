"""Independent room-versus-room PK schema."""

from datetime import datetime

from sqlalchemy import (
    BigInteger, CheckConstraint, DateTime,
    ForeignKey, String, UniqueConstraint,
)

from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class RoomVersusBattle(Base):
    __tablename__ = "room_versus_battles"

    __table_args__ = (
        CheckConstraint(
            "left_room_id <> right_room_id",
            name="ck_versus_distinct_rooms",
        ),
        CheckConstraint(
            "duration_seconds IN (90,180,300)",
            name="ck_versus_duration",
        ),
        CheckConstraint(
            "status IN ('pending','running','finished',"
            "'declined','expired','cancelled')",
            name="ck_versus_status",
        ),
        CheckConstraint(
            "left_score >= 0 AND right_score >= 0",
            name="ck_versus_scores",
        ),
        CheckConstraint(
            "status NOT IN ('running','finished') OR "
            "(starts_at IS NOT NULL AND ends_at IS NOT NULL "
            "AND ends_at > starts_at)",
            name="ck_versus_window",
        ),
        CheckConstraint(
            "(status = 'finished' AND result IS NOT NULL "
            "AND result IN ('left','right','draw','no_contest')) "
            "OR (status <> 'finished' AND result IS NULL)",
            name="ck_versus_result",
        ),
    )

    id: Mapped[str] = mapped_column(
        String(64), primary_key=True
    )

    left_room_id: Mapped[str] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"),
        index=True,
    )

    right_room_id: Mapped[str] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"),
        index=True,
    )

    invited_by: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    accepted_by: Mapped[str | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )

    duration_seconds: Mapped[int]

    status: Mapped[str] = mapped_column(
        String(16), default="pending"
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True)
    )

    invite_expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True)
    )

    starts_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True)
    )

    ends_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True)
    )

    left_score: Mapped[int] = mapped_column(
        BigInteger, default=0, server_default="0"
    )

    right_score: Mapped[int] = mapped_column(
        BigInteger, default=0, server_default="0"
    )

    result: Mapped[str | None] = mapped_column(String(16))


class RoomVersusReservation(Base):
    __tablename__ = "room_versus_reservations"

    __table_args__ = (
        UniqueConstraint(
            "battle_id", "side",
            name="uq_versus_battle_side",
        ),
        CheckConstraint(
            "side IN ('left','right')",
            name="ck_versus_reservation_side",
        ),
    )

    room_id: Mapped[str] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"),
        primary_key=True,
    )

    battle_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_versus_battles.id", ondelete="CASCADE"
        ),
        index=True,
    )

    side: Mapped[str] = mapped_column(String(5))


class RoomVersusCredit(Base):
    __tablename__ = "room_versus_credits"

    __table_args__ = (
        CheckConstraint(
            "points > 0", name="ck_versus_credit_points"
        ),
        CheckConstraint(
            "side IN ('left','right')",
            name="ck_versus_credit_side",
        ),
    )

    event_id: Mapped[int] = mapped_column(
        ForeignKey(
            "room_gift_events.id", ondelete="CASCADE"
        ),
        primary_key=True,
    )

    battle_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_versus_battles.id", ondelete="CASCADE"
        ),
        index=True,
    )

    side: Mapped[str] = mapped_column(String(5))

    points: Mapped[int] = mapped_column(BigInteger)


class RoomVersusModeratorPermission(Base):
    __tablename__ = "room_versus_moderator_permissions"

    moderator_id: Mapped[int] = mapped_column(
        ForeignKey(
            "room_moderators.id", ondelete="CASCADE"
        ),
        primary_key=True,
    )
