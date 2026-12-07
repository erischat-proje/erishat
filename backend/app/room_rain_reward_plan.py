"""Server-authoritative reward planning.

No wallet writes, purchases or client-authorized grants.
The caller must persist the plan before settlement.
"""

from collections import Counter
from secrets import SystemRandom

from .room_rain_allocation import (
    allocate_coin_rain,
    MAX_WINNERS,
)

_RNG = SystemRandom()

MAX_LINES = 50
MAX_UNITS = 1000
MAX_PRICE = 1_000_000
MAX_TOTAL = 1_000_000_000


def integer(value, limit):
    if (
        type(value) is not int
        or value < 1
        or value > limit
    ):
        raise ValueError("Invalid reward quantity or price")

    return value


def participants(ids):
    if not isinstance(ids, (list, tuple)):
        raise ValueError("Invalid participant roster")

    if len(ids) > 4096:
        raise ValueError("Participant limit exceeded")

    for uid in ids:
        if (
            type(uid) is not str
            or not uid
            or uid.strip() != uid
            or len(uid) > 64
        ):
            raise ValueError("Invalid participant")

    return list(dict.fromkeys(ids))


def select_winners(ids, limit=MAX_WINNERS):
    users = participants(ids)

    if type(limit) is not int or not 1 <= limit <= MAX_WINNERS:
        raise ValueError("Invalid winner limit")

    if len(users) > limit:
        users = _RNG.sample(users, limit)

    return users


def normalize_chest(lines, catalog):
    """Resolve gift prices from the trusted server catalogue."""

    if not isinstance(lines, (list, tuple)):
        raise ValueError("Invalid chest")

    if not 1 <= len(lines) <= MAX_LINES:
        raise ValueError("Invalid chest size")

    rewards = Counter()
    units = 0
    total = 0

    for line in lines:
        if type(line) is not dict:
            raise ValueError("Invalid reward")

        kind = line.get("kind")
        quantity = integer(
            line.get("quantity"), MAX_UNITS
        )

        if kind == "coin":
            if set(line) != {
                "kind", "price", "quantity"
            }:
                raise ValueError("Invalid coin reward")

            price = integer(
                line["price"], MAX_PRICE
            )

            key = "lidya"

        elif kind == "gift":
            if set(line) != {
                "kind", "gift_key", "quantity"
            }:
                raise ValueError("Invalid gift reward")

            key = line["gift_key"]

            if (
                type(key) is not str
                or not key
                or len(key) > 128
                or key not in catalog
            ):
                raise ValueError("Unknown gift")

            price = integer(
                catalog[key], MAX_PRICE
            )

        else:
            raise ValueError("Unknown reward kind")

        units += quantity
        total += price * quantity

        if units > MAX_UNITS or total > MAX_TOTAL:
            raise ValueError("Chest limit exceeded")

        rewards[(kind, key, price)] += quantity

    return {
        "units": units,
        "total": total,
        "items": [
            {
                "kind": kind,
                "key": key,
                "price": price,
                "quantity": quantity,
            }
            for (kind, key, price), quantity
            in sorted(rewards.items())
        ],
    }


def plan_coin(pool, ids):
    winners = select_winners(ids)

    return allocate_coin_rain(
        pool,
        winners,
    )


def plan_chest(lines, catalog, ids):
    chest = normalize_chest(lines, catalog)

    tickets = []

    for reward in chest["items"]:
        ticket = (
            reward["kind"],
            reward["key"],
            reward["price"],
        )

        tickets.extend(
            [ticket] * reward["quantity"]
        )

    winners = select_winners(
        ids,
        min(MAX_WINNERS, len(tickets)),
    )

    if not winners:
        return {
            "total": chest["total"],
            "units": chest["units"],
            "awards": {},
        }

    _RNG.shuffle(winners)
    _RNG.shuffle(tickets)

    awards = {
        uid: Counter()
        for uid in winners
    }

    for index, ticket in enumerate(tickets):
        if index < len(winners):
            uid = winners[index]
        else:
            uid = _RNG.choice(winners)

        awards[uid][ticket] += 1

    return {
        "total": chest["total"],
        "units": chest["units"],
        "awards": {
            uid: [
                {
                    "kind": kind,
                    "key": key,
                    "price": price,
                    "quantity": quantity,
                }
                for (kind, key, price), quantity
                in sorted(items.items())
            ]
            for uid, items in awards.items()
        },
    }
