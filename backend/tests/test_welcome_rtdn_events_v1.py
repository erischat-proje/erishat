"""RTDN persistent identity security tests."""

import pytest
import sqlalchemy as sa

from sqlalchemy.exc import IntegrityError
from backend.app.welcome_purchase_models import WelcomeRTDNEvent


@pytest.fixture
def store():
    engine = sa.create_engine("sqlite://")
    table = WelcomeRTDNEvent.__table__
    table.create(engine)
    yield engine, table
    engine.dispose()


def insert(store, **values):
    engine, table = store

    data = {
        "message_id": "message-001",
        "event_sha256": "a" * 64,
    }
    data.update(values)

    with engine.begin() as conn:
        conn.execute(table.insert().values(**data))


def test_rtdn_unique_message_id(store):
    insert(store)

    with pytest.raises(IntegrityError):
        insert(store)


def test_rtdn_conflicting_message_id(store):
    insert(store)

    with pytest.raises(IntegrityError):
        insert(store, event_sha256="b" * 64)


def test_rtdn_distinct_messages(store):
    insert(store)
    insert(store, message_id="message-002")

    engine, table = store

    with engine.connect() as conn:
        count = conn.execute(
            sa.select(sa.func.count()).select_from(table)
        ).scalar()

    assert count == 2


def test_rtdn_invalid_digest(store):
    with pytest.raises(IntegrityError):
        insert(store, event_sha256="invalid")


def test_rtdn_invalid_state(store):
    with pytest.raises(IntegrityError):
        insert(store, state="unknown")


def test_rtdn_invalid_completion(store):
    with pytest.raises(IntegrityError):
        insert(store, state="completed")


def test_rtdn_pending_default(store):
    insert(store)

    engine, table = store

    with engine.connect() as conn:
        row = conn.execute(sa.select(table)).one()

    assert row.state == "pending"
    assert row.completed_at is None


def test_rtdn_no_raw_token_storage():
    columns = WelcomeRTDNEvent.__table__.columns.keys()

    assert "purchase_token" not in columns
    assert "raw_payload" not in columns
    assert "authorization" not in columns
