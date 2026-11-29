"""Transactional RTDN security tests."""

from dataclasses import replace

import pytest
import sqlalchemy as sa

from sqlalchemy.orm import Session

from backend.app.welcome_purchase_models import (
    WelcomeRTDNEvent,
)

from backend.app.welcome_rtdn import RTDNEvent

from backend.app.welcome_rtdn_events import (
    RTDNEventConflict,
    RTDNEventStateError,
    begin_event,
    complete_event,
    event_digest,
)


@pytest.fixture
def engine():
    db = sa.create_engine("sqlite://")

    WelcomeRTDNEvent.__table__.create(db)

    yield db

    db.dispose()


@pytest.fixture
def event():
    return RTDNEvent(
        message_id="message-001",
        event_time_ms=1700000000000,
        kind="purchased",
        product_id="test-product",
        purchase_token="secret-test-token-123",
    )


def test_rtdn_digest_stable(event):
    digest = event_digest(event)

    assert len(digest) == 64
    assert digest == event_digest(event)
    assert event.purchase_token not in digest


def test_rtdn_digest_changed_token(event):
    changed = replace(
        event,
        purchase_token="different-token",
    )

    assert event_digest(event) != event_digest(changed)


def test_rtdn_pending_retry(engine, event):
    with Session(engine) as db, db.begin():
        assert begin_event(db, event) == "pending"

    with Session(engine) as db, db.begin():
        assert begin_event(db, event) == "pending"


def test_rtdn_completed_replay(engine, event):
    with Session(engine) as db, db.begin():
        assert begin_event(db, event) == "pending"
        complete_event(db, event)

    for _ in range(100):
        with Session(engine) as db, db.begin():
            assert begin_event(db, event) == "completed"

    with Session(engine) as db:
        table = WelcomeRTDNEvent.__table__

        rows = db.execute(
            sa.select(table)
        ).mappings().all()

        assert len(rows) == 1
        assert rows[0]["state"] == "completed"
        assert rows[0]["completed_at"] is not None


def test_rtdn_conflicting_content(engine, event):
    with Session(engine) as db, db.begin():
        begin_event(db, event)

    changed = replace(
        event,
        purchase_token="different-token",
    )

    with pytest.raises(RTDNEventConflict):
        with Session(engine) as db, db.begin():
            begin_event(db, changed)


def test_rtdn_registration_rollback(engine, event):
    with Session(engine) as db:
        begin_event(db, event)
        db.rollback()

    with Session(engine) as db:
        table = WelcomeRTDNEvent.__table__

        assert db.execute(
            sa.select(sa.func.count())
            .select_from(table)
        ).scalar() == 0

    with Session(engine) as db, db.begin():
        assert begin_event(db, event) == "pending"


def test_rtdn_completion_rollback(engine, event):
    with Session(engine) as db, db.begin():
        begin_event(db, event)

    with Session(engine) as db:
        begin_event(db, event)
        complete_event(db, event)
        db.rollback()

    with Session(engine) as db, db.begin():
        assert begin_event(db, event) == "pending"


def test_rtdn_complete_without_registration(engine, event):
    with pytest.raises(RTDNEventStateError):
        with Session(engine) as db, db.begin():
            complete_event(db, event)


def test_rtdn_double_completion(engine, event):
    with Session(engine) as db, db.begin():
        begin_event(db, event)
        complete_event(db, event)

    with pytest.raises(RTDNEventStateError):
        with Session(engine) as db, db.begin():
            complete_event(db, event)
