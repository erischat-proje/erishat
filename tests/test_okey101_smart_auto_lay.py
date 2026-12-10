import copy
import importlib.util
import unittest

from pathlib import Path

path=(
    Path(__file__).resolve().parents[1]
    /"backend/app/okey101_engine.py"
)

spec=importlib.util.spec_from_file_location(
    "okey101_engine",path
)

rules=importlib.util.module_from_spec(spec)
spec.loader.exec_module(rules)


def fixture(hand=None,opened="series"):

    hand=list(
        [6,5,26] if hand is None else hand
    )

    melds=[
        {
            "id":"000000000001",
            "owner":2,
            "kind":"run",
            "tiles":[3,4,18],
            "faces":[[0,4],[0,5],[0,6]],
            "tile_owners":[2,2,2]
        },
        {
            "id":"000000000002",
            "owner":3,
            "kind":"run",
            "tiles":[7,8,9],
            "faces":[[0,8],[0,9],[0,10]],
            "tile_owners":[3,3,3]
        }
    ]

    state={
        "status":"playing",
        "phase":"discard",
        "turn":1,
        "turn_seq":2,
        "version":10,
        "events":[],
        "indicator":103,
        "joker":[3,1],
        "mode":"solo",
        "progressive":False,
        "threshold":101,
        "pair_threshold":5,
        "pair_laid":0,
        "taken":None,
        "melds":melds,
        "discards":{
            str(n):[] for n in range(1,5)
        },
        "players":[
            {
                "seat":n,
                "hand":hand if n==1 else [],
                "opened":opened if n==1 else "series",
                "opened_turn":0,
                "opening_points":101
            }
            for n in range(1,5)
        ]
    }

    occupied=set(hand)|{103}

    for g in melds:
        occupied.update(g["tiles"])

    state["stock"]=[
        t for t in range(106)
        if t not in occupied
    ]

    rules.invariant(state)

    return state


class SmartAutoLayTests(unittest.TestCase):

    def test_improves_greedy_plan(self):

        s=fixture()

        old=rules._greedy_auto_plan(s,1)
        new=rules.auto_plan(s,1)

        self.assertEqual(len(old),1)
        self.assertEqual(len(new),2)

        self.assertEqual(
            [o["tile"] for o in new],
            [6,5]
        )

        self.assertTrue(
            all(
                o["meld_id"]=="000000000002"
                for o in new
            )
        )

    def test_atomic_execution_and_conservation(self):

        s=fixture()

        plan=rules.auto_plan(s,1)

        rules.auto_lay(s,1,expected=plan)

        self.assertEqual(
            rules.player(s,1)["hand"],[26]
        )

        self.assertEqual(
            s["melds"][1]["faces"],
            [[0,n] for n in range(6,11)]
        )

        rules.invariant(s)

    def test_preview_is_read_only(self):

        s=fixture()
        before=copy.deepcopy(s)

        rules.auto_plan(s,1)

        self.assertEqual(s,before)

    def test_deterministic_plan(self):

        s=fixture()

        expected=rules.auto_plan(s,1)

        for _ in range(10):

            self.assertEqual(
                rules.auto_plan(s,1),
                expected
            )

    def test_real_joker_never_automatically_used(self):

        s=fixture([6,5,78,26])

        self.assertTrue(rules.wild(s,78))

        plan=rules.auto_plan(s,1)

        self.assertNotIn(
            78,[o["tile"] for o in plan]
        )

        rules.auto_lay(s,1,expected=plan)

        self.assertIn(
            78,rules.player(s,1)["hand"]
        )

        rules.invariant(s)

    def test_final_discard_never_consumed(self):

        s=fixture([6,5])

        plan=rules.auto_plan(s,1)

        self.assertEqual(len(plan),1)

        rules.auto_lay(s,1,expected=plan)

        self.assertEqual(
            len(rules.player(s,1)["hand"]),1
        )

        rules.invariant(s)

    def test_selected_tiles_only(self):

        s=fixture()

        plan=rules.auto_plan(s,1,[6])

        self.assertEqual(
            [o["tile"] for o in plan],[6]
        )

    def test_taken_tile_priority(self):

        s=fixture([6,5,26])

        s["taken"]=5

        plan=rules.auto_plan(s,1)

        self.assertIn(
            5,[o["tile"] for o in plan]
        )

    def test_pair_player_remaining_limit(self):

        s=fixture(opened="pair")

        s["pair_laid"]=1

        plan=rules.auto_plan(s,1)

        self.assertEqual(len(plan),1)

        rules.auto_lay(s,1,expected=plan)

        self.assertEqual(s["pair_laid"],2)

        self.assertEqual(
            rules.auto_plan(s,1),[]
        )

    def test_unopened_player_cannot_process(self):

        s=fixture(opened=None)

        self.assertEqual(
            rules.auto_plan(s,1),[]
        )

    def test_wrong_turn_rejected(self):

        s=fixture()
        s["turn"]=2

        with self.assertRaises(ValueError):
            rules.auto_plan(s,1)

    def test_unknown_or_duplicate_tile_rejected(self):

        s=fixture()

        for tiles in ([99],[6,6]):

            with self.assertRaises(ValueError):
                rules.auto_plan(s,1,tiles)

    def test_changed_plan_rejected_without_mutation(self):

        s=fixture()

        plan=rules.auto_plan(s,1)
        before=copy.deepcopy(s)

        with self.assertRaises(ValueError):
            rules.auto_lay(
                s,1,expected=plan[:1]
            )

        self.assertEqual(s,before)

    def test_search_budget_preserves_valid_fallback(self):

        s=fixture()

        original=rules.AUTO_SEARCH_LIMIT

        try:
            rules.AUTO_SEARCH_LIMIT=1

            plan=rules.auto_plan(s,1)

            self.assertEqual(
                plan,
                rules._greedy_auto_plan(s,1)
            )

            rules.auto_lay(s,1,expected=plan)

            rules.invariant(s)

        finally:
            rules.AUTO_SEARCH_LIMIT=original


if __name__=="__main__":
    unittest.main(verbosity=2)
