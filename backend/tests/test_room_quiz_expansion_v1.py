import sys
import unittest

from pathlib import Path
from collections import Counter

sys.path.insert(
    0, str(Path(__file__).resolve().parents[1])
)

from app import room_quiz_bank as bank
from app import room_quiz_expansion as expansion
from app.room_quiz_policy import QuizPolicyError


class ExpansionTests(unittest.TestCase):

    def test_release_target(self):
        self.assertEqual(
            sum(expansion.CATEGORY_TARGETS.values()),
            10000
        )

    def test_math_count(self):
        self.assertEqual(
            len(expansion.math_rows()), 990
        )

    def test_geography_count(self):
        self.assertEqual(
            len(expansion.geography_rows()), 60
        )

    def test_math_families(self):
        counts = Counter(
            line.split("|")[0].split("_")[1]
            for line in expansion.math_rows()
        )

        self.assertEqual(len(counts), 9)
        self.assertTrue(
            all(v == 110 for v in counts.values())
        )

    def test_difficulty_metadata(self):
        self.assertEqual(
            {q.difficulty for q in bank.BANK},
            {"easy", "medium", "hard"},
        )

    def test_balanced_selection(self):
        index = {
            q.id: q.category for q in bank.BANK
        }

        result = bank.create_rounds(20, "tr")

        counts = Counter(
            index[row["question_id"]]
            for row in result
        )

        self.assertLessEqual(
            max(counts.values())-min(counts.values()),
            1,
        )

    def test_category_filter(self):
        index = {
            q.id: q for q in bank.BANK
        }

        result = bank.create_rounds(
            10, "az", category="geography"
        )

        self.assertTrue(all(
            index[r["question_id"]].category == "geography"
            for r in result
        ))

    def test_difficulty_filter(self):
        index = {
            q.id: q for q in bank.BANK
        }

        result = bank.create_rounds(
            20, "tr", difficulty="hard"
        )

        self.assertTrue(all(
            index[r["question_id"]].difficulty == "hard"
            for r in result
        ))

    def test_invalid_filters(self):
        for args in (
            {"category": "invalid"},
            {"difficulty": "invalid"},
            {"category": []},
        ):
            with self.assertRaises(QuizPolicyError):
                bank.create_rounds(10, "tr", **args)

    def test_release_not_complete(self):
        self.assertGreater(
            sum(expansion.release_gaps(
                bank.BANK
            ).values()),
            0
        )


if __name__ == "__main__":
    unittest.main()
