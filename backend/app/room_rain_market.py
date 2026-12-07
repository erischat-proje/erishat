"""Server-authoritative rain market catalogue."""

import json
from hashlib import sha256

ROOM_DAYS = {1: 1, 7: 5, 30: 18}


def eligible(item):
    return not (
        item.get("vip")
        or item.get("free")
        or item.get("task_only")
        or item.get("relationship")
        or item.get("vip_level")
        or item.get("tier") not in (
            None, "normal", "standard"
        )
    )


def market_key(kind, asset, unit, duration):
    raw = json.dumps(
        [kind, asset, unit, duration],
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf-8")

    return "market:" + sha256(raw).hexdigest()


def build_market(items, walls, months, prices):
    result = {}

    def add(item, kind, asset, unit, duration, price):
        if type(price) is not int:
            raise ValueError("Invalid market price")

        if not 1 <= price <= 1000000:
            raise ValueError("Invalid market price")

        key = market_key(
            kind, asset, unit, duration
        )

        row = {
            "key": key,
            "type": kind,
            "asset_key": asset,
            "duration": duration,
            "duration_unit": unit,
            "price": price,
            "gender": item.get("gender"),
            "name": item.get("name") or asset,
            "asset_url": (
                item.get("asset_url")
                or item.get("asset")
                or asset
            ),
        }

        if key in result and result[key] != row:
            raise ValueError("Market identity conflict")

        result[key] = row

    for item in items:
        if not eligible(item):
            continue

        kind = item["type"]

        if kind not in prices:
            continue

        if len(months) != len(prices[kind]):
            raise ValueError("Invalid rental prices")

        for duration, price in zip(
            months, prices[kind]
        ):
            add(
                item, kind, item["asset_key"],
                "months", duration, price,
            )

    for item in walls:
        if not eligible(item):
            continue

        if not item.get("room_only"):
            continue

        base = item["price"]

        if type(base) is not int or base <= 0:
            raise ValueError("Invalid wallpaper price")

        for days, multiplier in ROOM_DAYS.items():
            add(
                item, "room_wallpaper",
                item["key"], "days",
                days, base * multiplier,
            )

    return result


def market_catalog():
    from .cosmetics import catalog
    from .wallpapers import catalog as walls
    from .cosmetic_leases import MONTHS, PRICES

    return build_market(
        catalog(), walls(), MONTHS, PRICES
    )


def combine_catalog(gifts, market):
    result = dict(gifts)

    if any(key.startswith("market:") for key in result):
        raise ValueError("Reserved market namespace")

    for key, item in market.items():
        if not key.startswith("market:"):
            raise ValueError("Invalid market identity")

        if item["key"] != key:
            raise ValueError("Market identity mismatch")

        result[key] = item["price"]

    return result
