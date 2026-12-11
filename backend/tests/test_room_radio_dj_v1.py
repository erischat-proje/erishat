import ast
import unittest

from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace as Obj


ROOT = Path(__file__).resolve().parents[2]

path = ROOT / "backend/app/room_radio_dj.py"

tree = ast.parse(path.read_text())

nodes = [
    n for n in tree.body
    if isinstance(n, ast.FunctionDef)
    and n.name in ("utc", "grant_matches")
]

ns = {"timezone": timezone}

exec(
    compile(
        ast.Module(body=nodes, type_ignores=[]),
        str(path),
        "exec",
    ),
    ns,
)

matches = ns["grant_matches"]


class RadioDJPolicyTests(unittest.TestCase):

    def setUp(self):
        now = datetime.now(timezone.utc)

        self.room = Obj(
            id="room1",
            owner_id="owner1",
        )

        self.mode = Obj(
            session_id="session1",
            activation_epoch="epoch1",
        )

        self.grant = Obj(
            room_id="room1",
            user_id="dj1",
            granted_by="owner1",
            session_id="session1",
            activation_epoch="epoch1",
            member_id=12,
            member_joined_at=now,
        )

        self.member = Obj(
            id=12,
            room_id="room1",
            user_id="dj1",
            ghost=False,
            joined_at=now,
        )

    def valid(self):
        return matches(
            self.grant,
            self.mode,
            self.room,
            self.member,
        )

    def test_valid_grant(self):
        self.assertTrue(self.valid())

    def test_cross_room_denied(self):
        self.grant.room_id = "room2"
        self.assertFalse(self.valid())

    def test_stale_session_denied(self):
        self.mode.session_id = "session2"
        self.assertFalse(self.valid())

    def test_stale_epoch_denied(self):
        self.mode.activation_epoch = "epoch2"
        self.assertFalse(self.valid())

    def test_owner_changed_denied(self):
        self.room.owner_id = "owner2"
        self.assertFalse(self.valid())

    def test_rejoined_member_denied(self):
        self.member.id = 13
        self.assertFalse(self.valid())

    def test_member_identity_denied(self):
        self.member.user_id = "other"
        self.assertFalse(self.valid())

    def test_ghost_denied(self):
        self.member.ghost = True
        self.assertFalse(self.valid())

    def test_member_room_denied(self):
        self.member.room_id = "room2"
        self.assertFalse(self.valid())

    def test_missing_member_denied(self):
        self.member = None
        self.assertFalse(self.valid())

    def test_join_timestamp_changed(self):
        self.member.joined_at = datetime(
            2020, 1, 1, tzinfo=timezone.utc
        )
        self.assertFalse(self.valid())

    def test_missing_grant_denied(self):
        self.grant = None
        self.assertFalse(self.valid())


if __name__ == "__main__":
    unittest.main()
