"""Independent room quiz persistence."""

from datetime import datetime

from sqlalchemy import (
    BigInteger, Boolean, Integer, String,
    DateTime, JSON, ForeignKey,
    ForeignKeyConstraint, UniqueConstraint,
    CheckConstraint, Index,
)
from sqlalchemy.orm import Mapped, mapped_column
from .db import Base


class RoomQuizSession(Base):
    __tablename__ = "room_quiz_sessions"

    __table_args__ = (
        UniqueConstraint(
            "room_id", "id",
            name="uq_quiz_room_session",
        ),
        CheckConstraint(
            "status IN ('lobby','running',"
            "'finished','cancelled')"
        ),
        CheckConstraint(
            "question_count BETWEEN 5 AND 20"
        ),
        CheckConstraint(
            "answer_seconds BETWEEN 10 AND 30"
        ),
        CheckConstraint(
            "language IN ('tr','az')"
        ),
        CheckConstraint(
            "(status IN ('finished','cancelled')"
            " AND ended_at_ms IS NOT NULL)"
            " OR "
            "(status IN ('lobby','running')"
            " AND ended_at_ms IS NULL)"
        ),
        CheckConstraint(
            "status NOT IN ('running','finished')"
            " OR started_at_ms IS NOT NULL"
        ),
        CheckConstraint(
            "started_at_ms IS NULL"
            " OR started_at_ms >= created_at_ms"
        ),
        CheckConstraint(
            "ended_at_ms IS NULL"
            " OR ended_at_ms >= created_at_ms"
        ),
        CheckConstraint(
            "ended_at_ms IS NULL"
            " OR started_at_ms IS NULL"
            " OR ended_at_ms >= started_at_ms"
        ),
        Index(
            "ix_quiz_finished_sessions",
            "status", "ended_at_ms",
        ),
    )

    id: Mapped[str] = mapped_column(
        String(32), primary_key=True
    )
    room_id: Mapped[str] = mapped_column(
        ForeignKey("rooms.id", ondelete="CASCADE"),
        index=True, nullable=False
    )
    host_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False
    )
    activation_epoch: Mapped[str] = mapped_column(
        String(64), nullable=False
    )
    status: Mapped[str] = mapped_column(
        String(16), default="lobby", nullable=False
    )
    language: Mapped[str] = mapped_column(
        String(2), nullable=False
    )
    question_count: Mapped[int] = mapped_column(
        Integer, nullable=False
    )
    answer_seconds: Mapped[int] = mapped_column(
        Integer, nullable=False
    )
    created_at_ms: Mapped[int] = mapped_column(
        BigInteger, nullable=False
    )
    started_at_ms: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )
    ended_at_ms: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )


class RoomQuizMode(Base):
    __tablename__ = "room_quiz_modes"

    __table_args__ = (
        ForeignKeyConstraint(
            ["room_id", "session_id"],
            [
                "room_quiz_sessions.room_id",
                "room_quiz_sessions.id",
            ],
            ondelete="CASCADE",
            name="fk_quiz_mode_session",
        ),
        CheckConstraint("revision >= 0"),
        CheckConstraint(
            "(active AND session_id IS NOT NULL)"
            " OR "
            "(NOT active AND session_id IS NULL)"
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
        String(32), nullable=True
    )
    revision: Mapped[int] = mapped_column(
        BigInteger, default=0, nullable=False
    )


class RoomQuizRound(Base):
    __tablename__ = "room_quiz_rounds"

    __table_args__ = (
        UniqueConstraint(
            "session_id", "question_id",
            name="uq_quiz_session_question",
        ),
        CheckConstraint(
            "round_number BETWEEN 1 AND 20"
        ),
        CheckConstraint(
            "correct_choice BETWEEN 0 AND 3"
        ),
        CheckConstraint(
            "(opened_at_ms IS NULL"
            " AND deadline_at_ms IS NULL)"
            " OR "
            "(opened_at_ms IS NOT NULL"
            " AND deadline_at_ms IS NOT NULL"
            " AND deadline_at_ms - opened_at_ms"
            " BETWEEN 10000 AND 30000)"
        ),
    )

    session_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_quiz_sessions.id",
            ondelete="CASCADE",
        ),
        primary_key=True
    )
    round_number: Mapped[int] = mapped_column(
        Integer, primary_key=True
    )
    question_id: Mapped[str] = mapped_column(
        String(64), nullable=False
    )
    question_text: Mapped[str] = mapped_column(
        String(512), nullable=False
    )
    options: Mapped[list] = mapped_column(
        JSON, nullable=False
    )
    correct_choice: Mapped[int] = mapped_column(
        Integer, nullable=False
    )
    opened_at_ms: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )
    deadline_at_ms: Mapped[int | None] = mapped_column(
        BigInteger, nullable=True
    )


class RoomQuizPlayer(Base):
    __tablename__ = "room_quiz_players"

    session_id: Mapped[str] = mapped_column(
        ForeignKey(
            "room_quiz_sessions.id",
            ondelete="CASCADE",
        ),
        primary_key=True
    )
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True, index=True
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
    registered_at_ms: Mapped[int] = mapped_column(
        BigInteger, nullable=False
    )


class RoomQuizAnswer(Base):
    __tablename__ = "room_quiz_answers"

    __table_args__ = (
        ForeignKeyConstraint(
            ["session_id", "round_number"],
            [
                "room_quiz_rounds.session_id",
                "room_quiz_rounds.round_number",
            ],
            ondelete="CASCADE",
            name="fk_quiz_answer_round",
        ),
        ForeignKeyConstraint(
            ["session_id", "user_id"],
            [
                "room_quiz_players.session_id",
                "room_quiz_players.user_id",
            ],
            ondelete="CASCADE",
            name="fk_quiz_answer_player",
        ),
        CheckConstraint("choice BETWEEN 0 AND 3"),
        CheckConstraint(
            "elapsed_ms BETWEEN 0 AND 29999"
        ),
        CheckConstraint(
            "received_at_ms >= 0"
        ),
        CheckConstraint(
            "(correct AND points BETWEEN 1000 AND 1500)"
            " OR (NOT correct AND points = 0)"
        ),
        Index("ix_quiz_answer_user", "user_id"),
    )

    session_id: Mapped[str] = mapped_column(
        String(32), primary_key=True
    )
    round_number: Mapped[int] = mapped_column(
        Integer, primary_key=True
    )
    user_id: Mapped[str] = mapped_column(
        String(64), primary_key=True
    )
    choice: Mapped[int] = mapped_column(
        Integer, nullable=False
    )
    correct: Mapped[bool] = mapped_column(
        Boolean, nullable=False
    )
    elapsed_ms: Mapped[int] = mapped_column(
        Integer, nullable=False
    )
    points: Mapped[int] = mapped_column(
        Integer, nullable=False
    )
    received_at_ms: Mapped[int] = mapped_column(
        BigInteger, nullable=False
    )
