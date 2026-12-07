"""Trusted market rain purchase integration."""

from .room_rain_market import (
    combine_catalog,
)
from .room_rain_market_registry import (
    register_market_item,
    get_market_item,
)
from .room_rain_reward_plan import normalize_chest
from .room_rain_sessions import require_transaction


def create_catalog_rain(
    db, registry, *,
    gifts, market, create,
    kind, payload, **kwargs,
):
    require_transaction(db)

    if kind not in ("coin", "gift"):
        raise ValueError("Invalid rain category")

    catalog = combine_catalog(gifts, market)

    with db.begin_nested():

        if kind == "gift":
            frozen = normalize_chest(
                payload, catalog
            )

            keys = sorted({
                item["key"]
                for item in frozen["items"]
                if item["kind"] == "gift"
                and item["key"].startswith("market:")
            })

            for key in keys:
                register_market_item(
                    db, registry, market[key]
                )

        return create(
            kind=kind,
            payload=payload,
            catalog=catalog,
            **kwargs,
        )


def verify_market_rewards(
    db, registry, frozen,
):
    for item in frozen.get("items", []):
        if (
            item["kind"] == "gift"
            and item["key"].startswith("market:")
        ):
            get_market_item(
                db, registry, item["key"]
            )
