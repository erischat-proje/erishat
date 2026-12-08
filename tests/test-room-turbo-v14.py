import ast
import unittest

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock


SOURCE = Path("backend/app/main.py").read_text()
TREE = ast.parse(SOURCE)


def function(name):
    return next(
        n for n in TREE.body
        if isinstance(
            n,(ast.FunctionDef, ast.AsyncFunctionDef)
        ) and n.name == name
    )


class RoomTurboVoiceTests(unittest.TestCase):

    def setUp(self):
        self.user = SimpleNamespace(
            id="user1",
            is_active=True
        )

        self.member = SimpleNamespace(
            id=1,
            user_id="user1",
            room_id="room1",
            ghost=False
        )

        self.db=Mock()

        self.db.get.side_effect = [
            self.user,
            self.member
        ]

        self.session=Mock()

        self.session.return_value.__enter__ = Mock(
            return_value=self.db
        )

        self.session.return_value.__exit__ = Mock(
            return_value=False
        )

        self.build=Mock(
            return_value=("asset",{"normal_entry":True})
        )

        self.scope={
            "Session":self.session,
            "engine":object(),
            "User":object(),
            "RoomMember":object(),
            "_build_room_socket_entrance":self.build
        }

        node=function("_load_deferred_room_entrance")

        module=ast.Module(
            body=[node],
            type_ignores=[]
        )

        exec(
            compile(module,"room-turbo","exec"),
            self.scope
        )

        self.load=self.scope[
            "_load_deferred_room_entrance"
        ]

    def test_active_member_appearance(self):
        result=self.load("user1","room1",1)

        self.assertEqual(
            result,
            ("asset",{"normal_entry":True})
        )

        self.build.assert_called_once_with(
            self.db,
            self.user,
            self.member,
            "room1"
        )

    def test_ghost_member(self):
        self.member.ghost=True

        self.assertEqual(
            self.load("user1","room1",1),
            (None,None)
        )

        self.build.assert_not_called()

    def test_wrong_room(self):
        self.member.room_id="room2"

        self.assertEqual(
            self.load("user1","room1",1),
            (None,None)
        )

        self.build.assert_not_called()

    def test_wrong_user(self):
        self.member.user_id="user2"

        self.assertEqual(
            self.load("user1","room1",1),
            (None,None)
        )

        self.build.assert_not_called()

    def test_inactive_user(self):
        self.user.is_active=False

        self.assertEqual(
            self.load("user1","room1",1),
            (None,None)
        )

        self.build.assert_not_called()

    def test_departed_member(self):
        self.db.get.side_effect=[
            self.user,None
        ]

        self.assertEqual(
            self.load("user1","room1",1),
            (None,None)
        )

        self.build.assert_not_called()

    def test_authorization_before_defer(self):
        source=ast.get_source_segment(
            SOURCE,function("_load_room_socket")
        )

        defer=source.index(
            "if defer_sfu_entrance:"
        )

        for marker in (
            "get_user_from_token",
            "active_ban",
            "remaining_restriction",
            "ban_workflow.restriction",
            "active_room_user_ban",
            "owner_blocked",
            "if not room or not member or banned"
        ):
            self.assertLess(
                source.index(marker),defer
            )

    def test_legacy_appearance_path_preserved(self):
        source=ast.get_source_segment(
            SOURCE,function("_load_room_socket")
        )

        self.assertIn(
            "defer_sfu_entrance=False",source
        )

        self.assertIn(
            "voice_provider(internal_room_id) == SFU",
            source
        )

        self.assertIn(
            "_build_room_socket_entrance(",source
        )

    def test_sfu_ready_before_announcement(self):
        source=ast.get_source_segment(
            SOURCE,function("room_websocket_endpoint")
        )

        start=source.index(
            "if provider == SFU:\n"
            "            await websocket.send_json"
        )

        section=source[start:]

        self.assertLess(
            section.index('"rtc_ready"'),
            section.index("await announce_room_entry()")
        )

        self.assertLess(
            source.index("if not client_allowed("),
            source.index("await websocket.accept(")
        )

    def test_appearance_failure_isolated(self):
        source=ast.get_source_segment(
            SOURCE,function("room_websocket_endpoint")
        )

        self.assertIn(
            "_load_deferred_room_entrance,",source
        )

        self.assertIn(
            "Deferred room entrance unavailable",source
        )


if __name__=="__main__":
    unittest.main(verbosity=2)
