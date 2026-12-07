"""Persistent gift bag tables registered with application metadata."""

from .db import Base
from .gift_bag_core import define_gift_bag_tables

GIFT_BAG_TABLES = define_gift_bag_tables(Base.metadata)
