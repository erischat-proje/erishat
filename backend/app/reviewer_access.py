"""Opt-in, isolated Google Play review credentials; no fake Google OAuth identities."""
import hmac
import logging
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .auth import create_or_login_verified_identity
from .config import settings
from .db import get_db
from .schemas import SessionOut
from .security_limits import enforce_limit
from .session import create_session

router = APIRouter(prefix='/v1/auth/reviewer', tags=['reviewer-access'])
log = logging.getLogger('lidyachat.reviewer')

class ReviewerCredentials(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    password: str = Field(min_length=20, max_length=256)


def play_enabled() -> bool:
    return bool(
        settings.play_reviewer_enabled
        and settings.play_reviewer_username.strip()
        and len(settings.play_reviewer_password) >= 24
    )


def youtube_enabled() -> bool:
    username = settings.youtube_reviewer_username.strip()

    return bool(
        settings.youtube_reviewer_enabled
        and 3 <= len(username) <= 80
        and 24 <= len(settings.youtube_reviewer_password) <= 256
        and username.casefold() !=
            settings.play_reviewer_username.strip().casefold()
    )


def enabled() -> bool:
    return play_enabled() or youtube_enabled()


def matched_username(username, password):
    candidates = []

    if play_enabled():
        candidates.append((
            settings.play_reviewer_username.strip(),
            settings.play_reviewer_password,
        ))

    if youtube_enabled():
        candidates.append((
            settings.youtube_reviewer_username.strip(),
            settings.youtube_reviewer_password,
        ))

    matched = None

    for expected_name, expected_password in candidates:
        name_ok = hmac.compare_digest(
            username.encode(),
            expected_name.encode(),
        )

        password_ok = hmac.compare_digest(
            password.encode(),
            expected_password.encode(),
        )

        if name_ok and password_ok:
            matched = expected_name

    return matched


@router.get('/config')
def reviewer_config():
    return {'enabled': enabled()}


@router.post('/login', response_model=SessionOut)
def reviewer_login(payload: ReviewerCredentials, request: Request, db: Session = Depends(get_db)):
    ip = request.client.host if request.client else 'unknown'
    # Shared DB counters: applies across workers; never reveal which credential failed.
    enforce_limit('ip:' + ip, 'play_reviewer_login', 10, 600)
    enforce_limit('review_account', 'play_reviewer_global', 120, 600)
    if not enabled():
        raise HTTPException(status_code=404, detail='İnceleme girişi kullanılamıyor.')
    expected_username = matched_username(
        payload.username,
        payload.password,
    )

    if expected_username is None:
        log.warning('reviewer_login_rejected')
        raise HTTPException(
            status_code=401,
            detail='Giriş bilgileri hatalı.',
        )

    user = create_or_login_verified_identity(
        db, 'reviewer', expected_username, ip=ip,
        device_info=request.headers.get('user-agent', '')[:512],
    )
    if not user.is_active:
        raise HTTPException(status_code=403, detail='İnceleme hesabı devre dışı.')
    log.info('reviewer_login_accepted user_id=%s', user.id)
    return SessionOut(access_token=create_session(db, user), user=user)
