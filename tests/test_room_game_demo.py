import sys
import unittest

from pathlib import Path
from copy import deepcopy

sys.path.insert(
    0,str(Path(__file__).resolve().parents[1]/"backend")
)

from app.room_game_demo_engine import (
    GAMES,
    create_demo,
    assert_isolated,
    bot_step,
    human_action,
    advance_bots,
    interface_snapshot
)

from app import okey101_engine as okey
from app import uno_engine as uno


class DemoTests(unittest.TestCase):

    def action(self,d,action,**data):
        return human_action(
            d,action,d["state"]["version"],**data
        )

    def test_all_game_modes(self):
        ids=set()

        for game in GAMES:
            for mode in ("solo","paired"):
                d=create_demo(game,mode)

                assert_isolated(d)

                self.assertNotIn(d["demo_id"],ids)
                ids.add(d["demo_id"])

                v=interface_snapshot(d)

                self.assertTrue(v["demo"])
                self.assertEqual(v["balance"],0)
                self.assertEqual(v["state"]["pool"],0)
                self.assertEqual(len(v["seats"]),4)

        self.assertEqual(len(ids),6)

    def test_okey_discard(self):
        d=create_demo("okey101")
        s=d["state"]

        tile=next(
            t for t in s["players"][0]["hand"]
            if not okey.wild(s,t)
        )

        self.action(d,"discard",tile=tile)

        self.assertEqual(d["state"]["turn"],2)

        okey.invariant(d["state"])

    def test_okey_bot_followup(self):
        d=create_demo("okey101")
        tile=d["state"]["players"][0]["hand"][0]

        self.action(d,"discard",tile=tile)

        self.assertTrue(bot_step(d))

        okey.invariant(d["state"])

    def test_ludo_roll(self):
        d=create_demo("ludo")
        old=d["state"]["version"]

        self.action(d,"roll")

        self.assertGreater(d["state"]["version"],old)
        assert_isolated(d)

    def test_uno_real_action(self):
        d=create_demo("uno")

        for _ in range(32):
            s=d["state"]

            if s["turn"]==1:
                break

            self.assertTrue(bot_step(d))

        s=d["state"]

        self.assertEqual(s["turn"],1)
        old=s["version"]

        if s["phase"]=="opening_color":
            self.action(d,"color",color="red")

        elif s["phase"]=="challenge":
            self.action(d,"accept4")

        elif s["phase"]=="drawn":
            self.action(d,"pass")

        else:
            self.action(d,"draw")

        self.assertGreater(d["state"]["version"],old)

    def test_invalid_action_is_atomic(self):
        for game in GAMES:
            d=create_demo(game)
            before=deepcopy(d)

            with self.assertRaises(ValueError):
                self.action(d,"withdraw")

            self.assertEqual(d,before)

    def test_stale_version_rejected(self):
        for game in GAMES:
            d=create_demo(game)
            before=deepcopy(d)

            action={
                "okey101":"discard",
                "uno":"draw",
                "ludo":"roll"
            }[game]

            with self.assertRaises(ValueError):
                human_action(
                    d,action,d["state"]["version"]-1
                )

            self.assertEqual(d,before)

    def test_out_of_turn_rejected(self):
        for game in GAMES:
            d=create_demo(game)

            d["state"]["turn"]=2

            before=deepcopy(d)

            action={
                "okey101":"discard",
                "uno":"draw",
                "ludo":"roll"
            }[game]

            with self.assertRaises(ValueError):
                self.action(d,action)

            self.assertEqual(d,before)

    def test_bots_stop_on_human_turn(self):
        for game in GAMES:
            d=create_demo(game)

            d["state"]["turn"]=1

            before=deepcopy(d)

            self.assertEqual(advance_bots(d,32),0)

            self.assertEqual(d,before)

    def test_hidden_hands(self):
        for game in ("okey101","uno"):
            d=create_demo(game)
            v=interface_snapshot(d)

            for p in v["state"]["players"]:
                if p["bot"]:
                    self.assertNotIn("hand",p)
                else:
                    self.assertIn("hand",p)

            self.assertNotIn("stock",v["state"])

    def test_money_isolation(self):
        for game in GAMES:
            d=create_demo(game)

            for key in ("stake","pool"):
                invalid=deepcopy(d)
                invalid["state"][key]=50

                with self.assertRaises(ValueError):
                    assert_isolated(invalid)

            invalid=deepcopy(d)
            invalid["state"]["payouts"]={"real":50}

            with self.assertRaises(ValueError):
                assert_isolated(invalid)

    def test_real_identity_rejected(self):
        for game in GAMES:
            d=create_demo(game)
            d["state"]["players"][0]["user_id"]="real"

            with self.assertRaises(ValueError):
                assert_isolated(d)

    def test_okey_next_hand(self):
        d=create_demo("okey101",hand_count=3)

        okey.finish_hand(d["state"],winner=1)

        self.action(d,"next_hand")

        self.assertEqual(d["state"]["hand_number"],2)
        self.assertEqual(d["state"]["status"],"playing")

    def test_uno_next_hand(self):
        d=create_demo("uno",victory="points")

        uno.finish(d["state"],1)

        self.assertEqual(
            d["state"]["status"],"hand_finished"
        )

        self.action(d,"next_hand")

        self.assertEqual(d["state"]["hand_no"],2)
        self.assertEqual(d["state"]["status"],"playing")


if __name__=="__main__":
    unittest.main(verbosity=2)
