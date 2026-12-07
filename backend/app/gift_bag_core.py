"""Internal gift inventory foundation.

No public grant endpoint, wallet mutation or automatic settlement.
All operations belong to the caller's transaction.
"""

from dataclasses import dataclass

from sqlalchemy import (
    Table, Column, String, BigInteger,
    ForeignKey, CheckConstraint,
    DateTime, func, select, update,
)

from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

MAX_STOCK = 1_000_000_000
MAX_OPERATION = 1000


class BagError(ValueError):
    pass


class BagConflict(BagError):
    pass


class BagInsufficient(BagError):
    pass


@dataclass(frozen=True)
class GiftBagTables:
    items: Table
    operations: Table


def define_gift_bag_tables(metadata):
    items = Table(
        "room_gift_bag_items",
        metadata,

        Column(
            "user_id",
            String(64),
            ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),

        Column(
            "gift_key",
            String(128),
            primary_key=True,
        ),

        Column(
            "quantity",
            BigInteger,
            nullable=False,
            server_default="0",
        ),

        CheckConstraint(
            "quantity >= 0 AND quantity <= 1000000000",
            name="ck_room_gift_bag_quantity",
        ),
    )

    operations = Table(
        "room_gift_bag_operations",
        metadata,

        Column(
            "operation_id",
            String(160),
            primary_key=True,
        ),

        Column(
            "user_id",
            String(64),
            ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),

        Column(
            "gift_key",
            String(128),
            nullable=False,
        ),

        Column(
            "delta",
            BigInteger,
            nullable=False,
        ),

        Column(
            "created_at",
            DateTime(timezone=True),
            nullable=False,
            server_default=func.now(),
        ),

        CheckConstraint(
            "delta <> 0 AND delta >= -1000 AND delta <= 1000",
            name="ck_room_gift_bag_delta",
        ),
    )

    return GiftBagTables(items, operations)


def validate_id(value, limit):
    if (
        type(value) is not str
        or not value
        or value.strip() != value
        or len(value) > limit
    ):
        raise BagError("Invalid identifier")


def insert_for(db, table):
    dialect = db.get_bind().dialect.name

    if dialect == "postgresql":
        return pg_insert(table)

    if dialect == "sqlite":
        return sqlite_insert(table)

    raise RuntimeError("Unsupported database")


def apply_change(
    db,
    tables,
    *,
    operation_id,
    user_id,
    gift_key,
    delta,
):
    """Apply trusted internal operation exactly once.

    True: newly applied.
    False: identical operation already applied.

    Caller must authorize and settle the source event.
    Never accept a grant directly from a client.
    """

    validate_id(operation_id, 160)
    validate_id(user_id, 64)
    validate_id(gift_key, 128)

    if (
        type(delta) is not int
        or delta == 0
        or abs(delta) > MAX_OPERATION
    ):
        raise BagError("Invalid quantity")

    if not db.in_transaction():
        raise RuntimeError("Transaction required")

    items = tables.items
    operations = tables.operations

    # SQLite legacy transaction mode may otherwise commit
    # a SAVEPOINT independently of the outer transaction.
    connection = db.connection()

    if connection.dialect.name == "sqlite":
        driver = connection.connection.driver_connection

        if not driver.in_transaction:
            connection.exec_driver_sql("BEGIN")

    with db.begin_nested():

        inserted = db.execute(
            insert_for(db, operations)
            .values(
                operation_id=operation_id,
                user_id=user_id,
                gift_key=gift_key,
                delta=delta,
            )
            .on_conflict_do_nothing(
                index_elements=[operations.c.operation_id]
            )
            .returning(operations.c.operation_id)
        ).scalar_one_or_none()

        if inserted is None:
            existing = db.execute(
                select(operations).where(
                    operations.c.operation_id == operation_id
                )
            ).mappings().one()

            if (
                existing["user_id"] != user_id
                or existing["gift_key"] != gift_key
                or existing["delta"] != delta
            ):
                raise BagConflict("Operation payload mismatch")

            return False

        if delta > 0:
            statement = (
                insert_for(db, items)
                .values(
                    user_id=user_id,
                    gift_key=gift_key,
                    quantity=delta,
                )
                .on_conflict_do_update(
                    index_elements=[
                        items.c.user_id,
                        items.c.gift_key,
                    ],
                    set_={
                        "quantity": items.c.quantity + delta
                    },
                    where=(
                        items.c.quantity <= MAX_STOCK - delta
                    ),
                )
                .returning(items.c.quantity)
            )

            result = db.execute(
                statement
            ).scalar_one_or_none()

            if result is None:
                raise BagError("Inventory limit exceeded")

        else:
            result = db.execute(
                update(items)
                .where(
                    items.c.user_id == user_id,
                    items.c.gift_key == gift_key,
                    items.c.quantity >= -delta,
                )
                .values(
                    quantity=items.c.quantity + delta
                )
                .returning(items.c.quantity)
            ).scalar_one_or_none()

            if result is None:
                raise BagInsufficient("Insufficient gifts")

        return True


def inventory(db, tables, user_id):
    validate_id(user_id, 64)

    items = tables.items

    rows = db.execute(
        select(
            items.c.gift_key,
            items.c.quantity,
        )
        .where(
            items.c.user_id == user_id,
            items.c.quantity > 0,
        )
        .order_by(items.c.gift_key)
    ).mappings()

    return [dict(row) for row in rows]
