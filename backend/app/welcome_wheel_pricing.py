"""V4 permanent premium collection pricing."""

from .welcome_wheel_rotation import WHEELS
from .welcome_wheel_rewards import rewards_for_wheel

PRICE_MULTIPLIER = 2
COLLECTION_SIZE = 5
MAX_PRICE = 1600000
MIN_START_PRICE = 1000
MAX_START_PRICE = 100000

START_PRICES = {
    "male_bronze": 10000,
    "female_bronze": 10000,
    "male_silver": 20000,
    "female_silver": 20000,
    "male_gold": 30000,
    "female_gold": 30000,
    "male_dragon": 50000,
    "female_phoenix": 50000,
    "male_conqueror": 100000,
    "female_empress": 100000,
}


def starting_price(wheel):
    if wheel not in START_PRICES:
        raise ValueError("Invalid wheel")

    return START_PRICES[wheel]


def price_for_count(wheel, completed_spins, base_price=None):
    base = starting_price(wheel)

    if base_price is not None:
        if (
            type(base_price) is not int
            or not MIN_START_PRICE <= base_price <= MAX_START_PRICE
        ):
            raise ValueError("Invalid starting price")

        base = base_price

    if (
        type(completed_spins) is not int
        or completed_spins < 0
        or completed_spins > COLLECTION_SIZE
    ):
        raise ValueError("Invalid collection progress")

    if completed_spins == COLLECTION_SIZE:
        return None

    return base * (
        PRICE_MULTIPLIER ** completed_spins
    )


def owned_keys_for(wheel, owned_keys):
    starting_price(wheel)

    allowed = {
        item["asset_key"]
        for item in rewards_for_wheel(wheel)
    }

    keys = list(owned_keys)

    if len(keys) != len(set(keys)):
        raise ValueError("Duplicate ownership records")

    if not set(keys).issubset(allowed):
        raise ValueError("Invalid collection ownership")

    return set(keys)


def collection_quote(wheel, owned_keys, base_price=None):
    owned = owned_keys_for(wheel, owned_keys)

    count = len(owned)

    current = price_for_count(wheel, count, base_price)

    following = (
        price_for_count(wheel, count+1, base_price)
        if count < COLLECTION_SIZE
        else None
    )

    return {
        "wheel": wheel,
        "gender": WHEELS[wheel],
        "currency": "LIDYA",
        "starting_price": price_for_count(wheel, 0, base_price),
        "price_multiplier": PRICE_MULTIPLIER,
        "completed_spins": count,
        "owned_count": count,
        "collection_size": COLLECTION_SIZE,
        "owned_assets": sorted(owned),
        "remaining_rewards": COLLECTION_SIZE-count,
        "current_price": current,
        "next_price": following,
        "completed": count == COLLECTION_SIZE,
        "price_available": current is not None,
        "permanent": True,
        "reward_duration_days": None,
        "price_reset": False,
        "free_spins": 0,
    }


def paid_slots_for(wheel, config, owned_keys=()):
    from .welcome_wheel import premium_slots_for

    owned = owned_keys_for(wheel, owned_keys)

    slots = [
        slot
        for slot in premium_slots_for(wheel, config)
        if slot["asset_key"] not in owned
    ]

    total = sum(slot["weight"] for slot in slots)

    return [
        {
            **slot,
            "duration_days": None,
            "permanent": True,
            "probability": slot["weight"]/total,
        }
        for slot in slots
    ]


def wheels_for_gender(gender):
    return tuple(
        wheel
        for wheel, collection in WHEELS.items()
        if collection == gender
    )
