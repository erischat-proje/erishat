from collections import Counter

import pytest

from app.room_quiz_bank import BANK

from app.room_quiz_selector import (
    CATEGORIES,
    QuizSelectionError,
    build_index,
    select_questions,
)


def test_complete_category_index():
    groups = build_index(BANK)
    assert set(groups) == set(CATEGORIES)
    assert sum(map(len, groups.values())) == len(BANK)


def test_mixed_category_balance():
    groups = build_index(BANK)

    reverse = {
        qid: category
        for category, ids in groups.items()
        for qid in ids
    }

    for _ in range(20):
        selected = select_questions(BANK, 24)

        distribution = Counter(
            reverse[qid]
            for qid in selected
        )

        assert len(distribution) == 12
        assert set(distribution.values()) == {2}


def test_unique_questions():
    selected = select_questions(BANK, 100)
    assert len(set(selected)) == 100


def test_previous_questions_excluded():
    first = select_questions(BANK, 24)

    second = select_questions(
        BANK,
        24,
        used_ids=first,
    )

    assert not set(first).intersection(second)


def test_single_category():
    groups = build_index(BANK)

    selected = select_questions(
        BANK, 10, category="math"
    )

    assert set(selected) <= set(groups["math"])


def test_exhausted_category():
    groups = build_index(BANK)

    with pytest.raises(
        QuizSelectionError,
        match="insufficient_unused_questions",
    ):
        select_questions(
            BANK,
            1,
            category="history",
            used_ids=groups["history"],
        )


def test_invalid_category():
    with pytest.raises(QuizSelectionError):
        select_questions(BANK, 10, "unknown")


@pytest.mark.parametrize(
    "count",
    [0, -1, 101, True, "10", None],
)
def test_invalid_count(count):
    with pytest.raises(QuizSelectionError):
        select_questions(BANK, count)


def test_bank_unchanged():
    before = build_index(BANK)

    select_questions(BANK, 24)

    assert build_index(BANK) == before
