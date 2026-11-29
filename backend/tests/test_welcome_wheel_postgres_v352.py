import os
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from datetime import timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, select, func, text
from sqlalchemy.engine import URL
from sqlalchemy.orm import Session

from backend.app import welcome_wheel as w
from backend.app.models import User
from backend.app.admin_models import AdminRole

from backend.tests.test_welcome_wheel_v1 import (
    NOW, account, payload,
)


@pytest.fixture
def engine(monkeypatch):
    socket = os.getenv("LIDYA_WHEEL_TEST_SOCKET")

    if not socket:
        pytest.skip("Isolated PostgreSQL required")

    root = Path(socket).resolve().parent

    assert root.name.startswith("lidya-wheel-pg.")
    assert Path(socket).is_dir()
    assert (root / "data" / "PG_VERSION").is_file()

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_ENABLED",
        "true",
    )

    url = URL.create(
        "postgresql+psycopg",
        username="lidya_test",
        database="postgres",
        query={
            "host": socket,
            "port": "55439",
        },
    )

    engine = create_engine(
        url,
        pool_size=20,
        max_overflow=0,
        pool_timeout=20,
        connect_args={
            "connect_timeout": 5,
            "options":
                "-c lock_timeout=15000 "
                "-c statement_timeout=20000"
        },
    )

    tables = [
        User.__table__,
        AdminRole.__table__,
        w.WheelConfig.__table__,
        w.WheelAudit.__table__,
        w.WheelAward.__table__,
    ]

    with engine.begin() as conn:
        assert conn.scalar(text(
            "SELECT inet_server_addr()"
        )) is None

        assert conn.scalar(text(
            "SELECT current_user"
        )) == "lidya_test"

        actual = conn.scalar(text(
            "SHOW data_directory"
        ))

        assert Path(actual).resolve() == (
            root / "data"
        ).resolve()

        for table in tables:
            table.create(conn)

    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table in reversed(tables):
                table.drop(conn)

        engine.dispose()


def configure(db):
    da = account(db, role="DA")

    w.update(
        db, da,
        w.Update(
            revision=0,
            mode="manual",
            manual_male="male_dragon",
            manual_female="female_phoenix",
            premium_rewards=True,
        )
    )

    db.commit()
    return da


def parallel_draw(engine, requests):
    barrier = Barrier(len(requests))

    def worker(request):
        user_id, spin = request

        with Session(engine) as db:
            db.connection()
            barrier.wait(timeout=20)

            result = w.draw(
                db, user_id, spin, NOW
            )

            db.commit()
            return user_id, result

    with ThreadPoolExecutor(
        max_workers=len(requests)
    ) as executor:
        return list(executor.map(
            worker, requests
        ))


def test_16_concurrent_spins_one_award(engine):
    with Session(engine) as db:
        configure(db)
        user = account(db)
        uid = user.id
        spin = payload(w.status(db,user,NOW))

    results = parallel_draw(
        engine, [(uid,spin)]*16
    )

    awards = [r["award"] for _,r in results]

    assert all(a==awards[0] for a in awards)

    assert sum(
        not r["already_used"]
        for _,r in results
    ) == 1

    with Session(engine) as db:
        assert db.scalar(
            select(func.count())
            .select_from(w.WheelAward)
        ) == 1

        user = db.get(User,uid)

        assert user.lidya == 500
        assert user.lidya_gem == 7

        assert w.status(
            db,user,NOW
        )["remaining"] == 0


def test_multiple_accounts_independent(engine):
    requests = []
    expected = {}

    with Session(engine) as db:
        configure(db)

        for i in range(8):
            gender = "male" if i%2==0 else "female"

            user = account(db,gender=gender)
            uid = user.id
            status = w.status(db,user,NOW)

            expected[uid] = status["wheel"]

            requests.extend(
                [(uid,payload(status))]*2
            )

    results = parallel_draw(engine,requests)

    for uid,wheel in expected.items():
        records = [
            r for owner,r in results
            if owner==uid
        ]

        assert len(records)==2

        assert sum(
            not r["already_used"]
            for r in records
        )==1

        assert records[0]["award"] == (
            records[1]["award"]
        )

        assert records[0]["award"]["wheel"] == wheel

    with Session(engine) as db:
        assert db.scalar(
            select(func.count())
            .select_from(w.WheelAward)
        )==8

        for uid in expected:
            user = db.get(User,uid)
            assert user.lidya==500
            assert user.lidya_gem==7


def test_transaction_rollback_preserves_right(engine):
    with Session(engine) as db:
        configure(db)
        user=account(db)
        uid=user.id
        spin=payload(w.status(db,user,NOW))

        result=w.draw(db,uid,spin,NOW)
        assert not result["already_used"]

        db.rollback()

    with Session(engine) as db:
        assert db.scalar(
            select(func.count())
            .select_from(w.WheelAward)
        )==0

        user=db.get(User,uid)

        assert w.status(
            db,user,NOW
        )["remaining"]==1

        result=w.draw(db,uid,spin,NOW)
        db.commit()

        assert not result["already_used"]
        assert user.lidya==500
        assert user.lidya_gem==7


def test_stale_revision_rejected(engine):
    with Session(engine) as db:
        da=configure(db)
        user=account(db)
        uid=user.id

        old=payload(w.status(db,user,NOW))

        w.update(db,da,w.Update(
            revision=1,
            mode="manual",
            manual_male="male_gold",
            premium_rewards=True,
        ))

        db.commit()

        with pytest.raises(HTTPException) as error:
            w.draw(db,uid,old,NOW)

        assert error.value.status_code==409
        db.rollback()

        assert db.scalar(
            select(func.count())
            .select_from(w.WheelAward)
        )==0

        user=db.get(User,uid)
        current=w.status(db,user,NOW)

        assert current["remaining"]==1
        assert current["wheel"]=="male_gold"

        result=w.draw(
            db,uid,payload(current),NOW
        )

        db.commit()

        assert result["award"]["wheel"]=="male_gold"


def test_next_day_new_right(engine):
    with Session(engine) as db:
        configure(db)
        user=account(db)
        uid=user.id

        first=w.status(db,user,NOW)

        w.draw(
            db,uid,payload(first),NOW
        )
        db.commit()

        assert w.status(
            db,user,NOW
        )["remaining"]==0

        tomorrow=NOW+timedelta(days=1)

        status=w.status(db,user,tomorrow)

        assert status["remaining"]==1

        result=w.draw(
            db,uid,payload(status),tomorrow
        )
        db.commit()

        assert not result["already_used"]

        assert db.scalar(
            select(func.count())
            .select_from(w.WheelAward)
        )==2

        assert user.lidya==500
        assert user.lidya_gem==7
