"""Isolated DB tests; never connect to the configured application database."""
from datetime import timedelta
import secrets

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine, event, insert, select, delete
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import telegram_account_link as link
from app.db import Base
from app.models import User
from app.session import UserSession, hash_token


@pytest.fixture
def state(monkeypatch):
    engine = create_engine('sqlite:///:memory:')
    @event.listens_for(engine, 'connect')
    def fk_on(conn, _):
        conn.execute('PRAGMA foreign_keys=ON')
    Base.metadata.create_all(engine, tables=[User.__table__, UserSession.__table__,
                                            link.TelegramPairing.__table__, link.TelegramAccountLink.__table__])
    secret = secrets.token_urlsafe(32)
    monkeypatch.setattr(link.settings, 'telegram_linking_enabled', True)
    monkeypatch.setattr(link.settings, 'telegram_link_bot_id', 123)
    monkeypatch.setattr(link.settings, 'telegram_link_service_secret', secret)
    calls = []
    # Rate-limiter integration is verified by its invocation, not by this SQLite test.
    monkeypatch.setattr(link, 'enforce_limit', lambda *args: calls.append(args))
    with Session(engine, expire_on_commit=False) as db:
        for uid, public, tokens in [('a','0000000001',['A','A2']),('b','0000000002',['B'])]:
            db.execute(insert(User.__table__).values(id=uid,public_id=public,nickname=uid))
            for token in tokens:
                db.add(UserSession(user_id=uid,token_hash=hash_token(token),expires_at=link._now()+timedelta(hours=1)))
        db.commit()
        yield db, secret, calls
    engine.dispose()


def issue(db, uid='a', token='A'):
    return link.issue(db,uid,'Bearer '+token)['ticket']


def claim(db, secret, ticket, tg=123456, bot=123):
    return link.claim(db,link.ClaimPayload(ticket=ticket,bot_id=bot,telegram_user_id=tg),secret)['confirmation']


def confirm(db, code, uid='a', token='A'):
    return link.confirm(db,uid,'Bearer '+token,link.ConfirmPayload(confirmation=code))


def test_two_sided_and_hashes(state):
    db,s,calls=state
    ticket=issue(db); row=db.get(link.TelegramPairing,'a')
    assert len(ticket)==43 and row.ticket_hash==link._hash(ticket) and row.ticket_hash!=ticket
    code=claim(db,s,ticket)
    assert db.get(link.TelegramAccountLink,'a') is None
    assert row.confirmation_hash==link._hash(code) and row.confirmation_hash!=code
    assert link.status(db,'a','Bearer A')['pending_confirmation']
    assert confirm(db,code)=={'linked':True,'telegram_user_id':'123456'}
    assert db.get(link.TelegramPairing,'a') is None
    assert link.status(db,'a','Bearer A')['linked']
    assert {x[1] for x in calls}=={'telegram_link_issue','telegram_link_claim_global','telegram_link_claim','telegram_link_confirm'}


def test_feature_disabled(state,monkeypatch):
    db,s,_=state
    monkeypatch.setattr(link.settings,'telegram_linking_enabled',False)
    with pytest.raises(HTTPException) as e: issue(db)
    assert e.value.status_code==503
    assert db.get(link.TelegramPairing,'a') is None


def test_secret_and_bot_scope(state):
    db,s,_=state; t=issue(db)
    for secret,bot in [('x'*43,123),(s,456),(None,123)]:
        with pytest.raises(HTTPException) as e: claim(db,secret,t,bot=bot)
        assert e.value.status_code==401
    assert db.get(link.TelegramPairing,'a').telegram_user_id is None


def test_replay_claim_and_confirm(state):
    db,s,_=state; t=issue(db); c=claim(db,s,t)
    with pytest.raises(HTTPException): claim(db,s,t)
    confirm(db,c)
    with pytest.raises(HTTPException): confirm(db,c)
    with pytest.raises(HTTPException): issue(db)


def test_different_user_and_session(state):
    db,s,_=state; c=claim(db,s,issue(db))
    assert not link.status(db,'a','Bearer A2')['pending_confirmation']
    for uid,token in [('b','B'),('a','A2'),('a','B')]:
        with pytest.raises(HTTPException): confirm(db,c,uid,token)
    assert db.get(link.TelegramAccountLink,'a') is None
    assert confirm(db,c)['linked']


def test_three_failed_confirmations_persist(state):
    db,s,_=state; c=claim(db,s,issue(db))
    wrong='A'*22 if c!='A'*22 else 'B'*22
    for n in range(1,4):
        with pytest.raises(HTTPException): confirm(db,wrong)
        assert db.get(link.TelegramPairing,'a').attempts==n
    with pytest.raises(HTTPException): confirm(db,c)
    assert db.get(link.TelegramAccountLink,'a') is None


def test_session_revocation_before_claim(state):
    db,s,_=state;t=issue(db)
    db.execute(delete(UserSession).where(UserSession.token_hash==hash_token('A')));db.commit()
    with pytest.raises(HTTPException) as e: claim(db,s,t)
    assert e.value.status_code==401


def test_session_revocation_before_confirm(state):
    db,s,_=state;c=claim(db,s,issue(db))
    db.execute(delete(UserSession).where(UserSession.token_hash==hash_token('A')));db.commit()
    with pytest.raises(HTTPException): confirm(db,c)
    assert db.get(link.TelegramAccountLink,'a') is None


def test_expiry_and_replacement(state):
    db,s,_=state;t=issue(db); t2=issue(db)
    with pytest.raises(HTTPException): claim(db,s,t)
    row=db.get(link.TelegramPairing,'a');row.expires_at=link._now()-timedelta(seconds=1);db.commit()
    with pytest.raises(HTTPException): claim(db,s,t2)
    c=claim(db,s,issue(db));row=db.get(link.TelegramPairing,'a');row.expires_at=link._now()-timedelta(seconds=1);db.commit()
    with pytest.raises(HTTPException): confirm(db,c)


def test_telegram_identity_unique_at_confirmation(state):
    db,s,_=state;c1=claim(db,s,issue(db));c2=claim(db,s,issue(db,'b','B'))
    confirm(db,c1)
    with pytest.raises(HTTPException): confirm(db,c2,'b','B')
    assert db.get(link.TelegramAccountLink,'a').telegram_user_id==123456
    assert db.get(link.TelegramAccountLink,'b') is None


def test_foreign_key_deletion(state):
    db,s,_=state;confirm(db,claim(db,s,issue(db)))
    issue(db,'b','B')
    db.execute(delete(UserSession));db.execute(delete(User.__table__));db.commit()
    assert db.scalar(select(link.TelegramAccountLink.user_id)) is None
    assert db.scalar(select(link.TelegramPairing.user_id)) is None


def test_strict_input():
    for value in [True,'123',0,-1,2**63]:
        with pytest.raises(ValidationError): link.ClaimPayload(ticket='A'*43,bot_id=123,telegram_user_id=value)
    with pytest.raises(ValidationError): link.ClaimPayload(ticket='short',bot_id=123,telegram_user_id=1)
    with pytest.raises(ValidationError): link.ClaimPayload(ticket='A'*43,bot_id=123,telegram_user_id=1,user_id='a')


def test_route_inventory_and_auth_dependency():
    def auth(): pass
    routes=link.register_auth(auth).routes
    assert len(routes)==4
    assert {r.path for r in routes}=={'/v1/me/telegram-link/ticket','/v1/telegram-link/claim','/v1/me/telegram-link/confirm','/v1/me/telegram-link/status'}
    for r in routes:
        assert (auth in [d.call for d in r.dependant.dependencies]) == r.path.startswith('/v1/me/')
