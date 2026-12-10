import ast
import re
import unittest

from pathlib import Path
from types import SimpleNamespace as Obj


ROOT = Path(__file__).resolve().parents[2]


class HTTPException(Exception):

    def __init__(self, status_code, detail):
        self.status_code = status_code
        self.detail = detail


def load_function(file, name):
    p = ROOT / "backend/app" / file

    tree = ast.parse(p.read_text())

    nodes = [
        n for n in tree.body
        if isinstance(n, ast.FunctionDef)
        and n.name == name
    ]

    assert len(nodes) == 1

    ns = {
        "HTTPException": HTTPException,
        "re": re,
    }

    exec(
        compile(
            ast.Module(
                body=nodes,
                type_ignores=[]
            ),
            str(p),
            "exec",
        ),
        ns,
    )

    return ns[name]


validate = load_function(
    "room_radio_queue.py",
    "validate_queue_dispatch",
)

command = load_function(
    "room_radio_api.py",
    "validate_playback_command",
)


class DispatchTests(unittest.TestCase):

    def setUp(self):
        self.rid = "a" * 32

        self.mode = Obj(
            room_id="room1",
            session_id="session1",
        )

        self.row = Obj(
            id=self.rid,
            room_id="room1",
            session_id="session1",
            status="queued",
        )

    def check(self, kind="finite"):
        return validate(
            self.mode,
            self.row,
            self.rid,
            kind,
        )

    def denied(self, code, kind="finite"):
        with self.assertRaises(HTTPException) as ctx:
            self.check(kind)

        self.assertEqual(
            ctx.exception.status_code,
            code,
        )

    def test_valid_queue_head(self):
        self.assertIs(self.check(), self.row)

    def test_empty_queue_denied(self):
        self.row = None
        self.denied(409)

    def test_out_of_order_denied(self):
        self.row.id = "b" * 32
        self.denied(409)

    def test_cross_room_denied(self):
        self.row.room_id = "room2"
        self.denied(409)

    def test_old_session_denied(self):
        self.row.session_id = "old_session"
        self.denied(409)

    def test_duplicate_dispatch_denied(self):
        self.row.status = "played"
        self.denied(409)

    def test_unapproved_request_denied(self):
        self.row.status = "pending"
        self.denied(409)

    def test_live_station_denied(self):
        self.denied(422, "live")

    def test_invalid_request_id_denied(self):
        self.rid = "../invalid"
        self.denied(422)

    def test_start_binding_allowed(self):
        command(
            "start",
            "track1",
            0,
            self.rid,
        )

    def test_non_start_binding_denied(self):
        with self.assertRaises(HTTPException) as ctx:
            command(
                "stop", None, None, self.rid
            )

        self.assertEqual(
            ctx.exception.status_code, 422
        )


if __name__ == "__main__":
    unittest.main()
