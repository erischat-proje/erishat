"""Authenticated bag endpoints, disabled by default pending rollout review."""
import os
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, StrictInt
from sqlalchemy import select, or_, and_, func, update
from sqlalchemy.orm import Session
from .db import get_db, engine
from .models import User, UserCosmetic
from .platform_models import UserBlock, Notification
from .room_models import Room
from .cosmetic_leases import CosmeticLease
from .gift_bag_models import GIFT_BAG_TABLES, RAIN_MARKET_REGISTRY, GIFT_BAG_ACTIONS, GIFT_BAG_VALUES
from .gift_bag_core import inventory, BagError
from .gift_bag_transfer import transfer_market_item
from .gift_bag_redeem import redeem_market_item
from .gift_bag_value import backed_quantity, begin_send, complete_send
from .room_rain_market import market_catalog
from .room_rain_market_registry import get_market_item
from .moderation import require_feature
from .room_routes import GIFT_CATALOG, gift_visual, reject_ghost


class ShopGiftSeen(BaseModel):
    anchor: StrictInt = Field(ge=1, le=2147483647)


class ShopGiftRequest(BaseModel):
    request_id: str = Field(min_length=1, max_length=128)
    recipient_id: str = Field(min_length=1, max_length=64)
    item_key: str = Field(min_length=1, max_length=128)
    expected_price: StrictInt = Field(ge=1, le=1000000)


def shop_gift_guard():
    if os.environ.get(
        'SHOP_GIFT_PURCHASE_ENABLED', ''
    ).lower() != 'true':
        raise HTTPException(
            404,
            'Mağaza hediyesi henüz aktif değil.'
        )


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
    if os.environ.get('GIFT_BAG_API_ENABLED', '').lower() != 'true' or engine.dialect.name != 'postgresql':
        raise HTTPException(404, 'Hediye çantası henüz aktif değil.')


