"""Authenticated live rain endpoints. Creation is opt-in; recovery stays on."""
import asyncio
import json
import logging
import os
import time
from datetime import datetime, timedelta, timezone
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictInt
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from .db import get_db, SessionLocal, engine
from .models import User
from .system_data import LidyaLedger
from .room_models import Room, RoomMember, RoomLivePresence
from .room_routes import GIFT_CATALOG, gift_visual, is_member, reject_ghost
from .moderation import require_feature
from .gift_bag_models import RAIN_TABLES, RAIN_SETTLEMENTS, RAIN_WALLET_OPERATIONS
from .room_rain_sessions import freeze_payload, encode, locked_session, join_rain, finalize_plan, RainConflict
from .room_rain_market import market_catalog, combine_catalog
from .room_rain_wallet import create_lidya_rain, settle_lidya_rain, funding_amount
from .room_rain_live_core import finish_empty
from .room_rain_allocation import PACKAGES

log = logging.getLogger(__name__)
sessions, entries = RAIN_TABLES

def now_ms():
    return time.time_ns() // 1_000_000


def enabled():
    return (os.environ.get('ROOM_RAIN_LIVE_ENABLED', '').lower() == 'true' and
            os.environ.get('GIFT_BAG_API_ENABLED', '').lower() == 'true' and engine.dialect.name == 'postgresql')


class Purchase(BaseModel):
    model_config = ConfigDict(extra='forbid')
    request_id: str = Field(min_length=1, max_length=128)
    kind: Literal['coin', 'gift']
    payload: StrictInt | list[dict]
    expected_total: StrictInt = Field(ge=1, le=1_000_000_000)


def member(db, room_id, user):
    room = db.get(Room, room_id)
    reject_ghost(db, user)
    require_feature(db, user.id)
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=48)
    if not room or not room.is_active or not is_member(db, room_id, user.id) or not db.scalar(
        select(RoomLivePresence.user_id).join(RoomMember, (RoomMember.room_id == RoomLivePresence.room_id) & (RoomMember.user_id == RoomLivePresence.user_id)).where(
            RoomLivePresence.room_id == room_id, RoomLivePresence.user_id == user.id,
            RoomLivePresence.last_seen_at >= cutoff, RoomMember.ghost.is_(False))):
        raise HTTPException(403, 'Aktif oda üyeliği gerekli.')
    return room


def view(db, row, uid):
    done = db.scalar(select(RAIN_SETTLEMENTS.c.rain_id).where(RAIN_SETTLEMENTS.c.rain_id == row['id'])) is not None
    joined = db.scalar(select(entries.c.user_id).where(entries.c.rain_id == row['id'], entries.c.user_id == uid)) is not None
    data = {k: row[k] for k in ('id','room_id','kind','starts_ms','ends_ms')}
    data.update(now_ms=now_ms(), joined=joined, settled=done, total=funding_amount(row['kind'], json.loads(row['payload'])))
    if done:
        result = json.loads(row['result'])
        data.update(award=result['awards'].get(uid), winner_count=len(result['awards']), refunded=not result['awards'], payer=row['payer_id']==uid)
    return data


