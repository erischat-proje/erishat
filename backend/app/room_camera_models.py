"""Independent camera state linked to canonical room identities."""

from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    func
)
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class RoomCameraSettings(Base):
    __tablename__ = "room_camera_settings"

    room_id: Mapped[str] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"),
        primary_key=True
    )

    enabled: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default="false",
        nullable=False
    )

    requests_enabled: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        server_default="true",
        nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False
    )


class RoomCameraSlot(Base):
    __tablename__ = "room_camera_slots"

    __table_args__ = (
        CheckConstraint(
            "slot_number >= 0 AND slot_number < 6",
            name="ck_room_camera_slot_range"
        ),
        UniqueConstraint(
            "room_id",
            "user_id",
            name="uq_room_camera_user"
        ),
    )

    room_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_camera_settings.room_id",
            ondelete="CASCADE"
        ),
        primary_key=True
    )

    slot_number: Mapped[int] = mapped_column(
        Integer,
        primary_key=True
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True
    )

    camera_enabled: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        server_default="false",
        nullable=False
    )

    reserved_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False
    )


class RoomCameraRequest(Base):
    __tablename__ = "room_camera_requests"

    __table_args__ = (
        CheckConstraint(
            "kind IN ('invite','join')",
            name="ck_room_camera_request_kind"
        ),
        CheckConstraint(
            "status IN ('pending','accepted','rejected',"
            "'cancelled','expired')",
            name="ck_room_camera_request_status"
        ),
        CheckConstraint(
            "requester_id <> recipient_id",
            name="ck_room_camera_request_distinct"
        ),
        CheckConstraint(
            "expires_at > created_at",
            name="ck_room_camera_request_expiry"
        ),
    )

    id: Mapped[str] = mapped_column(
        String(64),
        primary_key=True
    )

    room_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_camera_settings.room_id",
            ondelete="CASCADE"
        ),
        index=True,
        nullable=False
    )

    requester_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True
    )

    recipient_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True
    )

    kind: Mapped[str] = mapped_column(
        String(8),
        nullable=False
    )

    status: Mapped[str] = mapped_column(
        String(16),
        default="pending",
        server_default="pending",
        nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False
    )

    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False
    )

    decided_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True
    )


class RoomCameraMediaIntent(Base):
    """Durable recovery marker for uncertain SFU operations."""

    __tablename__ = "room_camera_media_intents"

    room_id: Mapped[str] = mapped_column(
        String(128),
        primary_key=True
    )

    user_id: Mapped[str] = mapped_column(
        String(128),
        primary_key=True
    )

    attempt_id: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        unique=True
    )

    requested_enabled: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
        index=True
    )


class RoomCameraMicMute(Base):
    """Room-scoped camera microphone moderation."""

    __tablename__ = "room_camera_mic_mutes"

    room_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_camera_settings.room_id",
            ondelete="CASCADE"
        ),
        primary_key=True
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False
    )
