"""Isolated PostgreSQL concurrency tests for paid wheels."""

import os

from pathlib import Path
from uuid import uuid4
from threading import Barrier
from concurrent.futures import ThreadPoolExecutor

import pytest

from fastapi import HTTPException

from sqlalchemy import (
    create_engine,
    select,
    func,
    text,
    update,
)

from sqlalchemy.engine import URL
from sqlalchemy.orm import Session

from backend.app.models import User
from backend.app.admin_models import AdminRole
from backend.app.system_data import LidyaLedger

from backend.app import welcome_wheel as w
from backend.app import welcome_wheel_paid as p

from backend.tests.test_welcome_wheel_paid_v42 import NOW


INITIAL_BALANCE = 10000000


@pytest.fixture
def engine(monkeypatch):
    socket = os.getenv(
        "LIDYA_WHEEL_TEST_SOCKET"
    )

    if not socket:
        pytest.skip(
            "Isolated PostgreSQL required"
        )

    root = Path(socket).resolve().parent

    assert root.name.startswith(
        "lidya-wheel-pg."
    )

    assert Path(socket).is_dir()

    assert (
        root/"data"/"PG_VERSION"
    ).is_file()

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_ENABLED",
        "true",
    )

    monkeypatch.setenv(
        "LIDYACHAT_WELCOME_WHEEL_PAID_ENABLED",
        "true",
    )

    url = URL.create(
        "postgresql+psycopg",
        username="lidya_test",
        database="postgres",
        query={
            "host":socket,
            "port":"55439",
        },
    )

    engine = create_engine(
        url,
        pool_size=20,
        max_overflow=0,
        pool_timeout=30,
        connect_args={
            "connect_timeout":5,
            "options":
                "-c lock_timeout=20000 "
                "-c statement_timeout=30000"
        },
    )

    tables = [
        User.__table__,
        AdminRole.__table__,
        w.WheelConfig.__table__,
        w.WheelAudit.__table__,
        w.WheelAward.__table__,
        p.PaidWheelSpin.__table__,
        LidyaLedger.__table__,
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

        assert Path(actual).resolve()==(
            root/"data"
        ).resolve()

        for table in tables:
            table.create(conn)

    with Session(engine) as db:
        config = w.Settings(
            mode="manual",
            manual_male="male_dragon",
            manual_female="female_phoenix",
            premium_rewards=True,
        )

        db.add(w.WheelConfig(
            id=1,
            revision=1,
            payload=config.model_dump(
                mode="json"
            ),
        ))

        db.commit()

    try:
        yield engine

    finally:
        with engine.begin() as conn:
            for table in reversed(tables):
                table.drop(conn)

        engine.dispose()


def account(
    db,
    gender="male",
    balance=INITIAL_BALANCE,
):
    uid = uuid4().hex

    db.execute(
        User.__table__.insert().values(
            id=uid,
            public_id=str(
                uuid4().int % 9000000000
                + 1000000000
            ),
            nickname="PostgreSQL Paid Wheel Test",
            gender=gender,
            is_active=True,
            profile_completed=True,
            created_at=NOW,
            lidya=balance,
            lidya_gem=7,
        )
    )

    db.commit()

    return uid


def quote(db,uid,request_id=None):
    user = db.get(User,uid)

    data = p.paid_status(
        db,user,NOW
    )

    return p.PaidSpinRequest(
        request_id=request_id or uuid4(),
        wheel=data["wheel"],
        week_id=data["week_id"],
        revision=data["revision"],
        expected_spins=data["owned_count"],
        expected_price=data["current_price"],
    )


def parallel(engine,requests):
    barrier = Barrier(len(requests))

    def worker(item):
        uid,request = item

        with Session(engine) as db:
            db.connection()

            barrier.wait(timeout=30)

            try:
                result = p.draw_paid(
                    db,uid,request,NOW
                )

                db.commit()

                return uid,200,result

            except HTTPException as exc:
                db.rollback()

                return uid,exc.status_code,None

    with ThreadPoolExecutor(
        max_workers=len(requests)
    ) as executor:
        return list(executor.map(
            worker,requests
        ))


def verify(
    db,uid,
    expected_count,
    expected_spent,
    initial_balance=INITIAL_BALANCE,
):
    user = db.get(User,uid)

    records = list(db.scalars(
        select(p.PaidWheelSpin)
        .where(
            p.PaidWheelSpin.user_id==uid
        )
        .order_by(
            p.PaidWheelSpin.spin_number
        )
    ).all())

    ledger = list(db.scalars(
        select(LidyaLedger)
        .where(
            LidyaLedger.user_id==uid,
            LidyaLedger.operation==
                "welcome_wheel_paid",
        )
    ).all())

    assert len(records)==expected_count
    assert len(ledger)==expected_count

    assert len({
        record.asset_key
        for record in records
    })==expected_count

    assert sum(
        record.price for record in records
    )==expected_spent

    assert sum(
        entry.delta for entry in ledger
    )==-expected_spent

    assert user.lidya==(
        initial_balance-expected_spent
    )

    assert user.lidya>=0
    assert user.lidya_gem==7

    by_reference = {
        entry.reference_id:entry
        for entry in ledger
    }

    for record in records:
        entry = by_reference[record.id]

        assert entry.delta==-record.price

        assert entry.balance_after==(
            record.balance_after
        )

    return records


def test_20_identical_requests_one_charge(engine):
    with Session(engine) as db:
        uid=account(db)

        request=quote(db,uid)

    results=parallel(
        engine,[(uid,request)]*20
    )

    assert all(
        status==200
        for _,status,_ in results
    )

    receipts=[
        data for _,_,data in results
    ]

    assert sum(
        not receipt["already_used"]
        for receipt in receipts
    )==1

    assert len({
        receipt["transaction_id"]
        for receipt in receipts
    })==1

    assert all(
        receipt["award"]==receipts[0]["award"]
        for receipt in receipts
    )

    with Session(engine) as db:
        verify(db,uid,1,50000)


def test_20_distinct_requests_same_quote(engine):
    with Session(engine) as db:
        uid=account(db)

        requests=[
            (uid,quote(db,uid))
            for _ in range(20)
        ]

    results=parallel(engine,requests)

    statuses=[
        status for _,status,_ in results
    ]

    assert statuses.count(200)==1
    assert statuses.count(409)==19

    with Session(engine) as db:
        verify(db,uid,1,50000)


def test_10_accounts_20_parallel_requests(engine):
    requests=[]
    owners={}

    with Session(engine) as db:
        for index in range(10):
            gender=(
                "male" if index%2==0
                else "female"
            )

            uid=account(db,gender)

            request=quote(db,uid)

            owners[uid]=request.wheel

            requests.extend([
                (uid,request),
                (uid,request),
            ])

    results=parallel(engine,requests)

    assert all(
        status==200
        for _,status,_ in results
    )

    with Session(engine) as db:
        for uid,wheel in owners.items():
            records=verify(
                db,uid,1,50000
            )

            assert records[0].wheel==wheel

            receipts=[
                data
                for owner,_,data in results
                if owner==uid
            ]

            assert len(receipts)==2

            assert sum(
                not data["already_used"]
                for data in receipts
            )==1

            assert (
                receipts[0]["transaction_id"]
                ==receipts[1]["transaction_id"]
            )

        assert db.scalar(
            select(func.count())
            .select_from(p.PaidWheelSpin)
        )==10


def test_parallel_rounds_complete_collection(engine):
    with Session(engine) as db:
        uid=account(db)

    for index in range(5):
        with Session(engine) as db:
            requests=[
                (uid,quote(db,uid))
                for _ in range(4)
            ]

        results=parallel(
            engine,requests
        )

        successes=[
            result
            for _,status,result in results
            if status==200
        ]

        assert len(successes)==1

        assert sum(
            status==409
            for _,status,_ in results
        )==3

        assert successes[0]["charged_lidya"]==(
            50000*2**index
        )

    with Session(engine) as db:
        records=verify(
            db,uid,5,1550000
        )

        assert [
            r.price for r in records
        ]==[
            50000,
            100000,
            200000,
            400000,
            800000,
        ]

        data=p.paid_status(
            db,db.get(User,uid),NOW
        )

        assert data["completed"]
        assert not data["can_spin"]
        assert data["current_price"] is None

        assert all(
            slot["owned"]
            and slot["probability"]==0
            for slot in data["slots"]
        )


def test_competing_wallet_debit_never_negative(engine):
    with Session(engine) as db:
        uid=account(
            db,balance=50000
        )

        request=quote(db,uid)

    barrier=Barrier(2)

    def wheel_worker():
        with Session(engine) as db:
            db.connection()

            barrier.wait(timeout=30)

            try:
                p.draw_paid(
                    db,uid,request,NOW
                )

                db.commit()

                return 200

            except HTTPException as exc:
                db.rollback()

                return exc.status_code

    def other_wallet_worker():
        with Session(engine) as db:
            db.connection()

            barrier.wait(timeout=30)

            users=User.__table__

            result=db.execute(
                update(users)
                .where(
                    users.c.id==uid,
                    users.c.lidya>=50000,
                )
                .values(
                    lidya=users.c.lidya-50000
                )
                .returning(users.c.lidya)
            ).scalar_one_or_none()

            if result is not None:
                db.commit()
                return 200

            db.rollback()

            return 402

    with ThreadPoolExecutor(
        max_workers=2
    ) as executor:
        a=executor.submit(wheel_worker)
        b=executor.submit(other_wallet_worker)

        wheel_status=a.result()
        other_status=b.result()

    assert sorted([
        wheel_status,other_status
    ])==[200,402]

    with Session(engine) as db:
        user=db.get(User,uid)

        assert user.lidya==0
        assert user.lidya_gem==7

        if wheel_status==200:
            verify(
                db,uid,1,50000,
                initial_balance=50000,
            )

        else:
            assert db.scalar(
                select(func.count())
                .select_from(p.PaidWheelSpin)
            )==0

            assert db.scalar(
                select(func.count())
                .select_from(LidyaLedger)
            )==0


def test_accounting_failure_atomic_rollback(
    engine,monkeypatch
):
    with Session(engine) as db:
        uid=account(db)

        request=quote(db,uid)

        original=p.record_debit

        def fail_after_ledger(db,spin):
            original(db,spin)

            raise RuntimeError(
                "Simulated post-ledger failure"
            )

        with monkeypatch.context() as patch:
            patch.setattr(
                p,"record_debit",
                fail_after_ledger,
            )

            with pytest.raises(RuntimeError):
                p.draw_paid(
                    db,uid,request,NOW
                )

            db.rollback()

    with Session(engine) as db:
        verify(db,uid,0,0)

    results=parallel(
        engine,[(uid,request)]*20
    )

    assert all(
        status==200
        for _,status,_ in results
    )

    with Session(engine) as db:
        verify(db,uid,1,50000)


def test_same_request_id_separate_accounts(engine):
    shared=uuid4()

    with Session(engine) as db:
        a=account(db,"male")
        b=account(db,"female")

        first=quote(db,a,shared)
        second=quote(db,b,shared)

    results=parallel(
        engine,
        [(a,first)]*10+
        [(b,second)]*10,
    )

    assert all(
        status==200
        for _,status,_ in results
    )

    with Session(engine) as db:
        r1=verify(db,a,1,50000)[0]
        r2=verify(db,b,1,50000)[0]

        assert r1.id!=r2.id

        assert r1.request_id==r2.request_id

        assert r1.asset_key!=r2.asset_key

        assert r1.wheel=="male_dragon"
        assert r2.wheel=="female_phoenix"
