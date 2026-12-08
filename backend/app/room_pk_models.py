"""PK V1.1 schema only. Not imported by production until reviewed."""
from datetime import datetime
from sqlalchemy import BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, Index, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column
from .db import Base


class RoomPKBattle(Base):
    __tablename__ = 'room_pk_battles'
    __table_args__ = (
        CheckConstraint('left_id <> right_id', name='ck_pk_distinct_pair'),
        CheckConstraint('duration_seconds IN (90,180)', name='ck_pk_duration'),
        CheckConstraint("status IN ('pending','running','finished','declined','expired','cancelled')", name='ck_pk_status'),
        CheckConstraint('left_score >= 0 AND right_score >= 0', name='ck_pk_scores'),
        CheckConstraint("(status NOT IN ('running','finished')) OR (starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at > starts_at)", name='ck_pk_window'),
        CheckConstraint("(status = 'finished' AND result IS NOT NULL AND result IN ('left','right','draw','no_contest')) OR (status <> 'finished' AND result IS NULL)", name='ck_pk_result'),
        Index('uq_room_pk_open', 'room_id', unique=True,
              postgresql_where=text("status IN ('pending','running')"),
              sqlite_where=text("status IN ('pending','running')")),
    )
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    room_id: Mapped[str] = mapped_column(ForeignKey('rooms.id', ondelete='CASCADE'), index=True)
    left_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    right_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    duration_seconds: Mapped[int]
    status: Mapped[str] = mapped_column(String(16), default='pending')
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    invite_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    starts_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    left_score: Mapped[int] = mapped_column(BigInteger, default=0, server_default='0')
    right_score: Mapped[int] = mapped_column(BigInteger, default=0, server_default='0')
    result: Mapped[str | None] = mapped_column(String(16))


class RoomPKCredit(Base):
    __tablename__ = 'room_pk_credits'
    __table_args__ = (
        CheckConstraint('points > 0', name='ck_pk_credit_points'),
        CheckConstraint("side IN ('left','right')", name='ck_pk_credit_side'),
    )
    # Canonical server gift identity: e.g. room_gift:123. Never client supplied.
    event_key: Mapped[str] = mapped_column(String(128), primary_key=True)
    battle_id: Mapped[str] = mapped_column(ForeignKey('room_pk_battles.id', ondelete='CASCADE'), index=True)
    sender_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    side: Mapped[str] = mapped_column(String(5))
    points: Mapped[int] = mapped_column(BigInteger)
    credited_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

class RoomPKSupportRequest(Base):
    __tablename__ = 'room_pk_support_requests'
    sender_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    request_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    signature: Mapped[str] = mapped_column(Text, nullable=False)
    result: Mapped[str] = mapped_column(Text, nullable=False)

class RoomPKInvitation(Base):
    """Additive consent metadata. Missing row means a legacy invitation."""
    __tablename__ = 'room_pk_invitations'
    battle_id: Mapped[str] = mapped_column(ForeignKey('room_pk_battles.id', ondelete='CASCADE'), primary_key=True)
    organizer_id: Mapped[str | None] = mapped_column(ForeignKey('users.id', ondelete='SET NULL'), nullable=True)
    left_accepted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text('false'))
    right_accepted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text('false'))
