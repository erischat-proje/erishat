"""Internal durable rain lifecycle.

No public endpoints or live wallet activation.
Funding must use the same database transaction.
"""

import json

from uuid import uuid4

from sqlalchemy import (
    Table, Column, String, Text,
    BigInteger, ForeignKey,
    UniqueConstraint, CheckConstraint,
    select, update,
)

from .gift_bag_core import insert_for, validate_id
from .room_rain_allocation import PACKAGES
from .room_rain_reward_plan import (
    normalize_chest,
    plan_coin,
    plan_chest,
)

RAIN_MS = 15000


class RainConflict(ValueError):
    pass


def encode(value):
    return json.dumps(
        value,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )


def define_tables(metadata):
    sessions = Table(
        "room_rain_sessions_v1",
        metadata,

        Column("id", String(32), primary_key=True),
        Column("room_id", String(64), nullable=False, index=True),
        Column("payer_id", String(64), nullable=False),
        Column("request_id", String(128), nullable=False),
        Column("kind", String(8), nullable=False),
        Column("payload", Text, nullable=False),
        Column("status", String(16), nullable=False),
        Column("starts_ms", BigInteger, nullable=False),
        Column("ends_ms", BigInteger, nullable=False),
        Column("result", Text, nullable=True),

        UniqueConstraint(
            "payer_id",
            "request_id",
            name="uq_room_rain_request",
        ),

        CheckConstraint(
            "kind IN ('coin','gift')",
            name="ck_room_rain_kind",
        ),

        CheckConstraint(
            "status IN ('funded','planned')",
            name="ck_room_rain_status",
        ),

        CheckConstraint(
            "ends_ms = starts_ms + 15000",
            name="ck_room_rain_duration",
        ),
    )

    entries = Table(
        "room_rain_entries_v1",
        metadata,

        Column(
            "rain_id",
            ForeignKey(
                sessions.c.id,
                ondelete="CASCADE",
            ),
            primary_key=True,
        ),

        Column(
            "user_id",
            String(64),
            primary_key=True,
        ),

        Column(
            "joined_ms",
            BigInteger,
            nullable=False,
        ),
    )

    return sessions, entries


def require_transaction(db):
    if not db.in_transaction():
        raise RuntimeError("Transaction required")

    connection = db.connection()

    if connection.dialect.name == "sqlite":
        driver = connection.connection.driver_connection

        if not driver.in_transaction:
            connection.exec_driver_sql("BEGIN")


def clock(value):
    if type(value) is not int or not 0 < value < 10**15:
        raise ValueError("Invalid server time")

    return value


def freeze_payload(kind, payload, catalog):
    if kind == "coin":
        if (
            type(payload) is not int
            or payload not in PACKAGES
        ):
            raise ValueError("Invalid Coin package")

        return {"pool": payload}

    if kind == "gift":
        return normalize_chest(payload, catalog)

    raise ValueError("Invalid rain kind")


def create_funded_rain(
    db,
    tables,
    *,
    room_id,
    payer_id,
    request_id,
    kind,
    payload,
    catalog,
    starts_ms,
    fund,
):
    """Trusted internal service only.

    fund must reserve the correct payment using db.
    It must not commit or perform external side effects.
    A failed funding callback rolls back the session.
    """

    require_transaction(db)

    validate_id(room_id, 64)
    validate_id(payer_id, 64)
    validate_id(request_id, 128)

    clock(starts_ms)

    if not callable(fund):
        raise ValueError("Funding service required")

    frozen = freeze_payload(
        kind, payload, catalog
    )

    encoded = encode(frozen)
    sessions, _ = tables

    with db.begin_nested():
        rain_id = uuid4().hex

        inserted = db.execute(
            insert_for(db, sessions)
            .values(
                id=rain_id,
                room_id=room_id,
                payer_id=payer_id,
                request_id=request_id,
                kind=kind,
                payload=encoded,
                status="funded",
                starts_ms=starts_ms,
                ends_ms=starts_ms + RAIN_MS,
            )
            .on_conflict_do_nothing(
                index_elements=[
                    sessions.c.payer_id,
                    sessions.c.request_id,
                ]
            )
            .returning(sessions.c.id)
        ).scalar_one_or_none()

        if inserted is None:
            existing = db.execute(
                select(sessions).where(
                    sessions.c.payer_id == payer_id,
                    sessions.c.request_id == request_id,
                )
            ).mappings().one()

            if (
                existing["room_id"] != room_id
                or existing["kind"] != kind
                or existing["payload"] != encoded
            ):
                raise RainConflict(
                    "Request payload mismatch"
                )

            return existing["id"], False

        fund(db, rain_id, kind, frozen)

        return rain_id, True


def locked_session(db, tables, rain_id):
    require_transaction(db)
    validate_id(rain_id, 32)

    sessions, _ = tables

    # Serialize join and finalization on the same row.
    # Works for PostgreSQL and SQLite.
    row = db.execute(
        update(sessions)
        .where(sessions.c.id == rain_id)
        .values(status=sessions.c.status)
        .returning(*sessions.c)
    ).mappings().one_or_none()

    if row is None:
        raise RainConflict("Rain not found")

    return row


def join_rain(
    db,
    tables,
    *,
    rain_id,
    room_id,
    user_id,
    now_ms,
):
    """Caller must verify live room membership first."""

    validate_id(user_id, 64)
    validate_id(room_id, 64)
    clock(now_ms)

    row = locked_session(
        db, tables, rain_id
    )

    if row["room_id"] != room_id:
        raise RainConflict("Wrong room")

    if (
        row["status"] != "funded"
        or now_ms < row["starts_ms"]
        or now_ms >= row["ends_ms"]
    ):
        raise RainConflict("Rain is not open")

    _, entries = tables

    inserted = db.execute(
        insert_for(db, entries)
        .values(
            rain_id=rain_id,
            user_id=user_id,
            joined_ms=now_ms,
        )
        .on_conflict_do_nothing(
            index_elements=[
                entries.c.rain_id,
                entries.c.user_id,
            ]
        )
        .returning(entries.c.user_id)
    ).scalar_one_or_none()

    return inserted is not None


def finalize_plan(
    db,
    tables,
    *,
    rain_id,
    now_ms,
):
    """Persist random results once, without delivering rewards."""

    clock(now_ms)

    row = locked_session(
        db, tables, rain_id
    )

    if row["status"] == "planned":
        return json.loads(row["result"])

    if now_ms < row["ends_ms"]:
        raise RainConflict("Rain has not ended")

    sessions, entries = tables

    users = list(
        db.scalars(
            select(entries.c.user_id)
            .where(entries.c.rain_id == rain_id)
            .order_by(entries.c.user_id)
        )
    )

    frozen = json.loads(row["payload"])

    if row["kind"] == "coin":
        result = {
            "kind": "coin",
            "pool": frozen["pool"],
            "awards": plan_coin(
                frozen["pool"], users
            ),
        }
    else:
        lines = []
        catalog = {}

        for item in frozen["items"]:
            if item["kind"] == "coin":
                lines.append({
                    "kind": "coin",
                    "price": item["price"],
                    "quantity": item["quantity"],
                })
            else:
                catalog[item["key"]] = item["price"]

                lines.append({
                    "kind": "gift",
                    "gift_key": item["key"],
                    "quantity": item["quantity"],
                })

        result = {
            "kind": "gift",
            **plan_chest(
                lines, catalog, users
            ),
        }

    result["participant_count"] = len(users)

    db.execute(
        update(sessions)
        .where(sessions.c.id == rain_id)
        .values(
            status="planned",
            result=encode(result),
        )
    )

    return result
