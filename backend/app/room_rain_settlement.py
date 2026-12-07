"""Atomic internal rain settlement.

No public grant endpoints.
No third rain category.
No automatic refund policy.
"""

import json
from collections import Counter

from sqlalchemy import (
    Table, Column, String, ForeignKey,
    DateTime, func, select,
)

from .gift_bag_core import (
    apply_change,
    insert_for,
    validate_id,
)

from .room_rain_sessions import (
    RainConflict,
    locked_session,
    require_transaction,
)


def define_settlements(metadata, sessions):
    return Table(
        "room_rain_settlements_v1",
        metadata,
        Column(
            "rain_id",
            ForeignKey(sessions.c.id),
            primary_key=True,
        ),
        Column(
            "created_at",
            DateTime(timezone=True),
            nullable=False,
            server_default=func.now(),
        ),
    )


def positive(value):
    if type(value) is not int or value <= 0:
        raise RainConflict("Invalid reward amount")
    return value


def validate_result(row, result):
    frozen = json.loads(row["payload"])

    if result["kind"] != row["kind"]:
        raise RainConflict("Reward kind mismatch")

    awards = result["awards"]
    count = result["participant_count"]

    if type(awards) is not dict:
        raise RainConflict("Invalid awards")

    if type(count) is not int or count < 0:
        raise RainConflict("Invalid participant count")

    if len(awards) > min(15, count):
        raise RainConflict("Winner limit exceeded")

    for uid in awards:
        validate_id(uid, 64)

    if not awards:
        if count != 0:
            raise RainConflict("Missing awards")
        return False

    if row["kind"] == "coin":
        if result["pool"] != frozen["pool"]:
            raise RainConflict("Pool mismatch")

        total = sum(
            positive(amount)
            for amount in awards.values()
        )

        if total != frozen["pool"]:
            raise RainConflict("Pool mismatch")

        return True

    if row["kind"] != "gift":
        raise RainConflict("Unknown rain kind")

    expected = Counter()
    actual = Counter()

    for item in frozen["items"]:
        key = (
            item["kind"],
            item["key"],
            item["price"],
        )
        expected[key] += positive(item["quantity"])

    for items in awards.values():
        if not items:
            raise RainConflict("Missing gift rewards")

        for item in items:
            if item["kind"] not in ("coin", "gift"):
                raise RainConflict("Invalid reward kind")

            key = (
                item["kind"],
                item["key"],
                positive(item["price"]),
            )

            actual[key] += positive(
                item["quantity"]
            )

    if expected != actual:
        raise RainConflict("Gift allocation mismatch")

    total = sum(
        key[2] * quantity
        for key, quantity in actual.items()
    )

    if (
        total != frozen["total"]
        or total != result["total"]
        or sum(actual.values()) != frozen["units"]
        or sum(actual.values()) != result["units"]
    ):
        raise RainConflict("Chest total mismatch")

    return True


def settle_rain(
    db,
    rain_tables,
    settlement_table,
    bag_tables,
    *,
    rain_id,
    credit_coin,
    record_gift_value=None,
):
    """Settle a previously committed reward plan.

    credit_coin must use the same database transaction.
    It must not commit or make external side effects.
    """

    if not callable(credit_coin):
        raise ValueError("Wallet service required")

    require_transaction(db)

    with db.begin_nested():
        row = locked_session(
            db, rain_tables, rain_id
        )

        if row["status"] != "planned":
            raise RainConflict("Rain not planned")

        result = json.loads(row["result"])

        existing = db.scalar(
            select(settlement_table.c.rain_id)
            .where(
                settlement_table.c.rain_id == rain_id
            )
        )

        if existing is not None:
            return result, False

        if not validate_result(row, result):
            # No automatic refund or reward destruction.
            # Keep the funded session recoverable.
            raise RainConflict(
                "Empty rain requires refund policy"
            )

        _, entries = rain_tables

        participants = set(db.scalars(
            select(entries.c.user_id).where(
                entries.c.rain_id == rain_id
            )
        ))

        if (
            len(participants) !=
            result["participant_count"]
            or not set(result["awards"]).issubset(
                participants
            )
        ):
            raise RainConflict("Invalid winner roster")

        db.execute(
            insert_for(db, settlement_table)
            .values(rain_id=rain_id)
        )

        for index, uid in enumerate(
            sorted(result["awards"])
        ):
            reward = result["awards"][uid]

            if row["kind"] == "coin":
                credit_coin(
                    db, uid, reward,
                    f"rain:{rain_id}:{index}:coin",
                )
                continue

            coins = 0
            gifts = Counter()

            for item in reward:
                if item["kind"] == "coin":
                    coins += (
                        item["price"]
                        * item["quantity"]
                    )
                else:
                    gifts[item["key"]] += (
                        item["quantity"]
                    )

            if coins:
                credit_coin(
                    db, uid, coins,
                    f"rain:{rain_id}:{index}:coin",
                )

            for number, key in enumerate(
                sorted(gifts)
            ):
                apply_change(
                    db,
                    bag_tables,
                    operation_id=(
                        f"rain:{rain_id}:"
                        f"{index}:gift:{number}"
                    ),
                    user_id=uid,
                    gift_key=key,
                    delta=gifts[key],
                )

            if record_gift_value is not None:
                for item in reward:
                    if item['kind'] == 'gift' and not item['key'].startswith('market:'):
                        record_gift_value(db, uid, item['key'], item['price'], item['quantity'])

        return result, True
