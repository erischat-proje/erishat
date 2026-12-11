import ast
import re
import unittest

from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]

PATH = ROOT / "backend/app/room_radio_playback.py"


class HTTPException(Exception):

    def __init__(self, status_code, detail):
        self.status_code = status_code
        self.detail = detail


tree = ast.parse(PATH.read_text())

names = {
    "validate_source",
    "effective_position",
    "validate_position",
    "transition",
    "playback_view",
}

constants = {
    "MAX_DURATION_MS",
    "ACTIONS",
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
            and t.id in constants
            for t in n.targets
        )
    )
]

ns = {
    "HTTPException": HTTPException,
    "re": re,
}

exec(
    compile(
        ast.Module(body=nodes, type_ignores=[]),
        str(PATH),
        "exec",
    ),
    ns,
)

transition = ns["transition"]
position = ns["effective_position"]
view = ns["playback_view"]


class RadioPlaybackTests(unittest.TestCase):

    def setUp(self):
        self.state = transition(
            None,
            "start",
            100000,
            source_id="approved_track_1",
            duration_ms=180000,
        )

    def denied(
        self, code, action, state=None, **kwargs
    ):
        with self.assertRaises(HTTPException) as ctx:
            transition(
                state,
                action,
                110000,
                **kwargs,
            )

        self.assertEqual(
            ctx.exception.status_code,
            code,
        )

    def test_start(self):
        self.assertEqual(
            self.state["state"], "playing"
        )

    def test_start_position(self):
        self.assertEqual(
            self.state["position_ms"], 0
        )

    def test_elapsed_position(self):
        self.assertEqual(
            position(self.state, 110000),
            10000,
        )

    def test_late_joiner(self):
        self.assertEqual(
            view(
                self.state, 160000
            )["effective_position_ms"],
            60000,
        )

    def test_clock_moves_backwards(self):
        self.assertEqual(
            position(self.state, 90000),
            0,
        )

    def test_duration_clamp(self):
        self.assertEqual(
            position(self.state, 999999),
            180000,
        )

    def test_ended_state(self):
        self.assertEqual(
            view(
                self.state, 999999
            )["state"],
            "ended",
        )

    def test_pause(self):
        paused = transition(
            self.state,
            "pause",
            110000,
        )

        self.assertEqual(
            paused["state"], "paused"
        )

        self.assertIsNone(
            paused["anchor_ms"]
        )

        self.assertEqual(
            position(paused, 150000),
            10000,
        )

    def test_resume(self):
        paused = transition(
            self.state,
            "pause",
            110000,
        )

        resumed = transition(
            paused,
            "resume",
            150000,
        )

        self.assertEqual(
            position(resumed, 155000),
            15000,
        )

    def test_playing_seek(self):
        result = transition(
            self.state,
            "seek",
            110000,
            position_ms=40000,
        )

        self.assertEqual(
            position(result, 115000),
            45000,
        )

    def test_paused_seek(self):
        paused = transition(
            self.state,
            "pause",
            110000,
        )

        result = transition(
            paused,
            "seek",
            120000,
            position_ms=60000,
        )

        self.assertEqual(
            position(result, 190000),
            60000,
        )

    def test_stop(self):
        self.assertIsNone(
            transition(
                self.state,
                "stop",
                120000,
            )
        )

    def test_idle_view(self):
        self.assertEqual(
            view(None, 120000)["state"],
            "idle",
        )

    def test_invalid_source(self):
        self.denied(
            422,
            "start",
            source_id="https://example.com/audio",
            duration_ms=1000,
        )

    def test_invalid_duration(self):
        self.denied(
            422,
            "start",
            source_id="track1",
            duration_ms=0,
        )

    def test_excessive_duration(self):
        self.denied(
            422,
            "start",
            source_id="track1",
            duration_ms=86400001,
        )

    def test_negative_seek(self):
        self.denied(
            422,
            "seek",
            self.state,
            position_ms=-1,
        )

    def test_out_of_range_seek(self):
        self.denied(
            422,
            "seek",
            self.state,
            position_ms=180000,
        )

    def test_boolean_position(self):
        self.denied(
            422,
            "seek",
            self.state,
            position_ms=True,
        )

    def test_resume_while_playing_denied(self):
        self.denied(
            409,
            "resume",
            self.state,
        )

    def test_no_playback_denied(self):
        self.denied(
            409,
            "pause",
        )

    def test_invalid_action(self):
        self.denied(
            422,
            "unknown",
            self.state,
        )

    def test_resume_ended_denied(self):
        paused = {
            **self.state,
            "state": "paused",
            "position_ms": 180000,
            "anchor_ms": None,
        }

        self.denied(
            409,
            "resume",
            paused,
        )

    def test_database_registration(self):
        s = (
            ROOT / "backend/app/main.py"
        ).read_text()

        self.assertIn(
            "from . import room_radio_playback_models",
            s,
        )

    def test_session_cleanup(self):
        s = (
            ROOT /
            "backend/app/room_radio_mode.py"
        ).read_text()

        self.assertIn(
            "delete(RoomRadioPlayback)",
            s,
        )

    def test_controller_required(self):
        s = PATH.read_text()

        self.assertIn(
            "room = require_controller(",
            s,
        )

    def test_catalog_required(self):
        s = PATH.read_text()

        self.assertIn(
            "radio_catalog_unavailable",
            s,
        )


    def live(self):
        return transition(
            None,
            "start",
            100000,
            source_id="approved_station",
            kind="live",
        )

    def test_live_start(self):
        result = self.live()

        self.assertEqual(result["kind"], "live")
        self.assertEqual(result["state"], "playing")
        self.assertIsNone(result["duration_ms"])

    def test_live_does_not_end(self):
        result = view(self.live(), 999999999)

        self.assertEqual(
            result["state"], "playing"
        )

    def test_live_position_remains_zero(self):
        self.assertEqual(
            position(self.live(), 999999999), 0
        )

    def test_live_pause_denied(self):
        self.denied(409, "pause", self.live())

    def test_live_resume_denied(self):
        self.denied(409, "resume", self.live())

    def test_live_seek_denied(self):
        self.denied(
            409, "seek", self.live(),
            position_ms=1000,
        )

    def test_live_duration_denied(self):
        self.denied(
            422,
            "start",
            source_id="station",
            kind="live",
            duration_ms=5000,
        )

    def test_live_nonzero_position_denied(self):
        self.denied(
            422,
            "start",
            source_id="station",
            kind="live",
            position_ms=1,
        )

    def test_live_stop(self):
        self.assertIsNone(
            transition(
                self.live(), "stop", 200000
            )
        )

    def test_live_to_finite(self):
        result = transition(
            self.live(),
            "start",
            200000,
            source_id="approved_track",
            duration_ms=180000,
        )

        self.assertEqual(
            result["kind"], "finite"
        )

    def test_unknown_source_kind_denied(self):
        self.denied(
            422,
            "start",
            source_id="station",
            kind="unknown",
        )

    def test_boolean_live_position_denied(self):
        self.denied(
            422,
            "start",
            source_id="station",
            kind="live",
            position_ms=False,
        )


if __name__ == "__main__":
    unittest.main()
