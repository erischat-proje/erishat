from collections import defaultdict, Counter
from collections.abc import Mapping
from secrets import SystemRandom

RNG = SystemRandom()

CATEGORIES = (
    "culture",
    "geography",
    "history",
    "science",
    "sports",
    "cinema",
    "music",
    "literature",
    "nature",
    "math",
    "turkey",
    "azerbaijan",
)

class QuizSelectionError(ValueError):
    pass


def field(question, name):
    if isinstance(question, Mapping):
        return question.get(name)

    return getattr(question, name, None)


def build_index(bank):

    groups = defaultdict(list)
    seen = set()

    if isinstance(bank, Mapping):
        entries = bank.items()
    else:
        entries = (
            (
                field(q, "id")
                or field(q, "question_id"),
                q,
            )
            for q in bank
        )

    for qid, question in entries:

        category = field(question, "category")

        if category not in CATEGORIES:
            raise QuizSelectionError(
                "invalid_question_category"
            )

        if not isinstance(qid, str) or not qid:
            raise QuizSelectionError(
                "invalid_question_id"
            )

        if qid in seen:
            raise QuizSelectionError(
                "duplicate_question_id"
            )

        seen.add(qid)
        groups[category].append(qid)

    return dict(groups)


def select_questions(
    bank,
    count,
    category="mixed",
    used_ids=(),
):

    if type(count) is not int or not 1 <= count <= 100:
        raise QuizSelectionError(
            "invalid_round_count"
        )

    if category != "mixed" and category not in CATEGORIES:
        raise QuizSelectionError(
            "invalid_category"
        )

    excluded = set(used_ids)

    groups = {
        key: [
            qid for qid in ids
            if qid not in excluded
        ]
        for key, ids in build_index(bank).items()
        if category == "mixed" or key == category
    }

    if sum(map(len, groups.values())) < count:
        raise QuizSelectionError(
            "insufficient_unused_questions"
        )

    selected = []
    distribution = Counter()

    for _ in range(count):

        available = [
            key for key, ids in groups.items()
            if ids
        ]

        minimum = min(
            distribution[key]
            for key in available
        )

        candidates = [
            key for key in available
            if distribution[key] == minimum
        ]

        chosen = RNG.choice(candidates)

        index = RNG.randrange(
            len(groups[chosen])
        )

        qid = groups[chosen].pop(index)

        selected.append(qid)
        distribution[chosen] += 1

    return selected
