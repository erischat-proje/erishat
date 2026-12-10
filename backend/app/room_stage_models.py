"""LidyaChat Stage V1 persistent room state."""

from sqlalchemy import (
    Boolean, BigInteger, Integer, String, DateTime, JSON,
    ForeignKey, CheckConstraint,
    UniqueConstraint, Index, text
)
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column
from .db import Base


class RoomStageMode(Base):
    __tablename__ = "room_stage_modes"

    __table_args__ = (
        CheckConstraint("revision >= 0"),
        CheckConstraint(
            "duration_seconds BETWEEN 30 AND 1800"
        ),
    )

    room_id: Mapped[str] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"),
        primary_key=True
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

    duration_seconds: Mapped[int] = mapped_column(
        Integer, default=180, nullable=False
    )


class RoomStageEntry(Base):
    __tablename__ = "room_stage_entries"

    __table_args__ = (
        Index(
            "uq_stage_active_performer",
            "room_id",
            unique=True,
            postgresql_where=text(
                "status = 'performing'"
            ),
            sqlite_where=text(
                "status = 'performing'"
            )
        ),
        UniqueConstraint(
            "room_id", "session_id", "user_id",
            name="uq_stage_session_artist"
        ),
        CheckConstraint(
            "status IN ('pending','accepted',"
            "'rejected','performing','completed',"
            "'cancelled')"
        ),
    )

    id: Mapped[str] = mapped_column(
        String(64), primary_key=True
    )

    room_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_stage_modes.room_id",
            ondelete="CASCADE"
        ),
        index=True
    )

    session_id: Mapped[str] = mapped_column(
        String(64), nullable=False
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True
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

    status: Mapped[str] = mapped_column(
        String(16), default="pending", nullable=False
    )

    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False
    )

    deadline_at: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )

    started_at: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )

    ended_at: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )


class RoomStageJudge(Base):
    __tablename__ = "room_stage_judges"

    __table_args__ = (
        CheckConstraint("slot BETWEEN 1 AND 3"),
        CheckConstraint(
            "status IN ('pending','accepted')"
        ),
        UniqueConstraint(
            "room_id", "user_id",
            name="uq_stage_judge_user"
        ),
    )

    room_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_stage_modes.room_id",
            ondelete="CASCADE"
        ),
        primary_key=True
    )

    slot: Mapped[int] = mapped_column(
        Integer, primary_key=True
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False
    )

    session_id: Mapped[str] = mapped_column(
        String(64), nullable=False
    )

    invite_id: Mapped[str] = mapped_column(
        String(64), unique=True, nullable=False
    )

    status: Mapped[str] = mapped_column(
        String(16), default="pending", nullable=False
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

    expires_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False
    )


class RoomStageVote(Base):
    __tablename__ = "room_stage_votes"

    __table_args__ = (
        CheckConstraint("score BETWEEN 1 AND 5"),
    )

    entry_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_stage_entries.id",
            ondelete="CASCADE"
        ),
        primary_key=True
    )

    voter_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True
    )

    score: Mapped[int] = mapped_column(
        Integer, nullable=False
    )

    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False
    )


class RoomStageApplause(Base):
    __tablename__ = "room_stage_applause"

    entry_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_stage_entries.id",
            ondelete="CASCADE"
        ),
        primary_key=True
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True
    )

    created_at: Mapped[int] = mapped_column(
        BigInteger, nullable=False
    )
