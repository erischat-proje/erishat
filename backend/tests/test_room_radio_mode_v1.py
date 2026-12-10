import ast
import unittest

from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]

SOURCE = ROOT / "backend/app/room_radio_mode.py"


class HTTPException(Exception):

    def __init__(self, status_code, detail):
        self.status_code = status_code
        self.detail = detail


tree = ast.parse(SOURCE.read_text())

nodes = [
    n for n in tree.body
    if isinstance(n, ast.FunctionDef)
    and n.name == "validate_transition"
]

ns = {"HTTPException": HTTPException}

exec(
    compile(
        ast.Module(
            body=nodes,
            type_ignores=[],
        ),
        str(SOURCE),
        "exec",
    ),
    ns,
)

validate = ns["validate_transition"]


class RadioModeTests(unittest.TestCase):

    def setUp(self):
        self.state = {
            "available": True,
            "can_manage": True,
            "activation_epoch": "radio_epoch_v1_test",
            "revision": 3,
            "camera_active": False,
            "cinema_active": False,
            "stage_active": False,
        }

    def check(
        self,
        active=True,
        epoch="radio_epoch_v1_test",
        revision=3,
    ):
        return validate(
            self.state,
            active,
            epoch,
            revision,
        )

    def denied(self, status, **kwargs):
        with self.assertRaises(HTTPException) as ctx:
            self.check(**kwargs)

        self.assertEqual(
            ctx.exception.status_code,
            status,
        )

    def test_owner_can_activate(self):
        self.check()

    def test_disabled_denied(self):
        self.state["available"] = False
        self.denied(503)

    def test_non_owner_denied(self):
        self.state["can_manage"] = False
        self.denied(403)

    def test_non_owner_cannot_close(self):
        self.state["can_manage"] = False
        self.denied(403, active=False)

    def test_camera_conflict(self):
        self.state["camera_active"] = True
        self.denied(409)

    def test_cinema_conflict(self):
        self.state["cinema_active"] = True
        self.denied(409)

    def test_stage_conflict(self):
        self.state["stage_active"] = True
        self.denied(409)

    def test_close_allowed_during_conflict(self):
        self.state["camera_active"] = True
        self.state["cinema_active"] = True
        self.state["stage_active"] = True
        self.check(active=False)

    def test_stale_epoch_denied(self):
        self.denied(
            409,
            epoch="old_epoch",
        )

    def test_stale_revision_denied(self):
        self.denied(
            409,
            revision=2,
        )

    def test_boolean_revision_denied(self):
        self.state["revision"] = 1
        self.denied(
            409,
            revision=True,
        )

    def test_invalid_active_denied(self):
        self.denied(
            422,
            active="true",
        )

    def test_reverse_camera_guard(self):
        source = (
            ROOT /
            "backend/app/room_camera_settings.py"
        ).read_text()

        self.assertIn(
            'camera_radio_conflict',
            source,
        )

    def test_reverse_cinema_guard(self):
        source = (
            ROOT /
            "backend/app/room_cinema_mode.py"
        ).read_text()

        self.assertIn(
            'cinema_radio_conflict',
            source,
        )

    def test_reverse_stage_guard(self):
        source = (
            ROOT /
            "backend/app/room_stage_mode.py"
        ).read_text()

        self.assertIn(
            'stage_radio_conflict',
            source,
        )

    def test_leave_integration(self):
        source = (
            ROOT /
            "backend/app/room_routes.py"
        ).read_text()

        self.assertIn(
            "radio_departure(db, room.id, user.id, remaining)",
            source,
        )

    def test_startup_registration(self):
        source = (
            ROOT / "backend/app/main.py"
        ).read_text()

        self.assertIn(
            "from . import room_radio_models",
            source,
        )


if __name__ == "__main__":
    unittest.main()
