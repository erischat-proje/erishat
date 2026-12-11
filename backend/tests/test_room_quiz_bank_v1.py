import sys
import unittest

from collections import Counter
from pathlib import Path

sys.path.insert(
    0, str(Path(__file__).resolve().parents[1])
)

from app import room_quiz_bank as bank
from app.room_quiz_policy import QuizPolicyError
from app.room_quiz_questions import QUESTION_DATA


class QuizBankTests(unittest.TestCase):

    def test_bank_size(self):
        self.assertGreaterEqual(len(bank.BANK), 1090)

    def test_categories(self):
        self.assertEqual(
            Counter(q.category for q in bank.parse_bank(QUESTION_DATA)),
            dict.fromkeys(("culture", "geography", "science", "math"), 10),
        )

    def test_unique_ids(self):
        self.assertEqual(
            len({q.id for q in bank.BANK}), len(bank.BANK)
        )

    def test_bilingual_options(self):
        for q in bank.BANK:
            self.assertTrue(q.tr_prompt)
            self.assertTrue(q.az_prompt)

            self.assertEqual(len(q.tr_options), 4)
            self.assertEqual(len(q.az_options), 4)

    def test_default_selection(self):
        result = bank.create_rounds(10, "tr")

        self.assertEqual(len(result), 10)
        self.assertEqual(
            [r["round_number"] for r in result],
            list(range(1, 11))
        )

    def test_maximum_selection(self):
        result = bank.create_rounds(20, "az")

        self.assertEqual(len(result), 20)
        self.assertEqual(
            len({r["question_id"] for r in result}),
            20
        )

    def test_correct_choice_mapping(self):
        for q in bank.BANK:
            for language in ("tr", "az"):
                source = getattr(
                    q, language + "_options"
                )

                for _ in range(5):
                    row = bank.snapshot(
                        q, language, 1
                    )

                    self.assertEqual(
                        row["options"][
                            row["correct_choice"]
                        ],
                        source[0],
                    )

                    self.assertCountEqual(
                        row["options"], source
                    )

    def test_language_mapping(self):
        for q in bank.BANK:
            for language in ("tr", "az"):
                row = bank.snapshot(
                    q, language, 1
                )

                self.assertEqual(
                    row["question_text"],
                    getattr(q, language + "_prompt"),
                )

    def test_invalid_count(self):
        for value in (0, 4, 21, True, "10"):
            with self.assertRaises(QuizPolicyError):
                bank.create_rounds(value, "tr")

    def test_invalid_language(self):
        for value in ("en", "", None):
            with self.assertRaises(QuizPolicyError):
                bank.create_rounds(10, value)

    def test_malformed_bank(self):
        for raw in (
            "",
            "invalid",
            QUESTION_DATA.replace(
                "g02|", "g01|", 1
            ),
            QUESTION_DATA.replace(
                "|16|12|18|20|",
                "|16|16|18|20|", 1
            ),
        ):
            with self.assertRaises(QuizPolicyError):
                bank.parse_bank(raw)

    def test_snapshot_isolation(self):
        q = bank.BANK[0]

        first = bank.snapshot(q, "tr", 1)
        first["options"][0] = "modified"

        second = bank.snapshot(q, "tr", 1)

        self.assertNotIn(
            "modified", second["options"]
        )

        self.assertEqual(
            set(second["options"]),
            set(q.tr_options)
        )


if __name__ == "__main__":
    unittest.main()
