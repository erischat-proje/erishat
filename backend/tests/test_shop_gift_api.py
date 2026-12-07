import os
import unittest

from unittest.mock import patch

from fastapi import HTTPException
from sqlalchemy import create_engine, select, func, Integer
from sqlalchemy.orm import Session

from app import gift_bag_api as api
from app.models import User, UserCosmetic
from app.platform_models import Notification, UserBlock, VipStatus
from app.system_data import LidyaLedger
from app.vip_spending import VipSpendReceipt
from app.room_rain_market import market_key
from app.gift_bag_core import inventory


class ShopGiftApiTests(unittest.TestCase):

    def setUp(self):
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)

        for table in [
            User.__table__,
            UserCosmetic.__table__,
            UserBlock.__table__,
            Notification.__table__,
            VipStatus.__table__,
            VipSpendReceipt.__table__,
            api.GIFT_BAG_TABLES.items,
            api.GIFT_BAG_TABLES.operations,
            api.RAIN_MARKET_REGISTRY,
            api.GIFT_BAG_ACTIONS,
        ]:
            table.create(engine)

        ledger = LidyaLedger.__table__

        # SQLite integer autoincrement compatibility.
        with patch.object(ledger.c.id, "type", Integer()):
            ledger.create(engine)

        with engine.begin() as c:
            c.exec_driver_sql(
                "CREATE TABLE admin_roles "
                "(user_id VARCHAR(64), role VARCHAR(16))"
            )

        self.db = Session(
            engine,
            autoflush=False,
            expire_on_commit=False,
        )

        self.addCleanup(self.db.close)

        for uid, gender, balance in [
            ("buyer", "male", 20000),
            ("receiver", "female", 100),
            ("other", "female", 500),
        ]:
            self.db.execute(User.__table__.insert().values(
                id=uid,
                public_id=uid,
                nickname=uid,
                avatar="A",
                gender=gender,
                lidya=balance,
                is_active=True,
            ))

        self.db.commit()

        self.key = market_key(
            "frame", "test-frame.webp", "months", 1
        )

        self.market = {
            self.key: {
                "key": self.key,
                "type": "frame",
                "asset_key": "test-frame.webp",
                "duration": 1,
                "duration_unit": "months",
                "gender": "female",
                "price": 5200,
                "name": "Test Frame",
                "asset_url": "/test-frame.webp",
            }
        }

        for mock in [
            patch.dict(os.environ, {
                "SHOP_GIFT_PURCHASE_ENABLED": "true",
            }),
            patch.object(api, "market_catalog",
                         return_value=self.market),
            patch.object(api, "reject_ghost"),
            patch.object(api, "require_feature"),
        ]:
            mock.start()
            self.addCleanup(mock.stop)

        router = api.register_auth(lambda: None)

        self.routes = {
            r.path: r.endpoint for r in router.routes
        }

    def endpoint(self, name):
        return self.routes[
            "/v1/me/gift-bag/market-gift/" + name
        ]

    def buy(self, **overrides):
        values = dict(
            request_id="purchase-1",
            recipient_id="receiver",
            item_key=self.key,
            expected_price=5200,
        )
        values.update(overrides)

        return self.endpoint("purchase")(
            payload=api.ShopGiftRequest(**values),
            db=self.db,
            user=self.db.get(User, "buyer"),
        )

    def count(self, model):
        return self.db.scalar(
            select(func.count()).select_from(model)
        )

    def balance(self):
        return self.db.scalar(
            select(User.lidya).where(User.id == "buyer")
        )

    def stock(self):
        return inventory(
            self.db, api.GIFT_BAG_TABLES, "receiver"
        )

    def history(self, uid, direction):
        return self.endpoint("history")(
            direction=direction,
            limit=50,
            db=self.db,
            user=self.db.get(User, uid),
        )["items"]

    def assert_unchanged(self):
        self.assertEqual(self.balance(), 20000)
        self.assertEqual(self.stock(), [])
        self.assertEqual(self.count(Notification), 0)
        self.assertEqual(self.count(LidyaLedger), 0)
        self.assertEqual(self.count(VipSpendReceipt), 0)
        self.assertEqual(self.count(api.GIFT_BAG_ACTIONS), 0)

    def test_purchase_notification_and_replay(self):
        result = self.buy()
        self.assertTrue(result["fresh"])

        retry = self.buy()
        self.assertFalse(retry["fresh"])

        self.assertEqual(self.balance(), 14800)
        self.assertEqual(self.stock()[0]["quantity"], 1)
        self.assertEqual(self.count(Notification), 1)
        self.assertEqual(self.count(LidyaLedger), 1)
        self.assertEqual(self.count(VipSpendReceipt), 1)

        notice = self.db.scalar(select(Notification))
        self.assertEqual(notice.user_id, "receiver")
        self.assertEqual(notice.kind, "shop_gift")
        self.assertFalse(notice.read)

    def test_history_isolation(self):
        self.buy()

        sent = self.history("buyer", "sent")
        received = self.history("receiver", "received")

        self.assertEqual(len(sent), 1)
        self.assertEqual(len(received), 1)

        self.assertEqual(sent[0]["spent"], 5200)
        self.assertEqual(sent[0]["peer_name"], "receiver")
        self.assertEqual(received[0]["peer_name"], "buyer")

        self.assertNotIn("spent", received[0])
        self.assertNotIn("balance", received[0])

        self.assertEqual(self.history("other", "sent"), [])
        self.assertEqual(self.history("other", "received"), [])
        self.assertEqual(self.history("buyer", "received"), [])

    def test_notification_failure_rolls_back(self):
        with patch.object(
            api, "Notification",
            side_effect=RuntimeError("notification failed")
        ):
            with self.assertRaises(RuntimeError):
                self.buy()

        self.assert_unchanged()

        self.assertTrue(self.buy()["fresh"])

    def test_blocked_recipient(self):
        self.db.add(UserBlock(
            blocker_id="receiver",
            blocked_id="buyer",
        ))
        self.db.commit()

        with self.assertRaises(HTTPException) as ctx:
            self.buy()

        self.assertEqual(ctx.exception.status_code, 403)
        self.assert_unchanged()

    def test_blocked_sender(self):
        self.db.add(UserBlock(
            blocker_id="buyer",
            blocked_id="receiver",
        ))
        self.db.commit()

        with self.assertRaises(HTTPException):
            self.buy()

        self.assert_unchanged()

    def test_existing_permanent_ownership(self):
        self.db.add(UserCosmetic(
            user_id="receiver",
            cosmetic_type="frame",
            asset_key="test-frame.webp",
        ))
        self.db.commit()

        with self.assertRaises(HTTPException):
            self.buy()

        self.assert_unchanged()

    def test_wrong_price(self):
        with self.assertRaises(HTTPException):
            self.buy(expected_price=1)

        self.assert_unchanged()

    def test_moderation_denial(self):
        with patch.object(
            api, "require_feature",
            side_effect=HTTPException(403, "Denied")
        ):
            with self.assertRaises(HTTPException):
                self.buy()

        self.assert_unchanged()


if __name__ == "__main__":
    unittest.main()
