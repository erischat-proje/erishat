"""Atomic store gift purchase and existing bag delivery."""

import json
from hashlib import sha256

from sqlalchemy import select, update

from .gift_bag_core import (
    apply_change,
    insert_for,
    validate_id,
    BagError,
)
from .room_rain_sessions import require_transaction
from .room_rain_market_registry import register_market_item


def purchase_shop_gift(
    db, bag, registry, actions, users, ledger,
    *,
    sender_id,
    recipient_id,
    request_id,
    item_key,
    expected_price,
    market,
    authorize,
    on_paid,
):
    require_transaction(db)

    validate_id(sender_id, 64)
    validate_id(recipient_id, 64)
    validate_id(request_id, 128)
    validate_id(item_key, 128)

    if sender_id == recipient_id:
        raise BagError("Self gift denied")

    if not item_key.startswith("market:"):
        raise BagError("Invalid market item")

    if (
        type(expected_price) is not int
        or not 1 <= expected_price <= 1000000
    ):
        raise BagError("Invalid expected price")

    op = "shop-gift:" + sha256(
        json.dumps(
            [sender_id, request_id],
            separators=(",", ":"),
        ).encode()
    ).hexdigest()

    signature = json.dumps(
        [sender_id, recipient_id, item_key, expected_price],
        separators=(",", ":"),
    )

    with db.begin_nested():

        accounts = {}

        for uid in sorted([sender_id, recipient_id]):

            row = db.execute(
                select(users)
                .where(
                    users.c.id == uid,
                    users.c.is_active.is_(True),
                )
                .with_for_update()
            ).mappings().one_or_none()

            if row is None:
                raise BagError("User unavailable")

            accounts[uid] = row

        fresh = db.execute(
            insert_for(db, actions)
            .values(
                operation_id=op,
                payload=signature,
                result="",
            )
            .on_conflict_do_nothing(
                index_elements=[actions.c.operation_id]
            )
            .returning(actions.c.operation_id)
        ).scalar_one_or_none()

        if fresh is None:

            previous = db.execute(
                select(actions).where(
                    actions.c.operation_id == op
                )
            ).mappings().one()

            if (
                previous["payload"] != signature
                or not previous["result"]
            ):
                raise BagError("Purchase request conflict")

            return json.loads(previous["result"]), False

        item = market.get(item_key)

        if item is None or item.get("key") != item_key:
            raise BagError("Market item unavailable")

        price = item["price"]

        if type(price) is not int or price != expected_price:
            raise BagError("Market price changed")

        target = accounts[recipient_id]

        style = (
            "male"
            if target["gender"] == "male"
            else "female"
        )

        if item.get("gender") not in (None, style):
            raise BagError("Recipient incompatible")

        authorize(db, item)

        register_market_item(db, registry, item)

        balance = db.execute(
            update(users)
            .where(
                users.c.id == sender_id,
                users.c.lidya >= price,
                users.c.is_active.is_(True),
            )
            .values(
                lidya=users.c.lidya - price
            )
            .returning(users.c.lidya)
        ).scalar_one_or_none()

        if balance is None:
            raise BagError("Insufficient Lidya balance")

        db.execute(
            ledger.insert().values(
                user_id=sender_id,
                delta=-price,
                balance_after=balance,
                operation="shop_gift_purchase",
                actor_id=sender_id,
                reference_id=op,
                details=signature,
            )
        )

        delivered = apply_change(
            db,
            bag,
            operation_id=op + ":in",
            user_id=recipient_id,
            gift_key=item_key,
            delta=1,
        )

        if not delivered:
            raise BagError("Unexpected delivery replay")

        db.expire_all()

        on_paid(db, sender_id, price, op)

        result = {
            "ok": True,
            "recipient_id": recipient_id,
            "item_key": item_key,
            "duration": item["duration"],
            "duration_unit": item["duration_unit"],
            "spent": price,
            "balance": balance,
            "delivery": "gift_bag",
            "item_name": item.get("name") or item["asset_key"],
            "cosmetic_type": item["type"],
        }

        db.execute(
            update(actions)
            .where(
                actions.c.operation_id == op
            )
            .values(
                result=json.dumps(result)
            )
        )

        return result, True
