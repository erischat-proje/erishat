import json

from collections.abc import Mapping
from sqlalchemy import select, String

from .room_quiz_bank import BANK, snapshot
from .room_quiz_policy import validate_settings
from .room_quiz_selector import (
    select_questions,
    field,
)
from .room_quiz_models import (
    RoomQuizSession,
    RoomQuizMode,
    RoomQuizRound,
)


class QuizHistoryError(ValueError):
    pass


def room_question_history(db, room_id):

    statement = (
        select(RoomQuizRound.question_id)
        .join(
            RoomQuizSession,
            RoomQuizSession.id ==
            RoomQuizRound.session_id,
        )
        .where(
            RoomQuizSession.room_id == room_id,
            RoomQuizRound.opened_at_ms > 0,
        )
        .distinct()
    )

    return frozenset(
        db.execute(statement).scalars().all()
    )


def question_index(bank):

    if isinstance(bank, Mapping):
        return dict(bank)

    return {
        field(q, "id") or field(q, "question_id"): q
        for q in bank
    }


def prepare_room_rounds(
    db,
    room_id,
    question_count,
    language,
    category="mixed",
):

    validate_settings(
        question_count=question_count,
        language=language,
    )

    used = room_question_history(db, room_id)

    selected = select_questions(
        BANK,
        question_count,
        category=category,
        used_ids=used,
    )

    questions = question_index(BANK)

    return [
        snapshot(
            questions[qid],
            language,
            number,
        )
        for number, qid in enumerate(selected, 1)
    ]


def reserve_session_rounds(
    db,
    room_id,
    session_id,
    category="mixed",
):

    mode = db.execute(
        select(RoomQuizMode)
        .where(RoomQuizMode.room_id == room_id)
        .with_for_update()
    ).scalar_one_or_none()

    if (
        mode is None
        or not mode.active
        or mode.session_id != session_id
    ):
        raise QuizHistoryError(
            "quiz_session_not_active"
        )

    session = db.execute(
        select(RoomQuizSession)
        .where(
            RoomQuizSession.id == session_id,
            RoomQuizSession.room_id == room_id,
        )
        .with_for_update()
    ).scalar_one_or_none()

    if (
        session is None
        or session.activation_epoch !=
        mode.activation_epoch
        or session.started_at_ms not in (None, 0)
        or session.ended_at_ms not in (None, 0)
    ):
        raise QuizHistoryError(
            "quiz_session_not_preparable"
        )

    existing = db.execute(
        select(RoomQuizRound.round_number)
        .where(
            RoomQuizRound.session_id == session_id
        )
        .limit(1)
    ).scalar_one_or_none()

    if existing is not None:
        raise QuizHistoryError(
            "quiz_rounds_already_reserved"
        )

    snapshots = prepare_room_rounds(
        db,
        room_id,
        session.question_count,
        session.language,
        category,
    )

    rounds = []

    for data in snapshots:

        options = data["options"]

        if isinstance(
            RoomQuizRound.__table__.c.options.type,
            String,
        ) and not isinstance(options, str):

            options = json.dumps(
                options, ensure_ascii=False
            )

        row = RoomQuizRound(
            session_id=session_id,
            round_number=data["round_number"],
            question_id=data["question_id"],
            question_text=data["question_text"],
            options=options,
            correct_choice=data["correct_choice"],
        )

        rounds.append(row)

    db.add_all(rounds)
    db.flush()

    # Transaction ownership remains with caller.
    # These rows contain private answer data.
    return rounds
