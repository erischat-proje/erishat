"""Authenticated bag endpoints, disabled by default pending rollout review."""
import os
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, StrictInt
from sqlalchemy import select, or_, and_
from sqlalchemy.orm import Session
from .db import get_db
from .models import User, UserCosmetic
from .platform_models import UserBlock
from .room_models import Room
from .cosmetic_leases import CosmeticLease
from .gift_bag_models import GIFT_BAG_TABLES, RAIN_MARKET_REGISTRY, GIFT_BAG_ACTIONS
from .gift_bag_core import inventory, BagError
from .gift_bag_transfer import transfer_market_item
from .gift_bag_redeem import redeem_market_item
from .room_rain_market import market_catalog
from .room_rain_market_registry import get_market_item
from .moderation import require_feature
from .room_routes import GIFT_CATALOG, gift_visual, reject_ghost

class TransferRequest(BaseModel):
    request_id: str = Field(min_length=1, max_length=128)
    item_key: str = Field(min_length=1, max_length=128)
    recipient_id: str = Field(min_length=1, max_length=64)
    quantity: StrictInt = Field(default=1, ge=1, le=1000)

class RedeemRequest(BaseModel):
    request_id: str = Field(min_length=1, max_length=128)
    item_key: str = Field(min_length=1, max_length=128)
    room_id: str | None = Field(default=None, min_length=1, max_length=64)


def guard():
    if os.environ.get('GIFT_BAG_API_ENABLED', '').lower() != 'true':
        raise HTTPException(404, 'Hediye çantası henüz aktif değil.')


def register_auth(current_user):
    router = APIRouter(prefix='/v1/me/gift-bag', tags=['gift-bag'], dependencies=[Depends(guard)])

    @router.get('')
    def contents(db: Session = Depends(get_db), user: User = Depends(current_user)):
        items = []
        for row in inventory(db, GIFT_BAG_TABLES, user.id):
            key = row['gift_key']
            if key.startswith('market:'):
                row.update(kind='market', entitlement=get_market_item(db, RAIN_MARKET_REGISTRY, key))
            else:
                row.update(kind='gift', available=key in GIFT_CATALOG)
                if key in GIFT_CATALOG:
                    row['presentation'] = gift_visual(key)
            items.append(row)
        return {'items': items}

    @router.get('/history')
    def history(limit: int = 50, db: Session = Depends(get_db), user: User = Depends(current_user)):
        t = GIFT_BAG_TABLES.operations
        rows = db.execute(select(t.c.operation_id, t.c.gift_key, t.c.delta, t.c.created_at).where(t.c.user_id == user.id).order_by(t.c.created_at.desc(), t.c.operation_id.desc()).limit(max(1, min(100, limit)))).mappings()
        return {'items': [dict(row) for row in rows]}

    @router.post('/transfer')
    def transfer(payload: TransferRequest, db: Session = Depends(get_db), user: User = Depends(current_user)):
        uid, rid = user.id, payload.recipient_id
        reject_ghost(db, user, 'Hediye göndermek')
        require_feature(db, uid, [rid])
        if db.scalar(select(UserBlock.id).where(or_(and_(UserBlock.blocker_id == uid, UserBlock.blocked_id == rid), and_(UserBlock.blocker_id == rid, UserBlock.blocked_id == uid)))) is not None:
            raise HTTPException(403, 'Bu kullanıcıya hediye gönderilemez.')
        try:
            fresh = transfer_market_item(db, GIFT_BAG_TABLES, RAIN_MARKET_REGISTRY, User.__table__, sender_id=uid, recipient_id=rid, request_id=payload.request_id, item_key=payload.item_key, quantity=payload.quantity, normal_catalog=GIFT_CATALOG)
            db.commit()
        except ValueError as exc:
            db.rollback()
            raise HTTPException(409, str(exc)) from exc
        return {'ok': True, 'fresh': fresh}

    @router.post('/redeem')
    def redeem(payload: RedeemRequest, db: Session = Depends(get_db), user: User = Depends(current_user)):
        from .shop_expansion import RoomAppearanceLease
        from . import staff_identity
        from .dealer_routes import require_role_cosmetics_unlocked
        reject_ghost(db, user, 'Hediye kullanmak')
        require_feature(db, user.id)
        try:
            item = get_market_item(db, RAIN_MARKET_REGISTRY, payload.item_key)
            if item['type'] in ('avatar', 'frame'):
                require_role_cosmetics_unlocked(db, user.id)
                staff_identity.require_editable(user)
            result, fresh = redeem_market_item(db, GIFT_BAG_TABLES, RAIN_MARKET_REGISTRY, GIFT_BAG_ACTIONS, User.__table__, UserCosmetic.__table__, CosmeticLease.__table__, Room.__table__, RoomAppearanceLease.__table__, user_id=user.id, request_id=payload.request_id, item_key=payload.item_key, room_id=payload.room_id, market=market_catalog())
            db.commit()
        except ValueError as exc:
            db.rollback()
            raise HTTPException(409, str(exc)) from exc
        return {'ok': True, 'fresh': fresh, **result}
    return router
