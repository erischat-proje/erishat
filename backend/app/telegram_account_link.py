"""Default-off, two-sided Telegram association; never a login provider."""
import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Integer, String, UniqueConstraint, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, Session, mapped_column

from .config import settings
from .db import Base, get_db
from .models import User
from .session import UserSession, hash_token
from .security_limits import enforce_limit

TTL = 300
MAX_ATTEMPTS = 3
MAX_ID = 2**63 - 1


class TelegramPairing(Base):
    __tablename__ = 'telegram_pairings_v1'
    __table_args__ = (CheckConstraint('attempts >= 0 AND attempts <= 3'),)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    ticket_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    session_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    bot_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    telegram_user_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    confirmation_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class TelegramAccountLink(Base):
    __tablename__ = 'telegram_account_links_v1'
    __table_args__ = (UniqueConstraint('bot_id', 'telegram_user_id', name='uq_telegram_link_bot_user_v1'),)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), primary_key=True)
    bot_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    telegram_user_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    linked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class ClaimPayload(BaseModel):
    model_config = ConfigDict(extra='forbid')
    ticket: str = Field(pattern=r'^[A-Za-z0-9_-]{43}$')
    bot_id: int = Field(strict=True, gt=0, le=MAX_ID)
    telegram_user_id: int = Field(strict=True, gt=0, le=MAX_ID)


class ConfirmPayload(BaseModel):
    model_config = ConfigDict(extra='forbid')
    confirmation: str = Field(pattern=r'^[A-Za-z0-9_-]{22}$')


def _now():
    return datetime.now(timezone.utc)


def _utc(value):
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _hash(value):
    return hashlib.sha256(value.encode('ascii')).hexdigest()


def _enabled():
    secret = settings.telegram_link_service_secret
    if not (settings.telegram_linking_enabled and 0 < settings.telegram_link_bot_id <= MAX_ID
            and 32 <= len(secret) <= 256 and re.fullmatch(r'[A-Za-z0-9_-]+', secret)):
        raise HTTPException(503, 'Telegram hesap bağlantısı kapalı.')


def _service(bot_id, secret):
    _enabled()
    if (bot_id != settings.telegram_link_bot_id or not isinstance(secret, str)
            or not 32 <= len(secret) <= 256
            or not hmac.compare_digest(secret.encode('utf-8'), settings.telegram_link_service_secret.encode('utf-8'))):
        raise HTTPException(401, 'Yetkisiz servis.')


def _session_hash(authorization):
    parts = authorization.split(' ', 1) if isinstance(authorization, str) else []
    if len(parts) != 2 or parts[0].lower() != 'bearer' or not 1 <= len(parts[1].strip()) <= 512:
        raise HTTPException(401, 'Aktif oturum gerekli.')
    return hash_token(parts[1].strip())


def _lock_identity(db, uid, session_hash):
    # Match the account deletion lock order: user first, then related rows.
    active = db.scalar(select(User.is_active).where(User.id == uid).with_for_update())
    if active is not True:
        raise HTTPException(401, 'Aktif oturum gerekli.')
    expiry = db.scalar(select(UserSession.expires_at).where(
        UserSession.user_id == uid, UserSession.token_hash == session_hash).with_for_update())
    if expiry is None or _utc(expiry) <= _now():
        raise HTTPException(401, 'Aktif oturum gerekli.')


def _pending(db, uid):
    return db.scalar(select(TelegramPairing).where(TelegramPairing.user_id == uid)
                     .with_for_update().execution_options(populate_existing=True))


def _valid(row, now):
    return (row is not None and row.bot_id == settings.telegram_link_bot_id
            and _utc(row.expires_at) > now and row.attempts < MAX_ATTEMPTS)


def _invalid():
    return HTTPException(409, 'Bağlantı kodu geçersiz, süresi dolmuş veya kullanılmış.')


def issue(db, uid, authorization):
    _enabled()
    enforce_limit('account:'+uid, 'telegram_link_issue', 5, TTL)
    sh = _session_hash(authorization)
    try:
        _lock_identity(db, uid, sh)
        if db.get(TelegramAccountLink, uid) is not None:
            raise HTTPException(409, 'Hesap zaten bağlı.')
        row = _pending(db, uid)
        if row is not None:
            db.delete(row)
            db.flush()
        token = secrets.token_urlsafe(32)
        db.add(TelegramPairing(user_id=uid, session_hash=sh, ticket_hash=_hash(token),
                               bot_id=settings.telegram_link_bot_id, expires_at=_now()+timedelta(seconds=TTL), attempts=0))
        db.commit()
        return {'ticket': token, 'expires_in_seconds': TTL, 'linked': False}
    except Exception:
        db.rollback()
        raise


