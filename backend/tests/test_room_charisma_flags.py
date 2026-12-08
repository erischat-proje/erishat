import os
import unittest

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from app.room_charisma_flags import enabled


class RoomCharismaFlagTests(unittest.TestCase):

    def db(self, dialect):
        return SimpleNamespace(
            get_bind=lambda: SimpleNamespace(
                dialect=SimpleNamespace(
                    name=dialect
                )
            )
        )

    def test_default_disabled(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(
                enabled(self.db("postgresql"))
            )

    def test_sqlite_never_activates(self):
        with patch.dict(
            os.environ,
            {"ROOM_CHARISMA_ENABLED": "true"},
        ):
            self.assertFalse(
                enabled(self.db("sqlite"))
            )

    def test_postgresql_explicit_activation(self):
        with patch.dict(
            os.environ,
            {"ROOM_CHARISMA_ENABLED": "true"},
        ):
            self.assertTrue(
                enabled(self.db("postgresql"))
            )

    def test_explicit_disabled(self):
        with patch.dict(
            os.environ,
            {"ROOM_CHARISMA_ENABLED": "false"},
        ):
            self.assertFalse(
                enabled(self.db("postgresql"))
            )

    def test_canonical_route_anchors(self):
        root = Path(__file__).resolve().parents[1]

        s = (
            root / "app" / "room_routes.py"
        ).read_text()

        s = s.split(
            "async def send_gift(", 1
        )[1].split(
            "def gift_catalog(", 1
        )[0]

        lock = s.index(
            "if pk_enabled or charisma_enabled:"
        )

        wallet_lock = s.index(
            "lock_users(db, [user.id, *recipient_ids])"
        )

        credit = s.index(
            "room_charisma_service.credit_room_gift("
        )

        commit = s.index(
            "db.commit(); refresh_level(db, room)"
        )

        self.assertLess(lock, wallet_lock)
        self.assertLess(wallet_lock, credit)
        self.assertLess(credit, commit)

        self.assertIn(
            "transaction_at=payout_at",
            s[credit:commit],
        )

        self.assertLess(
            s.index("finish_prepaid(db, op, response)"),
            credit,
        )

    def test_schema_registered_before_create_all(self):
        root = Path(__file__).resolve().parents[1]

        s = (
            root / "app" / "main.py"
        ).read_text()

        self.assertLess(
            s.index("from . import room_charisma_models"),
            s.index("Base.metadata.create_all(bind=engine)"),
        )
