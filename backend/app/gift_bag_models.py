"""Persistent gift bag tables registered with application metadata."""

from .db import Base
from .gift_bag_core import define_gift_bag_tables

GIFT_BAG_TABLES = define_gift_bag_tables(Base.metadata)


from .room_rain_sessions import define_tables
from .room_rain_settlement import define_settlements

RAIN_TABLES = define_tables(Base.metadata)

RAIN_SETTLEMENTS = define_settlements(
    Base.metadata,
    RAIN_TABLES[0],
)


from .room_rain_wallet import define_wallet_operations

RAIN_WALLET_OPERATIONS = define_wallet_operations(
    Base.metadata,
    RAIN_TABLES[0],
)


from .room_rain_market_registry import (
    define_market_registry,
)

RAIN_MARKET_REGISTRY = define_market_registry(
    Base.metadata
)

from .gift_bag_redeem import define_actions

GIFT_BAG_ACTIONS = define_actions(Base.metadata)

from .gift_bag_value import define_values

GIFT_BAG_VALUES = define_values(Base.metadata)
