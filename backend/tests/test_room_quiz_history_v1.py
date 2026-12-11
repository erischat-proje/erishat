from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app.room_quiz_history import (
    QuizHistoryError,
    room_question_history,
    prepare_room_rounds,
    reserve_session_rounds,
)


@pytest.fixture
def history_db():

    engine = create_engine("sqlite://")

    with Session(engine) as db:

        db.execute(text(
            "CREATE TABLE room_quiz_sessions "
            "(id INTEGER, room_id INTEGER)"
        ))

        db.execute(text(
            "CREATE TABLE room_quiz_rounds "
            "(session_id INTEGER, "
            "question_id TEXT, "
            "opened_at_ms INTEGER)"
        ))

        db.execute(text(
            "INSERT INTO room_quiz_sessions "
            "VALUES (1, 100), (2, 200)"
        ))

        db.execute(text(
            "INSERT INTO room_quiz_rounds VALUES "
            "(1, 'seen', 1000), "
            "(1, 'unopened', NULL), "
            "(2, 'other_room', 1000), "
            "(1, 'seen', 2000)"
        ))

        yield db

    engine.dispose()


def test_persistent_history(history_db):
    assert room_question_history(
        history_db, 100
    ) == {"seen"}


def test_room_isolation(history_db):
    assert room_question_history(
        history_db, 200
    ) == {"other_room"}


def test_empty_history(history_db):
    assert not room_question_history(
        history_db, 999
    )


@pytest.mark.parametrize("language", ["tr", "az"])
def test_prepare_bilingual_rounds(
    history_db, language
):
    rows = prepare_room_rounds(
        history_db, 100, 10, language
    )

    assert len(rows) == 10

    assert len({
        row["question_id"] for row in rows
    }) == 10

    assert [
        row["round_number"] for row in rows
    ] == list(range(1, 11))

    assert all(
        row["question_text"] for row in rows
    )


def test_previous_question_exclusion(history_db):

    first = prepare_room_rounds(
        history_db, 100, 10, "tr"
    )

    for row in first:
        history_db.execute(
            text(
                "INSERT INTO room_quiz_rounds "
                "VALUES (1, :qid, 1000)"
            ),
            {"qid": row["question_id"]},
        )

    second = prepare_room_rounds(
        history_db, 100, 10, "az"
    )

    assert not {
        x["question_id"] for x in first
    }.intersection({
        x["question_id"] for x in second
    })


def mock_db(existing=None, active=True):

    db = MagicMock()

    mode = MagicMock()
    mode.scalar_one_or_none.return_value = (
        SimpleNamespace(
            active=active,
            session_id=1,
            activation_epoch="test-epoch",
        )
    )

    session = MagicMock()
    session.scalar_one_or_none.return_value = (
        SimpleNamespace(
            activation_epoch="test-epoch",
            started_at_ms=None,
            ended_at_ms=None,
            question_count=10,
            language="tr",
        )
    )

    rounds = MagicMock()
    rounds.scalar_one_or_none.return_value = existing

    history = MagicMock()
    history.scalars.return_value.all.return_value = []

    db.execute.side_effect = [
        mode, session, rounds, history
    ]

    return db


def test_round_reservation():

    db = mock_db()

    rows = reserve_session_rounds(
        db, 100, 1
    )

    assert len(rows) == 10

    assert all(
        row.session_id == 1 for row in rows
    )

    db.add_all.assert_called_once()
    db.flush.assert_called_once()
    db.commit.assert_not_called()


def test_duplicate_reservation_blocked():

    db = mock_db(existing=1)

    with pytest.raises(
        QuizHistoryError,
        match="quiz_rounds_already_reserved",
    ):
        reserve_session_rounds(db, 100, 1)

    db.add_all.assert_not_called()


def test_inactive_mode_blocked():

    db = mock_db(active=False)

    with pytest.raises(
        QuizHistoryError,
        match="quiz_session_not_active",
    ):
        reserve_session_rounds(db, 100, 1)

    db.add_all.assert_not_called()
