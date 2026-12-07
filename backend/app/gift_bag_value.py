"""Price-backed ordinary gift stock. No client-supplied value or grant."""
import json
from hashlib import sha256
from sqlalchemy import Table, Column, String, BigInteger, ForeignKey, CheckConstraint, select, update
from .gift_bag_core import insert_for, apply_change, validate_id, BagError, MAX_STOCK
from .room_rain_sessions import require_transaction


def define_values(metadata):
    return Table('gift_bag_values_v1', metadata,
                 Column('user_id', String(64), ForeignKey('users.id', ondelete='CASCADE'), primary_key=True),
                 Column('gift_key', String(128), primary_key=True),
                 Column('unit_price', BigInteger, primary_key=True),
                 Column('quantity', BigInteger, nullable=False),
                 CheckConstraint('unit_price > 0 AND unit_price <= 1000000'),
                 CheckConstraint('quantity >= 0 AND quantity <= 1000000000'))


def ordinary(key):
    validate_id(key, 128)
    if key.startswith('market:'):
        raise BagError('Ordinary gift required')


def validate_amount(price, quantity):
    if type(price) is not int or not 1 <= price <= 1000000 or type(quantity) is not int or not 1 <= quantity <= 1000:
        raise BagError('Invalid gift backing')


def add_value(db, values, uid, key, price, quantity):
    require_transaction(db)
    validate_id(uid, 64)
    ordinary(key)
    validate_amount(price, quantity)
    stmt = insert_for(db, values).values(user_id=uid, gift_key=key, unit_price=price, quantity=quantity)
    stmt = stmt.on_conflict_do_update(index_elements=[values.c.user_id, values.c.gift_key, values.c.unit_price],
        set_={'quantity': values.c.quantity + quantity}, where=values.c.quantity <= MAX_STOCK - quantity)
    if db.execute(stmt.returning(values.c.quantity)).scalar_one_or_none() is None:
        raise BagError('Gift backing limit exceeded')


def remove_value(db, values, uid, key, price, quantity):
    require_transaction(db)
    ordinary(key)
    validate_amount(price, quantity)
    stmt = update(values).where(values.c.user_id == uid, values.c.gift_key == key,
        values.c.unit_price == price, values.c.quantity >= quantity).values(quantity=values.c.quantity - quantity)
    if db.execute(stmt.returning(values.c.quantity)).scalar_one_or_none() is None:
        raise BagError('Gift price backing unavailable; stock retained')


def move_value(db, values, sender, recipient, key, quantity):
    """Called once, after both user locks and stock movement, in same transaction.

    Legacy unbacked stock can move but can never acquire price backing.
    """
    require_transaction(db)
    ordinary(key)
    remaining = quantity
    rows = db.execute(select(values.c.unit_price, values.c.quantity).where(values.c.user_id == sender,
        values.c.gift_key == key, values.c.quantity > 0).order_by(values.c.unit_price).with_for_update()).all()
    for price, count in rows:
        n = min(remaining, count)
        if not n:
            break
        remove_value(db, values, sender, key, price, n)
        add_value(db, values, recipient, key, price, n)
        remaining -= n


def backed_quantity(db, values, uid, key, price):
    return db.scalar(select(values.c.quantity).where(values.c.user_id == uid, values.c.gift_key == key,
        values.c.unit_price == price)) or 0


def begin_send(db, bag, values, actions, *, uid, recipient, request_id, scope, key, price, quantity):
    """Caller holds sorted sender and recipient locks; completes action in same transaction."""
    require_transaction(db)
    validate_id(uid, 64)
    validate_id(recipient, 64)
    validate_id(request_id, 128)
    ordinary(key)
    validate_amount(price, quantity)
    if uid == recipient:
        raise BagError('Self gift denied')
    op = 'bag-send:' + sha256(json.dumps([uid, request_id], separators=(',', ':')).encode()).hexdigest()
    # Price is intentionally absent from request identity: a committed retry
    # must not spend again when the catalogue price changes.
    signature = json.dumps([uid, recipient, scope, key, quantity], ensure_ascii=False, separators=(',', ':'))
    with db.begin_nested():
        fresh = db.execute(insert_for(db, actions).values(operation_id=op, payload=signature, result='')
            .on_conflict_do_nothing(index_elements=[actions.c.operation_id]).returning(actions.c.operation_id)).scalar_one_or_none()
        if fresh is None:
            row = db.execute(select(actions).where(actions.c.operation_id == op)).mappings().one()
            if row['payload'] != signature or not row['result']:
                raise BagError('Gift request conflict')
            return op, json.loads(row['result'])
        remove_value(db, values, uid, key, price, quantity)
        if not apply_change(db, bag, operation_id=op+':out', user_id=uid, gift_key=key, delta=-quantity):
            raise BagError('Unexpected gift stock replay')
        return op, None


def complete_send(db, actions, op, result):
    require_transaction(db)
    if db.execute(update(actions).where(actions.c.operation_id == op, actions.c.result == '')
                  .values(result=json.dumps(result, ensure_ascii=False)).returning(actions.c.operation_id)).scalar_one_or_none() is None:
        raise BagError('Gift action completion conflict')
