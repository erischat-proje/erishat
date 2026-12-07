"""Prepaid market entitlements; no purchase or wallet mutation."""
import json
from hashlib import sha256
from calendar import monthrange
from datetime import datetime, timedelta, timezone
from sqlalchemy import Table, Column, String, Text, select, update
from .gift_bag_core import apply_change, insert_for, validate_id
from .room_rain_sessions import require_transaction
from .room_rain_market_registry import get_market_item, identity

class RedeemError(ValueError):
    pass


def define_actions(metadata):
    return Table('gift_bag_actions_v1', metadata,
                 Column('operation_id', String(128), primary_key=True),
                 Column('payload', Text, nullable=False),
                 Column('result', Text, nullable=False))


def utc(dt):
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def extend(dt, unit, duration):
    if unit == 'days':
        return dt + timedelta(days=duration)
    m = dt.month - 1 + duration
    y, m = dt.year + m // 12, m % 12 + 1
    return dt.replace(year=y, month=m, day=min(dt.day, monthrange(y, m)[1]))


def redeem_market_item(db, bag, registry, actions, users, cosmetics,
                       leases, rooms, room_leases, *, user_id, request_id,
                       item_key, room_id=None, market, now=None):
    require_transaction(db)
    validate_id(user_id, 64)
    validate_id(request_id, 128)
    validate_id(item_key, 128)
    if room_id is not None:
        validate_id(room_id, 64)
    if not item_key.startswith('market:'):
        raise RedeemError('Market item required')
    op = 'bag-use:' + sha256(json.dumps([user_id, request_id], separators=(',', ':')).encode()).hexdigest()
    payload = json.dumps([user_id, item_key, room_id], separators=(',', ':'))
    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        raise RedeemError('Invalid time')
    with db.begin_nested():
        user = db.execute(select(users).where(users.c.id == user_id, users.c.is_active.is_(True)).with_for_update()).mappings().one_or_none()
        if user is None:
            raise RedeemError('User unavailable')
        inserted = db.execute(insert_for(db, actions).values(operation_id=op, payload=payload, result='').on_conflict_do_nothing(index_elements=[actions.c.operation_id]).returning(actions.c.operation_id)).scalar_one_or_none()
        if inserted is None:
            previous = db.execute(select(actions).where(actions.c.operation_id == op)).mappings().one()
            if previous['payload'] != payload or not previous['result']:
                raise RedeemError('Action conflict')
            return json.loads(previous['result']), False
        item = get_market_item(db, registry, item_key)
        current = market.get(item_key)
        if current is None or identity(current) != item:
            raise RedeemError('Item unavailable; stock retained')
        style = 'male' if user['gender'] == 'male' else 'female'
        if item['gender'] not in (None, style):
            raise RedeemError('Item not compatible; stock retained')
        kind, asset = item['type'], item['asset_key']
        if kind == 'room_wallpaper':
            if not room_id:
                raise RedeemError('Room required')
            room = db.execute(select(rooms).where(rooms.c.id == room_id, rooms.c.owner_id == user_id, rooms.c.is_active.is_(True)).with_for_update()).mappings().one_or_none()
            if room is None:
                raise RedeemError('Room owner required')
            table, end = room_leases, 'paid_until'
            keys = {'room_id': room_id, 'asset_key': asset}
        else:
            if room_id is not None:
                raise RedeemError('Unexpected room')
            if db.scalar(select(cosmetics.c.user_id).where(cosmetics.c.user_id == user_id, cosmetics.c.cosmetic_type == kind, cosmetics.c.asset_key == asset)) is not None:
                raise RedeemError('Already owned permanently; stock retained')
            table, end = leases, 'expires_at'
            keys = {'user_id': user_id, 'cosmetic_type': kind, 'asset_key': asset}
        conditions = [table.c[k] == v for k, v in keys.items()]
        prior = db.execute(select(table.c[end]).where(*conditions).with_for_update()).scalar_one_or_none()
        until = extend(max(now, utc(prior)) if prior else now, item['duration_unit'], item['duration'])
        if not apply_change(db, bag, operation_id=op+':out', user_id=user_id, gift_key=item_key, delta=-1):
            raise RedeemError('Unexpected stock replay')
        if prior is None:
            db.execute(table.insert().values(**keys, **{end: until}))
        else:
            db.execute(update(table).where(*conditions).values(**{end: until}))
        result = {'item_key': item_key, 'type': kind, 'asset_key': asset, 'room_id': room_id, 'expires_at': until.isoformat()}
        db.execute(update(actions).where(actions.c.operation_id == op).values(result=json.dumps(result)))
        return result, True
