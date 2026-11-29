"""Isolated PostgreSQL RTDN concurrency tests."""

import os
import time
import uuid

from dataclasses import replace
from concurrent.futures import ThreadPoolExecutor
from queue import Queue

import pytest
import sqlalchemy as sa

from sqlalchemy.orm import Session

from backend.app.welcome_purchase_models import (
    WelcomeRTDNEvent,
)

from backend.app.welcome_rtdn import RTDNEvent

from backend.app.welcome_rtdn_events import (
    RTDNEventConflict,
    begin_event,
    complete_event,
)


@pytest.fixture
def engine():
    url = os.getenv(
        "LIDYACHAT_RTDN_TEST_PG_URL"
    )

    expected_database = "lidya_rtdn_test"

    if os.getenv("LIDYACHAT_RTDN_REQUIRE_PG") == "1":
        assert os.getenv("WELCOME_PG_CONFIRM") == "YES"
        url = os.getenv("SECURITY_TEST_DATABASE_URL")
        assert url, "Required PostgreSQL CI database missing"
        expected_database = "lidyachat_security_test"

    if not url:
        assert os.getenv("CI", "").lower() != "true", (
            "RTDN PostgreSQL tests cannot skip in CI"
        )
        pytest.skip("Dedicated PostgreSQL test DB required")

    parsed = sa.engine.make_url(url)

    assert parsed.get_backend_name() == "postgresql"
    assert parsed.host in ("127.0.0.1", "localhost")
    assert parsed.database == expected_database

    raw = sa.create_engine(url)

    schema = "rtdn_test_" + uuid.uuid4().hex

    with raw.begin() as conn:
        conn.execute(sa.schema.CreateSchema(schema))

    db = raw.execution_options(
        schema_translate_map={None: schema}
    )

    try:
        WelcomeRTDNEvent.__table__.create(db)
        yield db
    finally:
        with raw.begin() as conn:
            conn.execute(
                sa.schema.DropSchema(
                    schema,
                    cascade=True,
                )
            )
        raw.dispose()


@pytest.fixture
def event():
    return RTDNEvent(
        message_id="message-001",
        event_time_ms=1700000000000,
        kind="purchased",
        product_id="test-product",
        purchase_token="test-secret-token-123",
    )


def worker(engine, event, ready):
    try:
        with Session(engine) as db, db.begin():
            db.execute(
                sa.text("SET LOCAL lock_timeout = '10s'")
            )

            pid = db.execute(
                sa.text("SELECT pg_backend_pid()")
            ).scalar_one()

            ready.put(pid)

            state = begin_event(db, event)

            if state == "pending":
                complete_event(db, event)
                return "processed"

            return state

    except RTDNEventConflict:
        return "conflict"


def wait_for_lock(engine, pid, blocker):
    deadline = time.monotonic() + 5

    with engine.connect() as conn:
        while time.monotonic() < deadline:
            blockers = conn.execute(
                sa.text(
                    "SELECT pg_blocking_pids(:pid)"
                ),
                {"pid": pid},
            ).scalar_one()

            if blocker in blockers:
                return

            time.sleep(0.05)

    pytest.fail("Expected PostgreSQL lock not observed")


@pytest.mark.parametrize(
    "mode,expected",
    [
        ("complete", "completed"),
        ("rollback", "processed"),
        ("conflict", "conflict"),
        ("existing_pending", "completed"),
    ],
)
def test_rtdn_concurrent_notification(
    engine, event, mode, expected
):
    if mode == "existing_pending":
        with Session(engine) as db, db.begin():
            assert begin_event(db, event) == "pending"

    other = event

    if mode == "conflict":
        other = replace(
            event,
            purchase_token="different-test-token",
        )

    ready = Queue()

    with ThreadPoolExecutor(max_workers=1) as pool:
        with Session(engine) as first:
            try:
                blocker = first.execute(
                    sa.text("SELECT pg_backend_pid()")
                ).scalar_one()

                assert begin_event(
                    first, event
                ) == "pending"

                future = pool.submit(
                    worker, engine, other, ready
                )

                pid = ready.get(timeout=5)

                wait_for_lock(
                    engine, pid, blocker
                )

                assert not future.done()

                if mode == "rollback":
                    first.rollback()
                else:
                    complete_event(first, event)
                    first.commit()

                assert future.result(
                    timeout=10
                ) == expected

            finally:
                first.rollback()

    with Session(engine) as db:
        table = WelcomeRTDNEvent.__table__

        rows = db.execute(
            sa.select(table)
        ).mappings().all()

        assert len(rows) == 1
        assert rows[0]["state"] == "completed"
        assert rows[0]["completed_at"] is not None


def test_rtdn_distinct_messages_independent(
    engine, event
):
    ready = Queue()

    other = replace(
        event,
        message_id="message-002",
    )

    with ThreadPoolExecutor(max_workers=1) as pool:
        with Session(engine) as first:
            try:
                assert begin_event(
                    first, event
                ) == "pending"

                future = pool.submit(
                    worker, engine, other, ready
                )

                ready.get(timeout=5)

                assert future.result(
                    timeout=5
                ) == "processed"

                complete_event(first, event)
                first.commit()

            finally:
                first.rollback()

    with Session(engine) as db:
        table = WelcomeRTDNEvent.__table__

        assert db.execute(
            sa.select(sa.func.count())
            .select_from(table)
        ).scalar_one() == 2


def test_rtdn_orchestration_lock_survives_payment_commit(engine, event, monkeypatch):
    from threading import Event
    from backend.app import welcome_rtdn_service as service

    event = replace(event, kind="purchase")
    first_ready = Queue()
    second_ready = Queue()
    release = Event()
    calls = Queue()

    with Session(engine) as first_events:
        def payment(payments, current_event):
            calls.put(current_event.message_id)
            payments.execute(sa.text("SELECT 1"))
            payments.commit()
            first_ready.put(first_events.execute(
                sa.text("SELECT pg_backend_pid()")
            ).scalar_one())
            assert release.wait(timeout=10)
            return "delivered"

        monkeypatch.setattr(service, "handle_payment", payment)

        def first_worker():
            with Session(engine) as payments:
                return service.process_event(first_events, payments, event)

        def second_worker():
            with Session(engine) as events, Session(engine) as payments:
                second_ready.put(events.execute(
                    sa.text("SELECT pg_backend_pid()")
                ).scalar_one())
                return service.process_event(events, payments, event)

        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(first_worker)
            try:
                blocker = first_ready.get(timeout=5)
                second = pool.submit(second_worker)
                pid = second_ready.get(timeout=5)
                wait_for_lock(engine, pid, blocker)
                assert not second.done()
            finally:
                release.set()
            assert first.result(timeout=10) == "delivered"
            assert second.result(timeout=10) == "duplicate"

    assert calls.qsize() == 1
