import ast
import unittest
from pathlib import Path
from unittest.mock import MagicMock
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]


def load(file, names, env):
    p = ROOT / "backend/app" / file
    tree = ast.parse(p.read_text())

    nodes = [
        n for n in tree.body
        if isinstance(n, ast.FunctionDef)
        and n.name in names
    ]

    assert len(nodes) == len(names)

    exec(compile(
        ast.Module(body=nodes, type_ignores=[]),
        str(p), "exec"
    ), env)

    return env


class HTTPException(Exception):
    def __init__(self, status_code, detail=""):
        self.status_code = status_code
        self.detail = detail


class StagePolicyTests(unittest.TestCase):

    def test_backend_syntax(self):
        files = list(
            (ROOT / "backend/app").glob(
                "room_stage*.py"
            )
        )

        self.assertGreaterEqual(len(files), 11)

        for p in files:
            compile(p.read_text(), str(p), "exec")

    def test_owner_authorization(self):
        env = load(
            "room_stage_judges.py",
            ["require_owner"],
            {
                "HTTPException": HTTPException,
                "require_live_member": MagicMock()
            }
        )

        room = SimpleNamespace(owner_id="owner")
        db = MagicMock()

        env["require_owner"](
            db, room,
            SimpleNamespace(id="owner")
        )

        with self.assertRaises(HTTPException) as e:
            env["require_owner"](
                db, room,
                SimpleNamespace(id="viewer")
            )

        self.assertEqual(e.exception.status_code,403)

    def test_jury_slots(self):
        env = load(
            "room_stage_judges.py",
            ["valid_slot"],
            {"HTTPException": HTTPException}
        )

        for slot in (1,2,3):
            env["valid_slot"](slot)

        for slot in (0,4,-1,True,False,"1",None):
            with self.assertRaises(HTTPException):
                env["valid_slot"](slot)

    def test_microphone_restriction(self):
        requested = MagicMock(return_value=False)
        entitled = MagicMock(return_value=False)

        env = load(
            "room_stage_microphone.py",
            ["restrict_seat"],
            {
                "stage_mode_requested": requested,
                "stage_mic_entitled": entitled
            }
        )

        fn = env["restrict_seat"]
        db = MagicMock()
        room = SimpleNamespace(id="room1")

        self.assertFalse(fn(db,room,"user",False))
        self.assertTrue(fn(db,room,"user",True))

        requested.return_value = True

        self.assertFalse(fn(db,room,"user",True))

        entitled.return_value = True

        self.assertTrue(fn(db,room,"artist",True))

    def test_sfu_revocation(self):
        policy = MagicMock()

        env = load(
            "room_sfu_reconcile.py",
            ["required_action","apply_action"],
            {"policy":policy}
        )

        participant = {
            "permission":{"canPublish":True},
            "tracks":[]
        }

        fn = env["required_action"]

        self.assertEqual(fn(
            eligible=True,
            seated=False,
            muted=False,
            participant=participant
        ),"revoke")

        self.assertEqual(fn(
            eligible=False,
            seated=True,
            muted=False,
            participant=participant
        ),"remove")

        env["apply_action"](
            "node","room","artist","revoke"
        )

        policy.revoke_microphone.assert_called_once_with(
            "node","room","artist"
        )




