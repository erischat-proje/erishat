import sys
import unittest

from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

sys.path.insert(
    0,str(Path(__file__).resolve().parents[1]/"backend")
)

from app.room_game_demo_store import DemoStore

from app.room_game_demo_engine import (
    create_demo,
    human_action,
    interface_snapshot
)


class AtomicDemoTests(unittest.TestCase):

    def setUp(self):
        self.store=DemoStore()

    def test_snapshot_failure_rollback(self):
        v=self.store.create("da1","ludo")
        did=v["demo_id"]

        before=deepcopy(
            self.store.sessions["da1"]["demo"]
        )

        with patch(
            "app.room_game_demo_store.interface_snapshot",
            side_effect=RuntimeError("snapshot failure")
        ):
            with self.assertRaises(RuntimeError):
                self.store.action(
                    "da1",did,"roll",
                    before["state"]["version"]
                )

        self.assertEqual(
            self.store.sessions["da1"]["demo"],
            before
        )

    def test_bot_batch_failure_rollback(self):
        v=self.store.create("da1","ludo")

        d=self.store.sessions["da1"]["demo"]
        d["state"]["turn"]=2

        before=deepcopy(d)

        def failing_batch(trial,limit):
            trial["state"]["version"]+=1
            raise ValueError("bot failure")

        with patch(
            "app.room_game_demo_store.advance_bots",
            side_effect=failing_batch
        ):
            with self.assertRaises(ValueError):
                self.store.bots(
                    "da1",v["demo_id"],
                    before["state"]["version"],2
                )

        self.assertEqual(d,before)

    def test_invalid_tile_rollback(self):
        d=create_demo("okey101")
        before=deepcopy(d)

        with self.assertRaises(ValueError):
            human_action(
                d,"discard",
                d["state"]["version"],
                tile=999
            )

        self.assertEqual(d,before)

    def test_invalid_ludo_move_rollback(self):
        d=create_demo("ludo")
        before=deepcopy(d)

        with self.assertRaises(ValueError):
            human_action(
                d,"move",
                d["state"]["version"],
                token=99
            )

        self.assertEqual(d,before)

    def test_preview_does_not_mutate_state(self):
        d=create_demo("okey101")
        before=deepcopy(d)

        result=human_action(
            d,"preview_lay",
            d["state"]["version"]
        )

        self.assertIn("processing_plan",result)
        self.assertEqual(d,before)

    def test_separate_game_instances(self):
        a=create_demo("okey101")
        b=create_demo("okey101")

        before=deepcopy(b)

        human_action(
            a,"discard",
            a["state"]["version"],
            tile=a["state"]["players"][0]["hand"][0]
        )

        self.assertEqual(b,before)

    def test_public_snapshot_is_independent(self):
        for game in ("okey101","uno","ludo"):
            d=create_demo(game)

            before=deepcopy(d)

            result=interface_snapshot(d)
            result["state"]["players"][0]["name"]="changed"
            result["state"]["pool"]=999

            self.assertEqual(d,before)


if __name__=="__main__":
    unittest.main(verbosity=2)
