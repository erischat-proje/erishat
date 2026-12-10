import sys
import copy
import unittest

from pathlib import Path

sys.path.insert(
    0,str(
        Path(__file__).resolve().parents[1]
        /"backend"
    )
)

from app import okey101_engine as rules

from app.room_game_demo_engine import (
    create_demo,
    human_action,
    interface_snapshot,
    assert_isolated
)

SCENARIOS=[
    "okey_open",
    "okey_pairs",
    "okey_process",
    "okey_replace",
    "okey_pair_process"
]


class AdvancedDemoTests(unittest.TestCase):

    def create(self,scenario,**kwargs):

        return create_demo(
            "okey101",
            scenario=scenario,
            **kwargs
        )

    def action(self,d,action,**data):

        return human_action(
            d,action,
            d["state"]["version"],
            **data
        )

    def test_all_scenarios_conserve_tiles(self):

        for scenario in SCENARIOS:

            for mode in ("solo","paired"):

                for progressive in (False,True):

                    d=self.create(
                        scenario,
                        mode=mode,
                        progressive=progressive
                    )

                    rules.invariant(d["state"])

                    assert_isolated(d)

    def test_series_opening(self):

        d=self.create("okey_open")

        groups=[
            dict(
                kind="run",
                tiles=list(
                    range(c*26+6,c*26+10)
                ),
                faces=[
                    [c,n] for n in range(7,11)
                ]
            )
            for c in range(3)
        ]

        self.action(d,"open",groups=groups)

        p=d["state"]["players"][0]

        self.assertEqual(p["opened"],"series")
        self.assertEqual(p["opening_points"],102)
        self.assertEqual(len(p["hand"]),10)

        rules.invariant(d["state"])

    def test_five_pair_opening(self):

        d=self.create("okey_pairs")

        groups=[
            dict(
                kind="pair",
                tiles=[n,n+13],
                faces=[[0,n+1],[0,n+1]]
            )
            for n in range(5)
        ]

        self.action(d,"open",groups=groups)

        p=d["state"]["players"][0]

        self.assertEqual(p["opened"],"pair")
        self.assertEqual(p["opening_points"],5)
        self.assertEqual(len(p["hand"]),12)

        rules.invariant(d["state"])

    def test_automatic_chain_processing(self):

        d=self.create("okey_process")

        before=copy.deepcopy(d)

        preview=self.action(
            d,"preview_lay",tiles=None
        )

        self.assertEqual(d,before)

        plan=preview["processing_plan"]

        self.assertEqual(
            [o["tile"] for o in plan],
            [6,5]
        )

        self.action(
            d,"auto_lay",
            tiles=None,plan=plan
        )

        self.assertEqual(
            d["state"]["players"][0]["hand"],
            [26]
        )

        rules.invariant(d["state"])

    def test_joker_replacement_hint(self):

        d=self.create("okey_replace")

        v=interface_snapshot(d)

        self.assertIn(
            dict(
                tile=30,
                meld_id="000000000001",
                index=1,
                face=[1,5]
            ),
            v["replace_options"]
        )

    def test_actual_joker_replacement(self):

        d=self.create("okey_replace")

        self.action(
            d,"replace",
            tile=30,
            meld_id="000000000001",
            index=1
        )

        self.assertIn(
            78,d["state"]["players"][0]["hand"]
        )

        self.assertEqual(
            d["state"]["melds"][0]["tiles"][1],
            30
        )

        rules.invariant(d["state"])

    def test_pair_processing_two_tile_limit(self):

        d=self.create("okey_pair_process")

        plan=rules.auto_plan(d["state"],1)

        self.assertEqual(len(plan),2)

        self.action(
            d,"auto_lay",
            tiles=None,
            plan=plan
        )

        self.assertEqual(
            d["state"]["pair_laid"],2
        )

        self.assertEqual(
            rules.auto_plan(d["state"],1),[]
        )

        rules.invariant(d["state"])

    def test_stale_plan_remains_atomic(self):

        d=self.create("okey_process")

        before=copy.deepcopy(d)

        with self.assertRaises(ValueError):

            self.action(
                d,"auto_lay",
                tiles=None,
                plan=[]
            )

        self.assertEqual(d,before)

    def test_private_and_zero_currency(self):

        for scenario in SCENARIOS:

            d=self.create(scenario)

            v=interface_snapshot(d)

            self.assertEqual(v["balance"],0)

            self.assertEqual(
                v["state"]["pool"],0
            )

            self.assertNotIn("stock",v["state"])

            for p in v["state"]["players"]:

                self.assertTrue(
                    p["user_id"].startswith("demo-")
                )

                self.assertEqual(
                    "hand" in p,
                    p["seat"]==1
                )

    def test_wrong_game_scenario_rejected(self):

        for game in ("uno","ludo"):

            for scenario in SCENARIOS:

                with self.assertRaises(ValueError):

                    create_demo(
                        game,scenario=scenario
                    )


if __name__=="__main__":
    unittest.main(verbosity=2)
