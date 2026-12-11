"""Validated private question bank and round snapshots."""

import re
import secrets
import unicodedata

from dataclasses import dataclass

from .room_quiz_questions import QUESTION_DATA
from .room_quiz_policy import (
    QuizPolicyError,
    validate_settings,
    MAX_QUESTIONS,
)

from pathlib import Path
from .room_quiz_expansion import (
    CATEGORY_TARGETS,
    DIFFICULTIES,
    expansion_data,
    release_gaps,
)

CATEGORIES = frozenset(CATEGORY_TARGETS)



@dataclass(frozen=True)
class Question:
    id: str
    category: str
    tr_prompt: str
    tr_options: tuple
    az_prompt: str
    az_options: tuple
    difficulty: str = "easy"


def normalized(value):
    return unicodedata.normalize(
        "NFKC", value
    ).casefold().strip()


def clean_text(value, maximum):
    if (
        not value
        or len(value) > maximum
        or any(
            unicodedata.category(c).startswith("C")
            for c in value
        )
    ):
        raise QuizPolicyError(
            "quiz_invalid_bank_text"
        )

    return value


def parse_bank(raw):
    result = []
    ids = set()
    prompts = {"tr": set(), "az": set()}

    for line in raw.strip().splitlines():
        parts = [
            part.strip()
            for part in line.split("|")
        ]

        if len(parts) not in (12, 13):
            raise QuizPolicyError(
                "quiz_invalid_bank_row"
            )

        qid, category = parts[:2]

        difficulty = parts[12] if len(parts) == 13 else "easy"

        if difficulty not in DIFFICULTIES:
            raise QuizPolicyError("quiz_invalid_difficulty")

        if (
            not re.fullmatch(
                r"[a-z0-9_-]{1,64}", qid
            )
            or qid in ids
            or category not in CATEGORIES
        ):
            raise QuizPolicyError(
                "quiz_invalid_bank_identity"
            )

        tr_prompt = clean_text(parts[2], 512)
        tr_options = tuple(
            clean_text(v, 128)
            for v in parts[3:7]
        )

        az_prompt = clean_text(parts[7], 512)
        az_options = tuple(
            clean_text(v, 128)
            for v in parts[8:12]
        )

        for language, prompt, options in (
            ("tr", tr_prompt, tr_options),
            ("az", az_prompt, az_options),
        ):
            key = normalized(prompt)

            if key in prompts[language]:
                raise QuizPolicyError(
                    "quiz_duplicate_prompt"
                )

            if len({
                normalized(v) for v in options
            }) != 4:
                raise QuizPolicyError(
                    "quiz_duplicate_options"
                )

            prompts[language].add(key)

        ids.add(qid)

        result.append(Question(
            qid, category,
            tr_prompt, tr_options,
            az_prompt, az_options,
            difficulty,
        ))

    if len(result) < MAX_QUESTIONS:
        raise QuizPolicyError(
            "quiz_insufficient_questions"
        )

    return tuple(result)


def load_all_questions():
    packs = [
        QUESTION_DATA.strip(),
        expansion_data().strip(),
    ]

    directory = Path(__file__).with_name(
        "room_quiz_question_packs"
    )

    for file in sorted(directory.glob("*.txt")):
        packs.append(
            file.read_text(encoding="utf-8").strip()
        )

    return parse_bank(
        "\n".join(pack for pack in packs if pack)
    )


BANK = load_all_questions()


def snapshot(question, language, round_number):
    if language == "tr":
        prompt = question.tr_prompt
        options = question.tr_options
    elif language == "az":
        prompt = question.az_prompt
        options = question.az_options
    else:
        raise QuizPolicyError(
            "quiz_invalid_language"
        )

    order = list(range(4))

    secrets.SystemRandom().shuffle(order)

    return {
        "round_number": round_number,
        "question_id": question.id,
        "question_text": prompt,
        "options": [
            options[index]
            for index in order
        ],
        "correct_choice": order.index(0),
    }


def create_rounds(
    question_count, language, *,
    category=None, difficulty=None,
):
    validate_settings(
        question_count=question_count,
        language=language,
    )

    if category is not None and (
        type(category) is not str
        or category not in CATEGORIES
    ):
        raise QuizPolicyError(
            "quiz_invalid_category"
        )

    if difficulty is not None and (
        type(difficulty) is not str
        or difficulty not in DIFFICULTIES
    ):
        raise QuizPolicyError(
            "quiz_invalid_difficulty"
        )

    rng = secrets.SystemRandom()
    groups = {}

    for question in BANK:
        if category and question.category != category:
            continue

        if difficulty and question.difficulty != difficulty:
            continue

        groups.setdefault(
            question.category, []
        ).append(question)

    if sum(map(len, groups.values())) < question_count:
        raise QuizPolicyError(
            "quiz_insufficient_questions"
        )

    for values in groups.values():
        rng.shuffle(values)

    questions = []

    while len(questions) < question_count:
        keys = [
            key for key, values in groups.items()
            if values
        ]

        rng.shuffle(keys)

        for key in keys:
            questions.append(groups[key].pop())

            if len(questions) == question_count:
                break

    rng.shuffle(questions)

    return [
        snapshot(question, language, number)
        for number, question in enumerate(
            questions, start=1
        )
    ]