def claim(db, payload, secret):
    _service(payload.bot_id, secret)
    enforce_limit('bot:'+str(payload.bot_id), 'telegram_link_claim_global', 120, 60)
    enforce_limit('telegram:'+str(payload.telegram_user_id), 'telegram_link_claim', 10, TTL)
    digest = _hash(payload.ticket)
    try:
        identity = db.execute(select(TelegramPairing.user_id, TelegramPairing.session_hash)
                              .where(TelegramPairing.ticket_hash == digest)).one_or_none()
        if identity is None:
            raise _invalid()
        _lock_identity(db, identity.user_id, identity.session_hash)
        row = _pending(db, identity.user_id)
        if not _valid(row, _now()) or row.ticket_hash != digest or row.session_hash != identity.session_hash or row.telegram_user_id is not None:
            raise _invalid()
        if db.get(TelegramAccountLink, row.user_id) is not None or db.scalar(select(TelegramAccountLink.user_id).where(
            TelegramAccountLink.bot_id == payload.bot_id, TelegramAccountLink.telegram_user_id == payload.telegram_user_id)) is not None:
            raise _invalid()
        code = secrets.token_urlsafe(16)
        row.telegram_user_id = payload.telegram_user_id
        row.confirmation_hash = _hash(code)
        db.commit()
        # No LidyaChat account identifiers, session credential, or login capability.
        return {'confirmation': code, 'linked': False}
    except Exception:
        db.rollback()
        raise


def confirm(db, uid, authorization, payload):
    _enabled()
    enforce_limit('account:'+uid, 'telegram_link_confirm', 10, TTL)
    sh = _session_hash(authorization)
    try:
        _lock_identity(db, uid, sh)
        row = _pending(db, uid)
        if not _valid(row, _now()) or row.session_hash != sh or row.telegram_user_id is None or row.confirmation_hash is None:
            raise _invalid()
        if not hmac.compare_digest(row.confirmation_hash, _hash(payload.confirmation)):
            row.attempts += 1
            db.commit()  # Persist failure before raising, so attempts cannot roll back.
            raise _invalid()
        if db.get(TelegramAccountLink, uid) is not None:
            raise _invalid()
        tg = row.telegram_user_id
        db.add(TelegramAccountLink(user_id=uid, bot_id=row.bot_id, telegram_user_id=tg, linked_at=_now()))
        db.delete(row)
        db.commit()
        return {'linked': True, 'telegram_user_id': str(tg)}
    except IntegrityError:
        db.rollback()
        raise _invalid() from None
    except Exception:
        db.rollback()
        raise


def status(db, uid, authorization):
    _enabled()
    sh = _session_hash(authorization)
    try:
        _lock_identity(db, uid, sh)
        link = db.get(TelegramAccountLink, uid)
        if link is not None:
            return {'linked': True, 'telegram_user_id': str(link.telegram_user_id), 'bot_id': str(link.bot_id)}
        row = _pending(db, uid)
        claimed = _valid(row, _now()) and row.session_hash == sh and row.telegram_user_id is not None
        return {'linked': False, 'pending_confirmation': bool(claimed),
                'telegram_user_id': str(row.telegram_user_id) if claimed else None}
    finally:
        db.rollback()


def register_auth(current_user):
    router = APIRouter(tags=['telegram-account-link'])

    def no_cache(response):
        response.headers['Cache-Control'] = 'private, no-store'
        response.headers['Vary'] = 'Authorization'

    @router.post('/v1/me/telegram-link/ticket')
    def create_ticket(response: Response, authorization: str = Header(...),
                      db: Session = Depends(get_db), user: User = Depends(current_user)):
        no_cache(response)
        return issue(db, user.id, authorization)

    @router.post('/v1/telegram-link/claim')
    def claim_ticket(payload: ClaimPayload, response: Response,
                     x_lidyachat_telegram_secret: str | None = Header(default=None), db: Session = Depends(get_db)):
        no_cache(response)
        return claim(db, payload, x_lidyachat_telegram_secret)

    @router.post('/v1/me/telegram-link/confirm')
    def confirm_ticket(payload: ConfirmPayload, response: Response, authorization: str = Header(...),
                       db: Session = Depends(get_db), user: User = Depends(current_user)):
        no_cache(response)
        return confirm(db, user.id, authorization, payload)

    @router.get('/v1/me/telegram-link/status')
    def link_status(response: Response, authorization: str = Header(...),
                    db: Session = Depends(get_db), user: User = Depends(current_user)):
        no_cache(response)
        return status(db, user.id, authorization)

    return router
