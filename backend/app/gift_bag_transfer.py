"""Atomic internal market entitlement transfer."""

import json
from hashlib import sha256

from sqlalchemy import select

from .gift_bag_core import (
    apply_change,
    validate_id,
)

from .room_rain_sessions import require_transaction

from .room_rain_market_registry import get_market_item


class TransferError(ValueError):
    pass


def transfer_market_item(
    db, bag, registry, users, *,
    sender_id,
    recipient_id,
    request_id,
    item_key,
    quantity=1,
    normal_catalog=None,
    value_table=None,
):
    require_transaction(db)

    validate_id(sender_id, 64)
    validate_id(recipient_id, 64)
    validate_id(request_id, 128)
    validate_id(item_key, 128)

    if sender_id == recipient_id:
        raise TransferError("Self transfer denied")

    if (
        type(quantity) is not int
        or not 1 <= quantity <= 1000
    ):
        raise TransferError("Invalid quantity")

    is_market = item_key.startswith("market:")
    if not is_market and (normal_catalog is None or item_key not in normal_catalog):
        raise TransferError("Unknown or unavailable gift")

    raw = json.dumps(
        [sender_id, request_id],
        separators=(",", ":"),
    ).encode("utf-8")

    operation = (
        "bag-transfer:" + sha256(raw).hexdigest()
    )

    with db.begin_nested():

        if is_market:
            get_market_item(db, registry, item_key)

        ids = sorted([
            sender_id, recipient_id
        ])

        for uid in ids:
            active = db.scalar(
                select(users.c.id)
                .where(
                    users.c.id == uid,
                    users.c.is_active.is_(True),
                )
                .with_for_update()
            )

            if active is None:
                raise TransferError(
                    "User unavailable"
                )

        removed = apply_change(
            db, bag,
            operation_id=operation + ":out",
            user_id=sender_id,
            gift_key=item_key,
            delta=-quantity,
        )

        added = apply_change(
            db, bag,
            operation_id=operation + ":in",
            user_id=recipient_id,
            gift_key=item_key,
            delta=quantity,
        )

        if removed != added:
            raise TransferError(
                "Transfer state conflict"
            )

        if removed and not is_market and value_table is not None:
            from .gift_bag_value import move_value
            move_value(db, value_table, sender_id, recipient_id, item_key, quantity)

        return removed
