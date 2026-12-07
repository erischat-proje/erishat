"""Persistent market reward identities."""

from sqlalchemy import (
    Table, Column, String, Integer,
    DateTime, CheckConstraint, func, select,
)

from .gift_bag_core import insert_for
from .room_rain_sessions import require_transaction
from .room_rain_market import market_key

PERSONAL_TYPES = {
    "avatar", "frame", "bubble",
    "entrance", "profile",
}


class MarketRegistryError(ValueError):
    pass


def define_market_registry(metadata):
    return Table(
        "room_rain_market_registry_v1",
        metadata,

        Column(
            "key", String(128),
            primary_key=True,
        ),
        Column(
            "type", String(32),
            nullable=False,
        ),
        Column(
            "asset_key", String(255),
            nullable=False,
        ),
        Column(
            "duration_unit", String(8),
            nullable=False,
        ),
        Column(
            "duration", Integer,
            nullable=False,
        ),
        Column("gender", String(16)),

        Column(
            "created_at",
            DateTime(timezone=True),
            server_default=func.now(),
            nullable=False,
        ),

        CheckConstraint(
            "duration > 0",
            name="ck_rain_market_duration",
        ),
    )


def identity(item):
    kind = item["type"]
    asset = item["asset_key"]
    unit = item["duration_unit"]
    duration = item["duration"]
    gender = item.get("gender")

    if type(asset) is not str or not asset:
        raise MarketRegistryError("Invalid asset")

    if len(asset) > 255:
        raise MarketRegistryError("Invalid asset")

    if gender not in (None, "male", "female"):
        raise MarketRegistryError("Invalid gender")

    if type(duration) is not int:
        raise MarketRegistryError("Invalid duration")

    if kind in PERSONAL_TYPES:
        valid = (
            unit == "months"
            and duration in (1, 3, 6, 12)
        )
    elif kind == "room_wallpaper":
        valid = (
            unit == "days"
            and duration in (1, 7, 30)
        )
    else:
        valid = False

    if not valid:
        raise MarketRegistryError("Invalid entitlement")

    key = market_key(
        kind, asset, unit, duration
    )

    if item["key"] != key:
        raise MarketRegistryError("Identity mismatch")

    return {
        "key": key,
        "type": kind,
        "asset_key": asset,
        "duration_unit": unit,
        "duration": duration,
        "gender": gender,
    }


def register_market_item(db, table, item):
    require_transaction(db)

    row = identity(item)

    inserted = db.execute(
        insert_for(db, table)
        .values(**row)
        .on_conflict_do_nothing(
            index_elements=[table.c.key]
        )
        .returning(table.c.key)
    ).scalar_one_or_none()

    if inserted is not None:
        return True

    previous = db.execute(
        select(table).where(
            table.c.key == row["key"]
        )
    ).mappings().one()

    if any(
        previous[k] != v
        for k, v in row.items()
    ):
        raise MarketRegistryError(
            "Persistent identity conflict"
        )

    return False


def get_market_item(db, table, key):
    row = db.execute(
        select(table).where(table.c.key == key)
    ).mappings().one_or_none()

    if row is None:
        raise MarketRegistryError(
            "Unknown market entitlement"
        )

    return identity(dict(row))
