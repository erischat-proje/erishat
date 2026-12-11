import importlib.util
import os
import unittest

from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def load(name):
    path = ROOT / "app" / (name + ".py")

    spec = importlib.util.spec_from_file_location(
        name, path
    )

    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)

    return module


policy = load("room_quiz_policy")
activation = load("room_quiz_activation")


class QuizPolicyTests(unittest.TestCase):

    def score(self, elapsed=0, choice=1):
        return policy.score_answer(
            choice=choice,
            correct_choice=1,
            opened_at_ms=100000,
            deadline_at_ms=120000,
            received_at_ms=100000 + elapsed,
        )

    def test_disabled_default(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(activation.enabled())

    def test_activation_epoch(self):
        with patch.dict(os.environ, {
            "ROOM_QUIZ_ENABLED": "true",
            "ROOM_QUIZ_EPOCH": "quiz-test-epoch-1234",
        }, clear=True):
            self.assertTrue(activation.enabled())

    def test_invalid_activation_epoch(self):
        for epoch in ("", "short", "invalid epoch"):
            with patch.dict(os.environ, {
                "ROOM_QUIZ_ENABLED": "true",
                "ROOM_QUIZ_EPOCH": epoch,
            }, clear=True):
                self.assertFalse(activation.enabled())

    def test_disabled_with_valid_epoch(self):
        with patch.dict(os.environ, {
            "ROOM_QUIZ_ENABLED": "false",
            "ROOM_QUIZ_EPOCH": "quiz-test-epoch-1234",
        }, clear=True):
            self.assertFalse(activation.enabled())

    def test_default_settings(self):
        self.assertEqual(
            policy.validate_settings(),
            {
                "question_count": 10,
                "answer_seconds": 20,
                "language": "tr",
            }
        )

    def test_question_limits(self):
        for value in (4, 21, True, "10", 10.0):
            with self.assertRaises(
                policy.QuizPolicyError
            ):
                policy.validate_settings(
                    question_count=value
                )

    def test_duration_limits(self):
        for value in (9, 31, True, "20", 20.0):
            with self.assertRaises(
                policy.QuizPolicyError
            ):
                policy.validate_settings(
                    answer_seconds=value
                )

    def test_languages(self):
        for value in ("tr", "az"):
            self.assertEqual(
                policy.validate_settings(
                    language=value
                )["language"],
                value
            )

        for value in ("en", None, [], True):
            with self.assertRaises(
                policy.QuizPolicyError
            ):
                policy.validate_settings(
                    language=value
                )

    def test_choice_limits(self):
        for value in range(4):
            self.assertEqual(
                policy.validate_choice(value),
                value
            )

        for value in (-1, 4, True, "1", 1.0):
            with self.assertRaises(
                policy.QuizPolicyError
            ):
                policy.validate_choice(value)

    def test_maximum_points(self):
        self.assertEqual(
            self.score()["points"], 1500
        )

    def test_half_time_score(self):
        self.assertEqual(
            self.score(10000)["points"], 1250
        )

    def test_last_millisecond(self):
        self.assertEqual(
            self.score(19999)["points"], 1000
        )

    def test_wrong_answer(self):
        self.assertEqual(
            self.score(1000, 2)["points"], 0
        )

    def test_before_round(self):
        with self.assertRaises(
            policy.QuizPolicyError
        ):
            self.score(-1)

    def test_deadline_rejected(self):
        with self.assertRaises(
            policy.QuizPolicyError
        ):
            self.score(20000)

    def test_late_answer_rejected(self):
        with self.assertRaises(
            policy.QuizPolicyError
        ):
            self.score(21000)

    def test_invalid_window(self):
        for start, end in (
            (100, 100),
            (100, 99),
            (100, 200),
            (100, 100000),
        ):
            with self.assertRaises(
                policy.QuizPolicyError
            ):
                policy.validate_round_window(
                    start, end
                )

    def test_score_is_monotonic(self):
        scores = [
            self.score(ms)["points"]
            for ms in range(0, 20000, 100)
        ]

        self.assertEqual(
            scores, sorted(scores, reverse=True)
        )

    def test_server_clock(self):
        self.assertGreater(
            policy.server_now_ms(), 0
        )


if __name__ == "__main__":
    unittest.main()
