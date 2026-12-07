import os
import unittest

from types import SimpleNamespace
from unittest.mock import patch

from sqlalchemy import (
    create_engine, MetaData, Table,
    Column, String, select,
)
from sqlalchemy.orm import Session

from fastapi import HTTPException

from app.gift_bag_api import (
    register_auth,
    ShopGiftSeen,
    shop_gift_guard,
)
from app.platform_models import Notification


class ShopGiftNotificationTests(unittest.TestCase):

    def setUp(self):
        self.engine = create_engine("sqlite://")

        metadata = MetaData()

        users = Table(
            "users", metadata,
            Column("id", String(64), primary_key=True),
        )

        metadata.create_all(self.engine)
        Notification.__table__.create(self.engine)

        self.db = Session(self.engine)

        self.db.execute(
            users.insert(),
            [{"id": "u1"}, {"id": "u2"}],
        )

        self.user = SimpleNamespace(
            id="u1",
            notifications_enabled=True,
        )

        self.other = SimpleNamespace(
            id="u2",
            notifications_enabled=True,
        )

        self.env = patch.dict(
            os.environ,
            {"SHOP_GIFT_PURCHASE_ENABLED": "true"},
        )

        self.env.start()

        self.router = register_auth(lambda: None)

        self.routes = {
            route.path.rsplit("/", 1)[-1]: route.endpoint
            for route in self.router.routes
        }

    def tearDown(self):
        self.db.close()
        self.engine.dispose()
        self.env.stop()

    def add_notice(self, uid="u1", kind="shop_gift"):
        notice = Notification(
            user_id=uid,
            kind=kind,
            title="Test",
            body="Test gift",
            read=False,
        )

        self.db.add(notice)
        self.db.flush()

        identifier = notice.id
        self.db.commit()

        return identifier

    def inbox(self, user=None):
        return self.routes["inbox"](
            db=self.db,
            user=user or self.user,
        )

    def seen(self, anchor):
        return self.routes["seen"](
            payload=ShopGiftSeen(anchor=anchor),
            db=self.db,
            user=self.user,
        )

    def test_empty_inbox(self):
        self.assertEqual(self.inbox()["unread"], 0)
        self.assertEqual(self.inbox()["anchor"], 0)

    def test_account_isolation(self):
        self.add_notice("u1")
        self.add_notice("u2")
        self.add_notice("u2")

        self.assertEqual(self.inbox()["unread"], 1)
        self.assertEqual(self.inbox(self.other)["unread"], 2)

    def test_other_notification_types_excluded(self):
        self.add_notice(kind="dm_gift")
        self.add_notice(kind="dm_message")
        self.add_notice()

        self.assertEqual(self.inbox()["unread"], 1)

    def test_acknowledge_only_own_gifts(self):
        self.add_notice()
        other = self.add_notice("u2")
        dm = self.add_notice(kind="dm_gift")

        self.seen(dm)

        self.assertEqual(self.inbox()["unread"], 0)

        for identifier in [other, dm]:
            row = self.db.get(Notification, identifier)
            self.assertFalse(row.read)

    def test_newer_notification_preserved(self):
        first = self.add_notice()
        newer = self.add_notice()

        self.seen(first)

        self.assertEqual(self.inbox()["unread"], 1)
        self.assertEqual(self.inbox()["anchor"], newer)

    def test_duplicate_acknowledgement(self):
        first = self.add_notice()

        self.seen(first)
        self.seen(first)

        self.assertEqual(self.inbox()["unread"], 0)

    def test_notification_preference(self):
        self.add_notice()

        self.user.notifications_enabled = False

        data = self.inbox()

        self.assertFalse(data["notifications_enabled"])
        self.assertEqual(data["unread"], 1)

    def test_disabled_feature(self):
        with patch.dict(os.environ, {
            "SHOP_GIFT_PURCHASE_ENABLED": "false",
        }):
            with self.assertRaises(HTTPException) as ctx:
                shop_gift_guard()

            self.assertEqual(ctx.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
