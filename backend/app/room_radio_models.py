"""Independent DJ Radio room persistence."""

from sqlalchemy import (
    Boolean,
    BigInteger,
    String,
    Integer,
    DateTime,
    JSON,
    ForeignKey,
    CheckConstraint,
)

from sqlalchemy.orm import Mapped, mapped_column
from datetime import datetime

from .db import Base


class RoomRadioMode(Base):
    __tablename__ = "room_radio_modes"

    __table_args__ = (
        CheckConstraint("revision >= 0"),
        CheckConstraint(
            "(active AND session_id IS NOT NULL)"
            " OR "
            "(NOT active AND session_id IS NULL)",
            name="ck_radio_session_state",
        ),
    )

    room_id: Mapped[str] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"),
        primary_key=True,
    )

    activation_epoch: Mapped[str] = mapped_column(
        String(64), nullable=False
    )

    active: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False
    )

    session_id: Mapped[str | None] = mapped_column(
        String(64), nullable=True
    )

    revision: Mapped[int] = mapped_column(
        BigInteger, default=0, nullable=False
    )


class RoomRadioDJ(Base):
    __tablename__ = "room_radio_djs"

    room_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_radio_modes.room_id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    granted_by: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )

    activation_epoch: Mapped[str] = mapped_column(
        String(64), nullable=False
    )

    session_id: Mapped[str] = mapped_column(
        String(64), nullable=False
    )

    member_id: Mapped[int] = mapped_column(
        Integer, nullable=False
    )

    member_joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )

    revocation_snapshot: Mapped[list] = mapped_column(
        JSON, nullable=False
    )

    granted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
