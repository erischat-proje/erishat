import sys
import unittest

from pathlib import Path

sys.path.insert(
    0,str(Path(__file__).resolve().parents[1]/"backend")
)

from app.room_game_demo_engine import (
    create_demo,
    human_action,
    interface_snapshot,
    assert_isolated
)

from app.room_game_demo_scenarios import (
    okey_groups,
    assert_uno_cards
)

from app import okey101_engine as okey
from app import uno_engine as uno


class ScenarioTests(unittest.TestCase):

    def action(self,d,action,**data):
        return human_action(
            d,action,d["state"]["version"],**data
        )

    def test_okey_open_and_finish(self):

        d=create_demo(
            "okey101",
            hand_count=1,
            scenario="okey_finish"
        )

        self.action(
            d,"open",
            groups=okey_groups(),
            finish_tile=79
        )

        self.assertEqual(
            d["state"]["status"],"finished"
        )

        self.assertIn(1,d["state"]["winners"])

        okey.invariant(d["state"])
        assert_isolated(d)

    def test_okey_scenario_conserves_tiles(self):

        d=create_demo(
            "okey101",scenario="okey_finish"
        )

        okey.invariant(d["state"])

        self.assertEqual(
            len(d["state"]["players"][0]["hand"]),22
        )

    def test_uno_last_card(self):

        d=create_demo(
            "uno",scenario="uno_finish"
        )

        card=d["state"]["players"][0]["hand"][0]

        self.action(d,"play",card=card)

        self.assertEqual(
            d["state"]["status"],"finished"
        )

        self.assertIn(1,d["state"]["winners"])

        assert_uno_cards(d["state"])

    def test_uno_draw4_challenge(self):

        d=create_demo(
            "uno",scenario="uno_draw4"
        )

        s=d["state"]

        self.assertEqual(s["phase"],"challenge")
        self.assertEqual(s["turn"],1)

        before=len(s["players"][3]["hand"])

        self.action(d,"challenge")

        self.assertEqual(
            len(d["state"]["players"][3]["hand"]),
            before+4
        )

        self.assertTrue(
            d["state"]["challenge_reveal"]["guilty"]
        )

        assert_uno_cards(d["state"])

    def test_ludo_finish(self):

        for mode in ("solo","paired"):

            d=create_demo(
                "ludo",mode=mode,
                scenario="ludo_finish"
            )

            self.action(d,"move",token=3,die=1)

            self.assertEqual(
                d["state"]["status"],"finished"
            )

            self.assertIn(1,d["state"]["winners"])

    def test_ludo_capture(self):

        d=create_demo(
            "ludo",scenario="ludo_capture"
        )

        self.action(d,"move",token=0,die=3)

        self.assertEqual(
            d["state"]["players"][1]["tokens"][0],-1
        )

        event=next(
            e for e in reversed(d["state"]["events"])
            if e["kind"]=="move"
        )

        self.assertTrue(
            any(
                p["seat"]==2
                for p in event["captured"]
            )
        )

    def test_cross_game_scenario_rejected(self):

        with self.assertRaises(ValueError):
            create_demo(
                "uno",scenario="ludo_finish"
            )

    def test_scenario_identity_and_money(self):

        for game,scenario in [
            ("okey101","okey_finish"),
            ("uno","uno_finish"),
            ("uno","uno_draw4"),
            ("ludo","ludo_finish"),
            ("ludo","ludo_capture")
        ]:

            d=create_demo(game,scenario=scenario)

            assert_isolated(d)

            v=interface_snapshot(d)

            self.assertEqual(v["scenario"],scenario)
            self.assertEqual(v["balance"],0)
            self.assertEqual(v["state"]["pool"],0)


if __name__=="__main__":
    unittest.main(verbosity=2)
