"""Restricted wallet race protection. Isolated CI PostgreSQL only."""

import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest

from fastapi import HTTPException
from sqlalchemy import create_engine, select, func, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from backend.app.db import Base
from backend.app.models import User, UserCosmetic
from backend.app.admin_models import AdminRole
from backend.app.system_data import LidyaLedger
from backend.app.cosmetic_leases import CosmeticLease

from backend.app import admob_reward_routes as ads
from backend.app import cosmetic_routes as routes
from backend.app import vip_privileges, vip_spending


def test_restricted_wallet_double_spend(monkeypatch):

    if os.getenv("V7_ISOLATED_CONFIRM") != "YES":
        pytest.skip("Isolated PostgreSQL confirmation required")

    url_text = os.environ["V7_TEST_DATABASE_URL"]
    url = make_url(url_text)

    assert url.get_backend_name() == "postgresql"
    assert url.host in ("localhost", "127.0.0.1")
    assert url.database == "lidya_v7_test"

    schema = "admob_v15_" + uuid4().hex[:16]
    admin_engine = create_engine(url_text)

    with admin_engine.begin() as conn:
        conn.execute(text(f'CREATE SCHEMA "{schema}"'))

    engine = create_engine(
        url_text,
        connect_args={
            "options": f"-csearch_path={schema}"
        },
        pool_size=4
    )

    uid = "admob-v15-rental-test"

    try:
        Base.metadata.create_all(
            engine,
            tables=[
                User.__table__,
                AdminRole.__table__,
                UserCosmetic.__table__,
                CosmeticLease.__table__,
                LidyaLedger.__table__,
                ads.AdmobRestrictedWallet.__table__,
            ]
        )

        monkeypatch.setattr(
            routes,
            "find_asset",
            lambda *a: {"gender": None}
        )

        monkeypatch.setattr(
            routes,
            "entry_style",
            lambda *a: "male"
        )

        monkeypatch.setattr(
            vip_privileges,
            "coupon_price",
            lambda db, uid, price, consume=False: price
        )

        def reject_vip(*args, **kwargs):
            pytest.fail(
                "Advertising rewards must not generate VIP spend"
            )

        monkeypatch.setattr(
            vip_spending,
            "record_spend",
            reject_vip
        )

        with Session(engine) as db:

            db.add(User(
                id=uid,
                public_id="9000000996",
                nickname="AdMobV15Race",
                is_active=True,
                lidya=0
            ))

            db.flush()

            db.add(ads.AdmobRestrictedWallet(
                user_id=uid,
                balance=5200
            ))

            db.commit()

        barrier = Barrier(3)

        def invoke():

            with Session(engine) as db:

                user = db.get(User, uid)

                payload = routes.CosmeticRent(
                    cosmetic_type="bubble",
                    asset_key="test-bubble",
                    months=1,
                    expected_price=5200,
                    ad_reward_spend=5200
                )

                barrier.wait(timeout=30)

                try:
                    return (
                        "ok",
                        routes.rent_cosmetic(
                            payload, user, db
                        )
                    )

                except HTTPException as error:
                    db.rollback()

                    return (
                        "http",
                        error.status_code
                    )

        with ThreadPoolExecutor(max_workers=2) as pool:

            futures = [
                pool.submit(invoke),
                pool.submit(invoke)
            ]

            barrier.wait(timeout=30)

            results = [
                future.result(timeout=60)
                for future in futures
            ]

        assert sum(
            status == "ok" and value.get("ok")
            for status, value in results
        ) == 1, results

        assert sum(
            status == "http" and value == 400
            for status, value in results
        ) == 1, results

        with Session(engine) as db:

            wallet = db.get(
                ads.AdmobRestrictedWallet,
                uid
            )

            assert wallet.balance == 0

            assert db.get(User, uid).lidya == 0

            assert db.execute(
                select(func.count())
                .select_from(CosmeticLease)
            ).scalar_one() == 1

    finally:

        engine.dispose()

        with admin_engine.begin() as conn:
            conn.execute(text(
                f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'
            ))

        admin_engine.dispose()