class StageFinalSecurityTests(unittest.TestCase):

    def test_mode_conflicts(self):
        import sys
        from types import ModuleType
        from unittest.mock import patch

        state = {
            "available": True,
            "active": False,
            "activation_epoch": "stage-epoch-test",
            "revision": 5,
            "camera_active": False,
            "cinema_active": False
        }

        radio = ModuleType("app.room_radio_mode")
        radio.radio_mode_requested = MagicMock(
            return_value=False
        )

        env = load(
            "room_stage_mode.py",
            ["set_mode"],
            {
                "__name__": "app.room_stage_mode",
                "__package__": "app",
                "HTTPException": HTTPException,
                "mode_view": lambda *args: state
            }
        )

        db = MagicMock()
        room = SimpleNamespace(
            id="room1", owner_id="owner"
        )
        owner = SimpleNamespace(id="owner")

        with patch.dict(sys.modules, {
            "app.room_radio_mode": radio
        }):
            for key in ("camera_active", "cinema_active"):
                state[key] = True

                with self.assertRaises(HTTPException) as e:
                    env["set_mode"](
                        db, room, owner, True,
                        "stage-epoch-test", 5
                    )

                self.assertEqual(e.exception.status_code, 409)
                self.assertEqual(e.exception.detail, "stage_mode_conflict")

                state[key] = False

            radio.radio_mode_requested.return_value = True

            with self.assertRaises(HTTPException) as e:
                env["set_mode"](
                    db, room, owner, True,
                    "stage-epoch-test", 5
                )

            self.assertEqual(e.exception.status_code, 409)
            self.assertEqual(e.exception.detail, "stage_radio_conflict")

            radio.radio_mode_requested.assert_called_with(
                db, room.id
            )

    def test_stale_activation_and_revision(self):
        state = {
            "available": True,
            "active": False,
            "activation_epoch": "stage-epoch-test",
            "revision": 5,
            "camera_active": False,
            "cinema_active": False
        }

        env = load(
            "room_stage_mode.py",
            ["set_mode"],
            {
                "HTTPException": HTTPException,
                "mode_view": lambda *args: state
            }
        )

        room = SimpleNamespace(
            id="room1", owner_id="owner"
        )
        owner = SimpleNamespace(id="owner")

        for epoch, revision in (
            ("old-epoch", 5),
            ("stage-epoch-test", 4)
        ):
            with self.assertRaises(HTTPException) as e:
                env["set_mode"](
                    MagicMock(), room, owner,
                    True, epoch, revision
                )

            self.assertEqual(
                e.exception.status_code, 409
            )

    def profile_fixture(self):
        db = MagicMock()
        db.scalar.return_value = None

        env = {
            "time": __import__("time"),
            "User": MagicMock(),
            "RoomStageEntry": MagicMock(),
            "select": MagicMock(),
            "modes": MagicMock(),
            "queue": MagicMock(),
            "judges": MagicMock(),
            "performance": MagicMock(),
            "reactions": MagicMock()
        }

        load(
            "room_stage_api.py",
            ["stage_view"], env
        )

        room = SimpleNamespace(
            id="room1", owner_id="owner"
        )
        user = SimpleNamespace(id="viewer")

        return db, env, room, user

    def test_inactive_profile_isolation(self):
        db, e, room, user = self.profile_fixture()

        e["modes"].mode_view.return_value = {
            "active": False
        }

        result = e["stage_view"](db, room, user)

        self.assertEqual(
            result, {"active": False}
        )

        db.execute.assert_not_called()

    def test_visible_profiles_only(self):
        db, e, room, user = self.profile_fixture()

        e["modes"].mode_view.return_value = {
            "active": True,
            "session_id": "session1"
        }

        e["performance"].state_view.return_value = {
            "user_id": "artist",
            "entry_id": "entry1"
        }

        e["queue"].queue_view.return_value = [
            {"user_id": "candidate"}
        ]

        e["judges"].jury_view.return_value = [
            {"user_id": "judge", "status": "accepted"},
            {"user_id": "hidden", "status": "pending"}
        ]

        db.execute.return_value.all.return_value = [
            ("artist", "Artist", "artist.jpg", None),
            ("candidate", "Candidate", None, None),
            ("judge", "Judge", None, "judge.webp")
        ]

        result = e["stage_view"](db, room, user)

        self.assertEqual(
            set(result["names"]),
            {"artist", "candidate", "judge"}
        )

        self.assertEqual(
            set(result["avatars"]),
            {"artist", "judge"}
        )

        e["User"].id.in_.assert_called_once_with({
            "artist", "candidate", "judge"
        })

        db.execute.assert_called_once()

    def test_empty_profile_mapping(self):
        db, e, room, user = self.profile_fixture()

        e["modes"].mode_view.return_value = {
            "active": True,
            "session_id": "session1"
        }

        e["performance"].state_view.return_value = None
        e["queue"].queue_view.return_value = []
        e["judges"].jury_view.return_value = []

        result = e["stage_view"](db, room, user)

        self.assertEqual(result["names"], {})
        self.assertEqual(result["avatars"], {})

        db.execute.assert_not_called()

if __name__ == "__main__":
    unittest.main(verbosity=2)
