import sys
import unittest

from pathlib import Path
from unittest.mock import patch

sys.path.insert(
    0,str(Path(__file__).resolve().parents[1]/"backend")
)

from app.room_game_demo_store import DemoStore


class DemoStoreTests(unittest.TestCase):

    def setUp(self):
        self.store=DemoStore()

    def test_account_isolation(self):
        a=self.store.create("da1","okey101")
        b=self.store.create("da2","uno")

        self.assertNotEqual(a["demo_id"],b["demo_id"])

        with self.assertRaises(KeyError):
            self.store.snapshot("da2",a["demo_id"])

        with self.assertRaises(KeyError):
            self.store.close("da2",a["demo_id"])

        self.assertEqual(
            self.store.snapshot(
                "da1",a["demo_id"]
            )["demo_id"],a["demo_id"]
        )

    def test_cross_account_action_denied(self):
        a=self.store.create("da1","ludo")

        with self.assertRaises(KeyError):
            self.store.action(
                "da2",a["demo_id"],"roll",
                a["state"]["version"]
            )

        with self.assertRaises(KeyError):
            self.store.bots(
                "da2",a["demo_id"],
                a["state"]["version"]
            )

    def test_replace_invalidates_old_session(self):
        a=self.store.create("da1","ludo")
        b=self.store.create("da1","uno")

        with self.assertRaises(KeyError):
            self.store.snapshot("da1",a["demo_id"])

        self.assertEqual(
            self.store.snapshot(
                "da1",b["demo_id"]
            )["game"],"uno"
        )

    def test_close(self):
        a=self.store.create("da1","ludo")

        self.store.close("da1",a["demo_id"])

        with self.assertRaises(KeyError):
            self.store.snapshot("da1",a["demo_id"])

    def test_revoke(self):
        a=self.store.create("da1","uno")

        self.store.revoke("da1")

        with self.assertRaises(KeyError):
            self.store.snapshot("da1",a["demo_id"])

    def test_expiration(self):
        with patch(
            "app.room_game_demo_store.time.monotonic",
            return_value=100
        ):
            a=self.store.create("da1","ludo")

        with patch(
            "app.room_game_demo_store.time.monotonic",
            return_value=1900
        ):
            with self.assertRaises(KeyError):
                self.store.snapshot(
                    "da1",a["demo_id"]
                )

    def test_capacity(self):
        store=DemoStore(capacity=1)

        store.create("da1","uno")

        with self.assertRaises(OverflowError):
            store.create("da2","ludo")

        store.create("da1","ludo")

        self.assertEqual(len(store.sessions),1)

    def test_stale_bot_version(self):
        a=self.store.create("da1","okey101")

        with self.assertRaises(ValueError):
            self.store.bots(
                "da1",a["demo_id"],
                a["state"]["version"]-1
            )

    def test_action_and_replay(self):
        a=self.store.create("da1","ludo")

        version=a["state"]["version"]

        b=self.store.action(
            "da1",a["demo_id"],"roll",version
        )

        self.assertGreater(
            b["state"]["version"],version
        )

        with self.assertRaises(ValueError):
            self.store.action(
                "da1",a["demo_id"],"roll",version
            )

        self.assertEqual(b["balance"],0)
        self.assertEqual(b["state"]["pool"],0)


if __name__=="__main__":
    unittest.main(verbosity=2)