def register_auth(current_user):
    router = APIRouter(prefix='/v1/rooms/{room_id}/rain', tags=['room-rain'])

    @router.get('/catalog')
    def catalog(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
        member(db, room_id, user)
        if not enabled():
            return {'enabled': False}
        return {'enabled': True, 'packages': sorted(PACKAGES), 'market': list(market_catalog().values())}

    @router.get('/active')
    def active(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
        member(db, room_id, user)
        row = db.execute(select(sessions).where(sessions.c.room_id == room_id, sessions.c.ends_ms >= now_ms()-60000).order_by(sessions.c.starts_ms.desc()).limit(1)).mappings().first()
        return {'enabled': enabled(), 'rain': view(db, row, user.id) if row else None}

    @router.post('/purchase')
    def purchase(room_id: str, payload: Purchase, db: Session = Depends(get_db), user: User = Depends(current_user)):
        if not enabled():
            raise HTTPException(404, 'Yağmur henüz aktif değil.')
        member(db, room_id, user)
        uid = user.id
        try:
            # One live rain per room, serialize room purchases. No client clock or price authority.
            room = db.scalar(select(Room.id).where(Room.id == room_id, Room.is_active.is_(True)).with_for_update())
            if room is None:
                raise RainConflict('Room unavailable')
            previous = db.execute(select(sessions).where(sessions.c.payer_id == uid, sessions.c.request_id == payload.request_id)).mappings().first()
            if previous:
                frozen = json.loads(previous['payload'])
                prices = {i['key']:i['price'] for i in frozen.get('items', []) if i['kind']=='gift'}
                if previous['room_id'] != room_id or previous['kind'] != payload.kind or encode(freeze_payload(payload.kind, payload.payload, prices)) != previous['payload'] or funding_amount(previous['kind'], frozen) != payload.expected_total:
                    raise RainConflict('Request payload mismatch')
                return view(db, previous, uid)
            if db.scalar(select(sessions.c.id).where(sessions.c.room_id==room_id, ~select(RAIN_SETTLEMENTS.c.rain_id).where(RAIN_SETTLEMENTS.c.rain_id==sessions.c.id).exists()).limit(1)):
                raise RainConflict('Odada zaten yağmur var.')
            if db.scalar(select(User.id).where(User.id == uid, User.is_active.is_(True)).with_for_update()) is None:
                raise RainConflict('User unavailable')
            member(db, room_id, user)
            cat = combine_catalog(GIFT_CATALOG, market_catalog()) if payload.kind=='gift' else {}
            frozen = freeze_payload(payload.kind, payload.payload, cat)
            if funding_amount(payload.kind, frozen) != payload.expected_total:
                raise RainConflict('Fiyat değişti. Kataloğu yenileyin.')
            rain_id, fresh = create_lidya_rain(db, room_id=room_id, payer_id=uid, request_id=payload.request_id, kind=payload.kind, payload=payload.payload, starts_ms=now_ms()+2000)
            row = locked_session(db, RAIN_TABLES, rain_id)
            if fresh and now_ms() >= row['starts_ms']:
                raise RainConflict('Purchase timed out; no debit committed')
            if row['payload'] != encode(frozen):
                raise RainConflict('Catalogue changed')
            result = view(db, row, uid)
            db.commit()
            return result
        except ValueError as exc:
            db.rollback()
            raise HTTPException(409, str(exc)) from exc

    @router.post('/{rain_id}/join')
    def join(room_id: str, rain_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
        member(db, room_id, user)
        try:
            row = locked_session(db, RAIN_TABLES, rain_id)
            if row['room_id'] != room_id:
                raise RainConflict('Wrong room')
            # Recheck membership and server time after taking the session lock.
            member(db, room_id, user)
            uid = user.id
            already = db.scalar(select(entries.c.user_id).where(entries.c.rain_id==rain_id, entries.c.user_id==uid))
            if already is None:
                if db.scalar(select(func.count()).select_from(entries).where(entries.c.rain_id==rain_id)) >= 4096:
                    raise RainConflict('Participant limit')
                join_rain(db, RAIN_TABLES, rain_id=rain_id, room_id=room_id, user_id=uid, now_ms=now_ms())
            db.commit()
            return {'joined': True}
        except ValueError as exc:
            db.rollback()
            raise HTTPException(409, str(exc)) from exc
    return router


def recover_once():
    if engine.dialect.name != 'postgresql':
        return
    with SessionLocal() as db:
        ids = list(db.scalars(select(sessions.c.id).where(sessions.c.ends_ms <= now_ms(), ~select(RAIN_SETTLEMENTS.c.rain_id).where(RAIN_SETTLEMENTS.c.rain_id == sessions.c.id).exists()).order_by(sessions.c.ends_ms, sessions.c.id).limit(100)))
    for rain_id in ids:
        try:
            # Commit random plan before delivery: retries never redraw.
            with SessionLocal.begin() as db:
                result = finalize_plan(db, RAIN_TABLES, rain_id=rain_id, now_ms=now_ms())
            with SessionLocal.begin() as db:
                if result['awards']:
                    settle_lidya_rain(db, rain_id=rain_id)
                else:
                    finish_empty(db, RAIN_TABLES, RAIN_SETTLEMENTS, RAIN_WALLET_OPERATIONS, User.__table__, LidyaLedger.__table__, rain_id=rain_id)
        except Exception:
            log.exception('Rain recovery pending: %s', rain_id)


async def recovery_loop():
    while True:
        try:
            await asyncio.to_thread(recover_once)
        except Exception:
            log.exception('Rain recovery scan failed')
        await asyncio.sleep(2)
