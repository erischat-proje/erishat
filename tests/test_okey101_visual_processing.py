import copy
import unittest

from test_okey101_smart_auto_lay import rules, fixture


class VisualProcessingTests(unittest.TestCase):

    def state(self):

        s=fixture([6,5,26])

        g=s["melds"][0]

        old=g["tiles"][2]

        s["stock"].remove(78)
        s["stock"].append(old)

        g["tiles"][2]=78

        rules.invariant(s)

        return s

    def test_exact_replacement(self):

        s=self.state()

        options=rules.replacement_options(s,1)

        self.assertEqual(options,[{
            "tile":5,
            "meld_id":"000000000001",
            "index":2,
            "face":[0,6]
        }])

    def test_read_only(self):

        s=self.state()
        before=copy.deepcopy(s)

        rules.replacement_options(s,1)

        self.assertEqual(s,before)

    def test_unopened_player(self):

        s=self.state()
        s["players"][0]["opened"]=None

        self.assertEqual(
            rules.replacement_options(s,1),[]
        )

    def test_wrong_turn(self):

        s=self.state()
        s["turn"]=2

        self.assertEqual(
            rules.replacement_options(s,1),[]
        )

    def test_draw_phase(self):

        s=self.state()
        s["phase"]="draw"

        self.assertEqual(
            rules.replacement_options(s,1),[]
        )

    def test_incomplete_set_not_replaceable(self):

        s=self.state()

        s["melds"][0]["kind"]="set"

        self.assertEqual(
            rules.replacement_options(s,1),[]
        )

    def test_real_joker_not_replacement(self):

        s=self.state()

        s["players"][0]["hand"]=[91]

        self.assertEqual(
            rules.replacement_options(s,1),[]
        )


if __name__=="__main__":
    unittest.main(verbosity=2)
