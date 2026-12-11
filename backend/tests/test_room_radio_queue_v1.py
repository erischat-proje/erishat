import ast
import unittest
import unicodedata

from pathlib import Path
from types import SimpleNamespace


ROOT = Path(__file__).resolve().parents[2]

PATH = ROOT / "backend/app/room_radio_queue.py"


class HTTPException(Exception):

    def __init__(self, status_code, detail):
        self.status_code = status_code
        self.detail = detail


tree = ast.parse(PATH.read_text())

names = {
    "clean_text",
    "validate_version",
    "validate_limits",
    "next_status",
}

nodes = [
    n for n in tree.body
    if (
        isinstance(n, ast.FunctionDef)
        and n.name in names
    ) or (
        isinstance(n, ast.Assign)
        and any(
            isinstance(t, ast.Name)
            and (
                t.id.startswith("MAX_")
                or t.id == "ACTIVE_STATUSES"
            )
            for t in n.targets
        )
    )
]

ns = {
    "HTTPException": HTTPException,
    "unicodedata": unicodedata,
}

exec(
    compile(
        ast.Module(body=nodes, type_ignores=[]),
        str(PATH),
        "exec",
    ),
    ns,
)

clean = ns["clean_text"]
version = ns["validate_version"]
limits = ns["validate_limits"]
transition = ns["next_status"]


class RadioQueueTests(unittest.TestCase):

    def denied(self, code, fn, *args):
        with self.assertRaises(HTTPException) as ctx:
            fn(*args)

        self.assertEqual(
            ctx.exception.status_code,
            code,
        )

    def test_turkish_song(self):
        self.assertEqual(
            clean("  Gülümse  "),
            "Gülümse",
        )

    def test_azerbaijani_song(self):
        self.assertEqual(
            clean("Sən gəlməz oldun"),
            "Sən gəlməz oldun",
        )

    def test_empty_title_denied(self):
        self.denied(422, clean, " ")

    def test_optional_artist(self):
        self.assertEqual(clean("", False), "")

    def test_long_title_denied(self):
        self.denied(422, clean, "x" * 129)

    def test_control_character_denied(self):
        self.denied(422, clean, "song\x00title")

    def test_valid_revision(self):
        version(
            SimpleNamespace(
                session_id="session1",
                revision=3,
            ),
            "session1",
            3,
        )

    def test_stale_session_denied(self):
        self.denied(
            409,
            version,
            SimpleNamespace(
                session_id="session1",
                revision=3,
            ),
            "session2",
            3,
        )

    def test_stale_revision_denied(self):
        self.denied(
            409,
            version,
            SimpleNamespace(
                session_id="session1",
                revision=3,
            ),
            "session1",
            2,
        )

    def test_boolean_revision_denied(self):
        self.denied(
            409,
            version,
            SimpleNamespace(
                session_id="session1",
                revision=1,
            ),
            "session1",
            True,
        )

    def test_valid_limits(self):
        limits(49, 2, 249, 19)

    def test_room_queue_limit(self):
        self.denied(
            409, limits, 50, 0, 50, 0
        )

    def test_user_active_limit(self):
        self.denied(
            429, limits, 3, 3, 3, 3
        )

    def test_room_total_limit(self):
        self.denied(
            409, limits, 0, 0, 250, 0
        )

    def test_user_total_limit(self):
        self.denied(
            429, limits, 0, 0, 20, 20
        )

    def test_dj_approve(self):
        self.assertEqual(
            transition(
                "pending", "approve", True, False
            ),
            "queued",
        )

    def test_dj_reject(self):
        self.assertEqual(
            transition(
                "pending", "reject", True, False
            ),
            "rejected",
        )

    def test_listener_cannot_approve(self):
        self.denied(
            403, transition,
            "pending", "approve", False, True,
        )

    def test_listener_cannot_reject(self):
        self.denied(
            403, transition,
            "pending", "reject", False, True,
        )

    def test_requester_cancel_pending(self):
        self.assertEqual(
            transition(
                "pending", "cancel", False, True
            ),
            "cancelled",
        )

    def test_other_listener_cannot_cancel(self):
        self.denied(
            403, transition,
            "pending", "cancel", False, False,
        )

    def test_listener_cannot_remove_queue(self):
        self.denied(
            403, transition,
            "queued", "cancel", False, True,
        )

    def test_dj_can_remove_queue(self):
        self.assertEqual(
            transition(
                "queued", "cancel", True, False
            ),
            "cancelled",
        )

    def test_duplicate_approval_denied(self):
        self.denied(
            409, transition,
            "queued", "approve", True, False,
        )

    def test_terminal_request_denied(self):
        for status in (
            "played", "cancelled", "rejected"
        ):
            with self.subTest(status=status):
                self.denied(
                    409, transition,
                    status, "approve", True, False,
                )

    def test_unknown_action_denied(self):
        self.denied(
            422, transition,
            "queued", "play", True, False,
        )

    def test_queue_order_unique_constraint(self):
        s = (
            ROOT /
            "backend/app/room_radio_queue_models.py"
        ).read_text()

        self.assertIn(
            "uq_radio_queue_order", s
        )

    def test_session_cleanup_registered(self):
        s = (
            ROOT /
            "backend/app/room_radio_mode.py"
        ).read_text()

        self.assertIn(
            "delete(RoomRadioRequest)", s
        )

    def test_database_registration(self):
        s = (
            ROOT / "backend/app/main.py"
        ).read_text()

        self.assertIn(
            "from . import room_radio_queue_models",
            s,
        )


if __name__ == "__main__":
    unittest.main()
