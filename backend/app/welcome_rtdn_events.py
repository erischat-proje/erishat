"""Transactional RTDN event protection.

Only accepts previously authenticated and parsed events.
The caller owns the transaction.
Never commits, rolls back or performs wallet operations.
"""

import hashlib
import hmac
import json

import sqlalchemy as sa

from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from .welcome_purchase_models import WelcomeRTDNEvent
from .welcome_rtdn import RTDNEvent


class RTDNEventConflict(ValueError):
    pass


class RTDNEventStateError(RuntimeError):
    pass


def event_digest(event: RTDNEvent):
    canonical = json.dumps(
        [
            "welcome-rtdn-v1",
            event.message_id,
            event.event_time_ms,
            event.kind,
            event.product_id,
            event.purchase_token,
        ],
        ensure_ascii=True,
        separators=(",", ":"),
    )

    return hashlib.sha256(
        canonical.encode("utf-8")
    ).hexdigest()


def begin_event(db, event: RTDNEvent):
    table = WelcomeRTDNEvent.__table__
    digest = event_digest(event)

    dialect = db.get_bind().dialect.name

    if dialect == "postgresql":
        insert = pg_insert
    elif dialect == "sqlite":
        insert = sqlite_insert
    else:
        raise RTDNEventStateError(
            "Unsupported RTDN database"
        )

    stmt = insert(table).values(
        message_id=event.message_id,
        event_sha256=digest,
        state="pending",
    ).on_conflict_do_nothing(
        index_elements=[table.c.message_id]
    )

    db.execute(stmt)

    row = db.execute(
        sa.select(table)
        .where(
            table.c.message_id == event.message_id
        )
        .with_for_update()
    ).mappings().one()

    if not hmac.compare_digest(
        row["event_sha256"],
        digest,
    ):
        raise RTDNEventConflict(
            "Conflicting RTDN notification"
        )

    if row["state"] == "completed":
        return "completed"

    if row["state"] != "pending":
        raise RTDNEventStateError(
            "Invalid RTDN event state"
        )

    return "pending"


def complete_event(db, event: RTDNEvent):
    table = WelcomeRTDNEvent.__table__

    result = db.execute(
        sa.update(table)
        .where(
            table.c.message_id == event.message_id,
            table.c.event_sha256 == event_digest(event),
            table.c.state == "pending",
        )
        .values(
            state="completed",
            completed_at=sa.func.now(),
        )
    )

    if result.rowcount != 1:
        raise RTDNEventStateError(
            "RTDN completion rejected"
        )