def register_auth(current_user):
    router = APIRouter(prefix='/v1/me/gift-bag', tags=['gift-bag'], dependencies=[Depends(guard)])

    @router.get('')
    def contents(db: Session = Depends(get_db), user: User = Depends(current_user)):
        items = []
        display_catalog = None
        for row in inventory(db, GIFT_BAG_TABLES, user.id):
            key = row['gift_key']
            if key.startswith('market:'):
                row.update(kind='market', entitlement=get_market_item(db, RAIN_MARKET_REGISTRY, key))
                if display_catalog is None:
                    display_catalog = market_catalog()
                display = display_catalog.get(key)
                if display is not None:
                    row['market_display'] = {k: display[k] for k in ('name', 'asset_url')}
            else:
                row.update(kind='gift', available=key in GIFT_CATALOG)
                if key in GIFT_CATALOG:
                    row['presentation'] = gift_visual(key)
                    row['sendable_quantity'] = min(row['quantity'], backed_quantity(db, GIFT_BAG_VALUES, user.id, key, GIFT_CATALOG[key])) if prepaid_enabled() else 0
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
            fresh = transfer_market_item(db, GIFT_BAG_TABLES, RAIN_MARKET_REGISTRY, User.__table__, sender_id=uid, recipient_id=rid, request_id=payload.request_id, item_key=payload.item_key, quantity=payload.quantity, normal_catalog=GIFT_CATALOG, value_table=GIFT_BAG_VALUES)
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

    @router.get('/market-gift/history')
    def market_gift_history(
        direction: str = 'received',
        limit: int = 50,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        import json
        from .system_data import LidyaLedger

        shop_gift_guard()

        if direction not in ('received', 'sent'):
            raise HTTPException(422, 'Invalid direction')

        limit = max(1, min(100, limit))
        uid = user.id
        actions = GIFT_BAG_ACTIONS
        ops = GIFT_BAG_TABLES.operations
        ledger = LidyaLedger.__table__

        if direction == 'received':
            query = select(
                actions.c.payload,
                actions.c.result,
                ops.c.created_at,
            ).select_from(
                ops.join(
                    actions,
                    actions.c.operation_id ==
                    func.substr(
                        ops.c.operation_id,
                        1,
                        func.length(ops.c.operation_id)-3,
                    ),
                )
            ).where(
                ops.c.user_id == uid,
                ops.c.delta == 1,
                ops.c.operation_id.like('shop-gift:%:in'),
            ).order_by(
                ops.c.created_at.desc(),
                ops.c.operation_id.desc(),
            )
        else:
            query = select(
                actions.c.payload,
                actions.c.result,
                ledger.c.created_at,
            ).select_from(
                ledger.join(
                    actions,
                    actions.c.operation_id ==
                    ledger.c.reference_id,
                )
            ).where(
                ledger.c.user_id == uid,
                ledger.c.operation == 'shop_gift_purchase',
                ledger.c.delta < 0,
            ).order_by(
                ledger.c.created_at.desc(),
                ledger.c.id.desc(),
            )

        rows = db.execute(
            query.limit(limit)
        ).mappings().all()

        items = []
        catalog = market_catalog()

        for row in rows:
            try:
                sender, recipient, key, price = json.loads(
                    row['payload']
                )
                result = json.loads(row['result'])
            except (ValueError, TypeError):
                continue

            if not isinstance(result, dict):
                continue

            if (
                result.get('delivery') != 'gift_bag'
                or result.get('recipient_id') != recipient
                or result.get('item_key') != key
                or result.get('spent') != price
            ):
                continue

            if direction == 'received':
                if recipient != uid:
                    continue
                peer = sender
            else:
                if sender != uid:
                    continue
                peer = recipient

            display = catalog.get(key, {})
            items.append({
                'direction': direction,
                'peer_id': peer,
                'item_name': (
                    result.get('item_name')
                    or display.get('name')
                    or 'Market hediyesi'
                ),
                'duration': result['duration'],
                'duration_unit': result['duration_unit'],
                'created_at': row['created_at'],
                **({'spent': price} if direction == 'sent' else {}),
            })

        ids = {item['peer_id'] for item in items}

        names = {
            account.id: account.nickname
            for account in db.scalars(
                select(User).where(
                    User.id.in_(ids),
                    User.is_active.is_(True),
                )
            )
        } if ids else {}

        for item in items:
            item['peer_name'] = names.get(
                item.pop('peer_id')
            )

        return {'items': items}

    @router.get('/market-gift/inbox')
    def market_gift_inbox(
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        shop_gift_guard()

        count, anchor = db.execute(
            select(
                func.count(Notification.id),
                func.max(Notification.id),
            ).where(
                Notification.user_id == user.id,
                Notification.kind == 'shop_gift',
                Notification.read.is_(False),
            )
        ).one()

        return {
            'unread': int(count or 0),
            'anchor': int(anchor or 0),
            'notifications_enabled': bool(
                user.notifications_enabled
            ),
        }

    @router.post('/market-gift/seen')
    def market_gift_seen(
        payload: ShopGiftSeen,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        shop_gift_guard()

        db.execute(
            update(Notification)
            .where(
                Notification.user_id == user.id,
                Notification.kind == 'shop_gift',
                Notification.read.is_(False),
                Notification.id <= payload.anchor,
            )
            .values(read=True)
        )

        db.commit()

        return {'ok': True}

    @router.get('/market-gift/status')
    def market_gift_status(
        user: User = Depends(current_user),
    ):
        shop_gift_guard()
        return {'enabled': True}

    @router.get('/market-gift/options')
    def market_gift_options(
        cosmetic_type: str,
        asset_key: str,
        user: User = Depends(current_user),
    ):
        shop_gift_guard()

        items = [
            item
            for item in market_catalog().values()
            if item['type'] == cosmetic_type
            and item['asset_key'] == asset_key
        ]

        return {
            'items': sorted(
                items,
                key=lambda i: i['duration']
            )
        }

    @router.post('/market-gift/purchase')
    def market_gift_purchase(
        payload: ShopGiftRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        shop_gift_guard()

        from .shop_gift_purchase import purchase_shop_gift
        from .system_data import LidyaLedger
        from .vip_spending import record_spend

        uid, rid = user.id, payload.recipient_id

        def authorize(db, item):

            target = db.scalar(
                select(User)
                .where(User.id == rid)
                .execution_options(populate_existing=True)
            )

            if target is None or not target.is_active:
                raise HTTPException(403, 'Alıcı bulunamadı.')

            reject_ghost(db, user, 'Hediye göndermek')
            reject_ghost(db, target, 'Hediye almak')

            require_feature(db, uid, [rid])

            blocked = db.scalar(
                select(UserBlock.id).where(
                    or_(
                        and_(
                            UserBlock.blocker_id == uid,
                            UserBlock.blocked_id == rid,
                        ),
                        and_(
                            UserBlock.blocker_id == rid,
                            UserBlock.blocked_id == uid,
                        ),
                    )
                )
            )

            if blocked is not None:
                raise HTTPException(
                    403,
                    'Bu kullanıcıya hediye gönderilemez.'
                )

            if item['type'] != 'room_wallpaper':

                owned = db.scalar(
                    select(UserCosmetic.id).where(
                        UserCosmetic.user_id == rid,
                        UserCosmetic.cosmetic_type == item['type'],
                        UserCosmetic.asset_key == item['asset_key'],
                    )
                )

                if owned is not None:
                    raise HTTPException(
                        409,
                        'Alıcı bu ürüne zaten süresiz sahip.'
                    )

        def on_paid(db, uid, price, op):
            record_spend(
                db,
                uid,
                price,
                'cosmetic',
                reference=op,
            )

        try:
            db.connection()
            market = market_catalog()

            result, fresh = purchase_shop_gift(
                db,
                GIFT_BAG_TABLES,
                RAIN_MARKET_REGISTRY,
                GIFT_BAG_ACTIONS,
                User.__table__,
                LidyaLedger.__table__,
                sender_id=uid,
                recipient_id=rid,
                request_id=payload.request_id,
                item_key=payload.item_key,
                expected_price=payload.expected_price,
                market=market,
                authorize=authorize,
                on_paid=on_paid,
            )

            if fresh:
                item = market[payload.item_key]
                duration = item['duration']
                unit = (
                    'ay'
                    if item['duration_unit'] == 'months'
                    else 'gün'
                )

                db.add(Notification(
                    user_id=rid,
                    kind='shop_gift',
                    title='Sana Hediye Geldi!',
                    body=(
                        f"{user.nickname} sana "
                        f"{item['name']} "
                        f"({duration} {unit}) gönderdi. "
                        "Hediyen çantana eklendi."
                    ),
                    read=False,
                ))

            db.commit()

        except ValueError as exc:
            db.rollback()
            raise HTTPException(409, str(exc)) from exc

        except Exception:
            db.rollback()
            raise

        return {**result, 'fresh': fresh}

    return router

def prepaid_enabled():
    return (engine.dialect.name == 'postgresql' and
            os.environ.get('GIFT_BAG_API_ENABLED', '').lower() == 'true' and
            os.environ.get('GIFT_BAG_PREPAID_SEND_ENABLED', '').lower() == 'true')


def authorize_prepaid(db, user, recipient):
    if not prepaid_enabled():
        raise HTTPException(404, 'Çantadan hediye gönderimi aktif değil.')
    reject_ghost(db, user, 'Hediye göndermek')
    uid = user.id
    if uid == recipient:
        raise HTTPException(403, 'Kendinize normal hediye gönderemezsiniz.')
    target = db.get(User, recipient)
    if target is None or not target.is_active:
        raise HTTPException(403, 'Alıcı bulunamadı.')
    reject_ghost(db, target, 'Hediye almak')
    require_feature(db, uid, [recipient])
    if db.scalar(select(UserBlock.id).where(or_(and_(UserBlock.blocker_id == uid, UserBlock.blocked_id == recipient), and_(UserBlock.blocker_id == recipient, UserBlock.blocked_id == uid)))) is not None:
        raise HTTPException(403, 'Bu kullanıcıya hediye gönderilemez.')


def take_prepaid(db, **kwargs):
    try:
        return begin_send(db, GIFT_BAG_TABLES, GIFT_BAG_VALUES, GIFT_BAG_ACTIONS, **kwargs)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(409, str(exc)) from exc


def finish_prepaid(db, op, result):
    complete_send(db, GIFT_BAG_ACTIONS, op, result)
