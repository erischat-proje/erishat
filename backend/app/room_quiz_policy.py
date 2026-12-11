"""Server-authoritative Quiz V1 rules."""

import time

MIN_QUESTIONS = 5
MAX_QUESTIONS = 20
DEFAULT_QUESTIONS = 10

MIN_SECONDS = 10
MAX_SECONDS = 30
DEFAULT_SECONDS = 20

OPTION_COUNT = 4

CORRECT_POINTS = 1000
MAX_SPEED_BONUS = 500
MAX_ROUND_POINTS = 1500

MAX_SAFE_INTEGER = 2**53 - 1

SUPPORTED_LANGUAGES = frozenset(("tr", "az"))


class QuizPolicyError(ValueError):
    pass


def server_now_ms():
    return time.time_ns() // 1_000_000


def strict_int(value, minimum, maximum):
    if type(value) is not int:
        raise QuizPolicyError("quiz_invalid_integer")

    if not minimum <= value <= maximum:
        raise QuizPolicyError("quiz_invalid_range")

    return value


def validate_settings(
    question_count=DEFAULT_QUESTIONS,
    answer_seconds=DEFAULT_SECONDS,
    language="tr",
):
    strict_int(
        question_count,
        MIN_QUESTIONS,
        MAX_QUESTIONS,
    )

    strict_int(
        answer_seconds,
        MIN_SECONDS,
        MAX_SECONDS,
    )

    if (
        type(language) is not str
        or language not in SUPPORTED_LANGUAGES
    ):
        raise QuizPolicyError(
            "quiz_invalid_language"
        )

    return {
        "question_count": question_count,
        "answer_seconds": answer_seconds,
        "language": language,
    }


def validate_choice(choice):
    return strict_int(
        choice, 0, OPTION_COUNT - 1
    )


def validate_round_window(
    opened_at_ms, deadline_at_ms
):
    strict_int(
        opened_at_ms, 0, MAX_SAFE_INTEGER
    )

    strict_int(
        deadline_at_ms, 0, MAX_SAFE_INTEGER
    )

    duration = deadline_at_ms - opened_at_ms

    if not (
        MIN_SECONDS * 1000
        <= duration
        <= MAX_SECONDS * 1000
    ):
        raise QuizPolicyError(
            "quiz_invalid_round_window"
        )

    return duration


def score_answer(
    *,
    choice,
    correct_choice,
    opened_at_ms,
    deadline_at_ms,
    received_at_ms,
):
    validate_choice(choice)
    validate_choice(correct_choice)

    duration = validate_round_window(
        opened_at_ms, deadline_at_ms
    )

    strict_int(
        received_at_ms, 0, MAX_SAFE_INTEGER
    )

    if received_at_ms < opened_at_ms:
        raise QuizPolicyError(
            "quiz_round_not_started"
        )

    if received_at_ms >= deadline_at_ms:
        raise QuizPolicyError(
            "quiz_round_closed"
        )

    elapsed = received_at_ms - opened_at_ms
    correct = choice == correct_choice

    bonus = (
        MAX_SPEED_BONUS
        * (duration - elapsed)
        // duration
    ) if correct else 0

    return {
        "correct": correct,
        "elapsed_ms": elapsed,
        "speed_bonus": bonus,
        "points": (
            CORRECT_POINTS + bonus
            if correct else 0
        ),
    }
