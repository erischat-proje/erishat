"""Transactional Lidya rain wallet.

Internal services only.
No public grant endpoints.
No Lidya Gem mutations.
"""

import json

from sqlalchemy import (
    Table, Column, String, BigInteger,
    ForeignKey, CheckConstraint,
    DateTime, func, select, update,
)

from .gift_bag_core import (
    insert_for,
    validate_id,
)

from .room_rain_sessions import (
    create_funded_rain,
    require_transaction,
    locked_session,
)

from .room_rain_settlement import settle_rain

MAX_BALANCE = 2**63 - 1
MAX_AMOUNT = 1_000_000_000


class RainWalletError(ValueError):
    pass


def define_wallet_operations(metadata, sessions):
    return Table(
        "room_rain_wallet_operations_v1",
        metadata,

        Column(
            "operation_id",
            String(128),
            primary_key=True,
        ),

        Column(
            "rain_id",
            ForeignKey(sessions.c.id),
            nullable=False,
            index=True,
        ),

        Column(
            "user_id",
            String(64),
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
            "delta <> 0 AND "
            "delta >= -1000000000 AND "
            "delta <= 1000000000",
            name="ck_rain_wallet_delta",
        ),
    )


def funding_amount(kind, payload):
    if kind == "coin":
        amount = payload["pool"]
    elif kind == "gift":
        amount = payload["total"]
    else:
        raise RainWalletError("Invalid rain kind")

    if type(amount) is not int:
        raise RainWalletError("Invalid amount")

    if not 1 <= amount <= MAX_AMOUNT:
        raise RainWalletError("Invalid amount")

    return amount


def apply_delta(
    db,
    operations,
    users,
    ledger,
    *,
    user_id,
    rain_id,
    operation_id,
    delta,
):
    require_transaction(db)

    validate_id(user_id, 64)
    validate_id(rain_id, 32)
    validate_id(operation_id, 128)

    if (
        type(delta) is not int
        or delta == 0
        or abs(delta) > MAX_AMOUNT
    ):
        raise RainWalletError("Invalid wallet delta")

    with db.begin_nested():

        inserted = db.execute(
            insert_for(db, operations)
            .values(
                operation_id=operation_id,
                rain_id=rain_id,
                user_id=user_id,
                delta=delta,
            )
            .on_conflict_do_nothing(
                index_elements=[
                    operations.c.operation_id
                ]
            )
            .returning(
                operations.c.operation_id
            )
        ).scalar_one_or_none()

        if inserted is None:
            previous = db.execute(
                select(operations).where(
                    operations.c.operation_id
                    == operation_id
                )
            ).mappings().one()

            if (
                previous["rain_id"] != rain_id
                or previous["user_id"] != user_id
                or previous["delta"] != delta
            ):
                raise RainWalletError(
                    "Wallet operation conflict"
                )

            return False

        statement = update(users).where(
            users.c.id == user_id,
            users.c.lidya >= 0,
        )

        if delta < 0:
            statement = statement.where(
                users.c.lidya >= -delta,
                users.c.is_active.is_(True),
            )
        else:
            statement = statement.where(
                users.c.lidya <=
                MAX_BALANCE - delta
            )

        balance = db.execute(
            statement.values(
                lidya=users.c.lidya + delta
            ).returning(users.c.lidya)
        ).scalar_one_or_none()

        if balance is None:
            raise RainWalletError(
                "Wallet unavailable or insufficient"
            )

        # Core update avoids duplicate ORM ledger capture.
        db.execute(
            ledger.insert().values(
                user_id=user_id,
                delta=delta,
                balance_after=balance,
                operation=(
                    "room_rain_purchase"
                    if delta < 0
                    else "room_rain_reward"
                ),
                actor_id=(
                    user_id if delta < 0 else None
                ),
                reference_id=rain_id,
                details=json.dumps({
                    "operation_id": operation_id,
                    "currency": "lidya",
                }),
            )
        )

        # Avoid stale ORM wallet values.
        db.expire_all()

        return True


def verify_funding(db, operations, row):
    expected = funding_amount(
        row["kind"],
        json.loads(row["payload"]),
    )

    funding = db.execute(
        select(operations).where(
            operations.c.operation_id
            == f"rain:{row['id']}:fund"
        )
    ).mappings().one_or_none()

    if (
        funding is None
        or funding["rain_id"] != row["id"]
        or funding["user_id"] != row["payer_id"]
        or funding["delta"] != -expected
    ):
        raise RainWalletError(
            "Verified funding required"
        )


