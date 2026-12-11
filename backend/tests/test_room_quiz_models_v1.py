import importlib.util
import sys
import unittest

from datetime import datetime, timezone
from pathlib import Path
from types import ModuleType
from unittest.mock import patch

from sqlalchemy import (
    create_engine, Table, Column, String,
    insert, delete, select, func, text,
)
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy.exc import IntegrityError
from sqlalchemy.schema import CreateTable
from sqlalchemy.dialects import postgresql


class Base(DeclarativeBase):
    pass


# Standalone metadata. Never uses production app.db.
package = ModuleType("quiz_schema_test")
package.__path__ = []

database = ModuleType("quiz_schema_test.db")
database.Base = Base

path = (
    Path(__file__).resolve().parents[1]
    / "app/room_quiz_models.py"
)

spec = importlib.util.spec_from_file_location(
    "quiz_schema_test.models", path
)

models = importlib.util.module_from_spec(spec)

with patch.dict(sys.modules, {
    "quiz_schema_test": package,
    "quiz_schema_test.db": database,
    "quiz_schema_test.models": models,
}):
    spec.loader.exec_module(models)

users = Table(
    "users", Base.metadata,
    Column("id", String(64), primary_key=True),
)

rooms = Table(
    "rooms", Base.metadata,
    Column("id", String(64), primary_key=True),
)

sessions = models.RoomQuizSession.__table__
modes = models.RoomQuizMode.__table__
rounds = models.RoomQuizRound.__table__
players = models.RoomQuizPlayer.__table__
answers = models.RoomQuizAnswer.__table__


class QuizModelTests(unittest.TestCase):

    def setUp(self):
        self.engine = create_engine("sqlite://")
        self.addCleanup(self.engine.dispose)

        self.conn = self.engine.connect()
        self.addCleanup(self.conn.close)

        self.conn.execute(text("PRAGMA foreign_keys=ON"))
        self.conn.commit()

        Base.metadata.create_all(self.conn)

        self.conn.execute(insert(users), [
            {"id": "owner"},
            {"id": "player"},
            {"id": "visitor"},
        ])

        self.conn.execute(insert(rooms), [
            {"id": "room1"},
            {"id": "room2"},
        ])

        self.conn.execute(insert(sessions).values(
            id="session1",
            room_id="room1",
            host_id="owner",
            activation_epoch="quiz-test-epoch-123",
            status="lobby",
            question_count=10,
            answer_seconds=20,
            language="tr",
            created_at_ms=100000,
        ))

        self.conn.execute(insert(modes).values(
            room_id="room1",
            activation_epoch="quiz-test-epoch-123",
            active=True,
            session_id="session1",
            revision=1,
        ))

        self.round = dict(
            session_id="session1",
            round_number=1,
            question_id="question1",
            question_text="Test question",
            options=["A", "B", "C", "D"],
            correct_choice=1,
            opened_at_ms=100000,
            deadline_at_ms=120000,
        )

        self.conn.execute(
            insert(rounds).values(**self.round)
        )

        self.conn.execute(insert(players).values(
            session_id="session1",
            user_id="player",
            member_id=1,
            member_joined_at=datetime.now(timezone.utc),
            revocation_snapshot=[],
            registered_at_ms=99000,
        ))

        self.answer = dict(
            session_id="session1",
            round_number=1,
            user_id="player",
            choice=1,
            correct=True,
            elapsed_ms=5000,
            points=1375,
            received_at_ms=105000,
        )

        self.conn.commit()

    def reject(self, table, values):
        with self.assertRaises(IntegrityError):
            with self.conn.begin_nested():
                self.conn.execute(
                    insert(table).values(**values)
                )

    def test_valid_answer(self):
        self.conn.execute(
            insert(answers).values(**self.answer)
        )

        count = self.conn.scalar(
            select(func.count()).select_from(answers)
        )

        self.assertEqual(count, 1)

    def test_duplicate_answer(self):
        self.conn.execute(
            insert(answers).values(**self.answer)
        )

        self.reject(answers, self.answer)

    def test_unregistered_player(self):
        self.reject(answers, {
            **self.answer, "user_id": "visitor",
        })

    def test_missing_round(self):
        self.reject(answers, {
            **self.answer, "round_number": 2,
        })

    def test_invalid_choice(self):
        self.reject(answers, {
            **self.answer, "choice": 4,
        })

    def test_invalid_points(self):
        self.reject(answers, {
            **self.answer, "points": 1501,
        })

    def test_wrong_answer_no_points(self):
        self.reject(answers, {
            **self.answer, "correct": False,
        })

    def test_invalid_elapsed(self):
        self.reject(answers, {
            **self.answer, "elapsed_ms": 30000,
        })

    def test_duplicate_question(self):
        self.reject(rounds, {
            **self.round, "round_number": 2,
        })

    def test_invalid_round_window(self):
        self.reject(rounds, {
            **self.round,
            "round_number": 2,
            "question_id": "question2",
            "deadline_at_ms": 101000,
        })

    def test_cross_room_session(self):
        self.reject(modes, {
            "room_id": "room2",
            "activation_epoch": "quiz-test-epoch-123",
            "active": True,
            "session_id": "session1",
            "revision": 1,
        })

    def test_active_without_session(self):
        self.reject(modes, {
            "room_id": "room2",
            "activation_epoch": "quiz-test-epoch-123",
            "active": True,
            "session_id": None,
            "revision": 1,
        })

    def test_cascade(self):
        self.conn.execute(
            insert(answers).values(**self.answer)
        )

        self.conn.execute(
            delete(sessions).where(
                sessions.c.id == "session1"
            )
        )

        for table in (modes, rounds, players, answers):
            self.assertEqual(
                self.conn.scalar(
                    select(func.count()).select_from(table)
                ),
                0,
            )

    def test_postgres_ddl(self):
        for table in (
            sessions, modes, rounds, players, answers
        ):
            ddl = str(
                CreateTable(table).compile(
                    dialect=postgresql.dialect()
                )
            )

            self.assertIn("CREATE TABLE", ddl)


if __name__ == "__main__":
    unittest.main()
