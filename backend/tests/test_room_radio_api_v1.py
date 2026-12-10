import ast
import unittest

from pathlib import Path
from unittest.mock import Mock


ROOT = Path(__file__).resolve().parents[2]

PATH = ROOT / "backend/app/room_radio_api.py"

SOURCE = PATH.read_text()

TREE = ast.parse(SOURCE)


class HTTPException(Exception):

    def __init__(self, status_code, detail):
        self.status_code = status_code
        self.detail = detail


names = {
    "validate_playback_command",
    "media_for_playback",
    "execute",
}

nodes = [
    n for n in TREE.body
    if isinstance(n, ast.FunctionDef)
    and n.name in names
]

ns = {"HTTPException": HTTPException}

exec(
    compile(
        ast.Module(body=nodes, type_ignores=[]),
        str(PATH),
        "exec",
    ),
    ns,
)

validate = ns["validate_playback_command"]
media = ns["media_for_playback"]
execute = ns["execute"]


class RadioAPITests(unittest.TestCase):

    def setUp(self):
        self.playback = {
            "state": "playing",
            "source_id": "track1",
            "kind": "finite",
            "duration_ms": 180000,
        }

        self.source = {
            "id": "track1",
            "kind": "finite",
            "duration_ms": 180000,
            "approved": True,
            "url": "https://media.example.org/a.mp3",
            "rights_ref": "test_only",
        }

    def denied(self, action, source, position):
        with self.assertRaises(HTTPException) as ctx:
            validate(
                action, source, position
            )

        self.assertEqual(
            ctx.exception.status_code, 422
        )

    def test_start_valid(self):
        validate("start", "track1", 0)

    def test_start_missing_source(self):
        self.denied(
            "start", None, None
        )

    def test_pause_valid(self):
        validate("pause", None, None)

    def test_resume_valid(self):
        validate("resume", None, None)

    def test_stop_valid(self):
        validate("stop", None, None)

    def test_seek_valid(self):
        validate("seek", None, 0)

    def test_seek_missing_position(self):
        self.denied(
            "seek", None, None
        )

    def test_unexpected_source_denied(self):
        self.denied(
            "pause", "track1", None
        )

    def test_unexpected_position_denied(self):
        self.denied(
            "stop", None, 1000
        )

    def test_unknown_action_denied(self):
        self.denied(
            "unknown", None, None
        )

    def test_approved_active_media(self):
        result = media(
            self.playback,
            {"track1": self.source},
        )

        self.assertEqual(
            result["id"], "track1"
        )

        self.assertEqual(
            result["url"],
            self.source["url"],
        )

        self.assertNotIn(
            "rights_ref", result
        )

    def test_idle_media_denied(self):
        self.playback["state"] = "idle"

        self.assertIsNone(
            media(
                self.playback,
                {"track1": self.source},
            )
        )

    def test_ended_media_denied(self):
        self.playback["state"] = "ended"

        self.assertIsNone(
            media(
                self.playback,
                {"track1": self.source},
            )
        )

    def test_removed_source_denied(self):
        self.assertIsNone(
            media(self.playback, {})
        )

    def test_unapproved_source_denied(self):
        self.source["approved"] = False

        self.assertIsNone(
            media(
                self.playback,
                {"track1": self.source},
            )
        )

    def test_changed_kind_denied(self):
        self.source["kind"] = "live"

        self.assertIsNone(
            media(
                self.playback,
                {"track1": self.source},
            )
        )

    def test_changed_duration_denied(self):
        self.source["duration_ms"] = 1000

        self.assertIsNone(
            media(
                self.playback,
                {"track1": self.source},
            )
        )

    def test_live_media(self):
        self.source.update(
            kind="live",
            duration_ms=None,
        )

        self.playback.update(
            kind="live",
            duration_ms=None,
        )

        result = media(
            self.playback,
            {"track1": self.source},
        )

        self.assertEqual(
            result["kind"], "live"
        )

    def test_transaction_commit(self):
        db = Mock()

        result = execute(
            db, lambda: {"ok": True}
        )

        self.assertTrue(result["ok"])

        db.commit.assert_called_once()
        db.rollback.assert_not_called()

    def test_transaction_rollback(self):
        db = Mock()

        def fail():
            raise ValueError("test")

        with self.assertRaises(ValueError):
            execute(db, fail)

        db.commit.assert_not_called()
        db.rollback.assert_called_once()

    def test_commit_failure_rollback(self):
        db = Mock()

        db.commit.side_effect = RuntimeError(
            "commit failed"
        )

        with self.assertRaises(RuntimeError):
            execute(db, lambda: {})

        db.rollback.assert_called_once()

    def test_route_inventory(self):
        routes = []

        for node in ast.walk(TREE):
            if not isinstance(
                node, ast.FunctionDef
            ):
                continue

            for decorator in node.decorator_list:
                if not isinstance(
                    decorator, ast.Call
                ):
                    continue

                fn = decorator.func

                if (
                    isinstance(fn, ast.Attribute)
                    and isinstance(fn.value, ast.Name)
                    and fn.value.id == "router"
                ):
                    routes.append((
                        fn.attr,
                        ast.literal_eval(
                            decorator.args[0]
                        ),
                    ))

                    defaults = [
                        ast.unparse(d)
                        for d in node.args.defaults
                    ]

                    self.assertIn(
                        "Depends(current_user)",
                        defaults,
                    )

        expected = {
            ("get", ""),
            ("put", "/mode"),
            ("put", "/dj"),
            ("post", "/requests"),
            ("post", "/requests/{request_id}/decision"),
            ("post", "/playback"),
        }

        self.assertEqual(
            set(routes), expected
        )

        self.assertEqual(
            len(routes), 6
        )

    def test_strict_request_schema(self):
        self.assertIn(
            'ConfigDict(extra="forbid")',
            SOURCE,
        )

    def test_private_response_headers(self):
        self.assertIn(
            '"private, no-store"',
            SOURCE,
        )

    def test_router_registration(self):
        main = (
            ROOT / "backend/app/main.py"
        ).read_text()

        self.assertEqual(
            main.count(
                "room_radio_api.register_auth(current_user)"
            ),
            1,
        )


if __name__ == "__main__":
    unittest.main()