def create_wallet_rain(
    db,
    rain_tables,
    operations,
    users,
    ledger,
    *,
    room_id,
    payer_id,
    request_id,
    kind,
    payload,
    catalog,
    starts_ms,
):
    require_transaction(db)

    def fund(db, rain_id, kind, frozen):
        applied = apply_delta(
            db,
            operations,
            users,
            ledger,
            user_id=payer_id,
            rain_id=rain_id,
            operation_id=f"rain:{rain_id}:fund",
            delta=-funding_amount(kind, frozen),
        )

        if not applied:
            raise RainWalletError(
                "Unexpected duplicate funding"
            )

    rain_id, fresh = create_funded_rain(
        db,
        rain_tables,
        room_id=room_id,
        payer_id=payer_id,
        request_id=request_id,
        kind=kind,
        payload=payload,
        catalog=catalog,
        starts_ms=starts_ms,
        fund=fund,
    )

    row = locked_session(
        db, rain_tables, rain_id
    )

    verify_funding(db, operations, row)

    return rain_id, fresh


def settle_wallet_rain(
    db,
    rain_tables,
    settlements,
    operations,
    bag_tables,
    users,
    ledger,
    *,
    rain_id,
    value_table=None,
):
    require_transaction(db)

    row = locked_session(
        db, rain_tables, rain_id
    )

    verify_funding(db, operations, row)

    def credit(db, uid, amount, operation_id):
        applied = apply_delta(
            db,
            operations,
            users,
            ledger,
            user_id=uid,
            rain_id=rain_id,
            operation_id=operation_id,
            delta=amount,
        )

        if not applied:
            raise RainWalletError(
                "Unexpected duplicate reward"
            )

    record_value = None
    if value_table is not None:
        from .gift_bag_value import add_value
        if row['status'] == 'planned':
            # Same user-lock ordering as transfers and prepaid sends.
            for uid in sorted(json.loads(row['result'])['awards']):
                db.execute(select(users.c.id).where(users.c.id == uid).with_for_update()).scalar_one_or_none()
        def record_value(db, uid, key, price, quantity):
            add_value(db, value_table, uid, key, price, quantity)

    return settle_rain(
        db,
        rain_tables,
        settlements,
        bag_tables,
        rain_id=rain_id,
        credit_coin=credit,
        record_gift_value=record_value,
    )


def create_lidya_rain(db, *, kind, payload, **kwargs):
    from .models import User
    from .system_data import LidyaLedger
    from .gift_bag_models import (
        RAIN_TABLES,
        RAIN_WALLET_OPERATIONS,
        RAIN_MARKET_REGISTRY,
    )
    from .room_rain_market import market_catalog
    from .room_rain_market_service import create_catalog_rain

    require_transaction(db)

    if "catalog" in kwargs:
        raise RainWalletError("External catalogue denied")

    def create(**options):
        return create_wallet_rain(
            db,
            RAIN_TABLES,
            RAIN_WALLET_OPERATIONS,
            User.__table__,
            LidyaLedger.__table__,
            **options,
        )

    if kind == "coin":
        return create(
            kind=kind,
            payload=payload,
            catalog={},
            **kwargs,
        )

    if kind != "gift":
        raise RainWalletError("Invalid rain category")

    from .room_routes import GIFT_CATALOG

    return create_catalog_rain(
        db,
        RAIN_MARKET_REGISTRY,
        gifts=GIFT_CATALOG,
        market=market_catalog(),
        create=create,
        kind=kind,
        payload=payload,
        **kwargs,
    )


def settle_lidya_rain(db, *, rain_id):
    from .models import User
    from .system_data import LidyaLedger
    from .gift_bag_models import (
        RAIN_TABLES,
        RAIN_SETTLEMENTS,
        RAIN_WALLET_OPERATIONS,
        GIFT_BAG_TABLES,
        GIFT_BAG_VALUES,
        RAIN_MARKET_REGISTRY,
    )

    from .room_rain_market_service import verify_market_rewards

    require_transaction(db)

    row = locked_session(
        db, RAIN_TABLES, rain_id
    )

    verify_market_rewards(
        db,
        RAIN_MARKET_REGISTRY,
        json.loads(row["payload"]),
    )

    return settle_wallet_rain(
        db,
        RAIN_TABLES,
        RAIN_SETTLEMENTS,
        RAIN_WALLET_OPERATIONS,
        GIFT_BAG_TABLES,
        User.__table__,
        LidyaLedger.__table__,
        rain_id=rain_id,
        value_table=GIFT_BAG_VALUES,
    )
