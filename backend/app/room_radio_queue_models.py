"""Session-scoped Radio song requests and queue."""

from sqlalchemy import (
    BigInteger,
    String,
    ForeignKey,
    CheckConstraint,
    UniqueConstraint,
    Index,
)
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class RoomRadioRequest(Base):
    __tablename__ = "room_radio_requests"

    __table_args__ = (
        CheckConstraint(
            "status IN ('pending','queued',"
            "'rejected','cancelled','played')"
        ),
        CheckConstraint(
            "status != 'queued' OR queue_order IS NOT NULL"
        ),
        CheckConstraint(
            "queue_order IS NULL OR queue_order > 0"
        ),
        UniqueConstraint(
            "room_id",
            "session_id",
            "queue_order",
            name="uq_radio_queue_order",
        ),
        Index(
            "ix_radio_requests_session_status",
            "room_id",
            "session_id",
            "status",
        ),
    )

    id: Mapped[str] = mapped_column(
        String(32), primary_key=True
    )

    room_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_radio_modes.room_id",
            ondelete="CASCADE",
        ),
        nullable=False,
    )

    session_id: Mapped[str] = mapped_column(
        String(64), nullable=False
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey(
            "users.id",
            ondelete="CASCADE",
        ),
        nullable=False,
        index=True,
    )

    title: Mapped[str] = mapped_column(
        String(128), nullable=False
    )

    artist: Mapped[str] = mapped_column(
        String(128), nullable=False,
        default=""
    )

    status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="pending",
    )

    queue_order: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )

    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False
    )

    updated_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False
    )
