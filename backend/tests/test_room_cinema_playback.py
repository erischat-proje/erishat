import unittest

from app.room_cinema_playback import (
    initial_state,
    snapshot,
    transition,
)


VIDEO = "abcdefghijk"


class CinemaPlaybackTests(unittest.TestCase):

    def setUp(self):
        self.empty = initial_state(1000)

    def change(self, state, action, now, **kwargs):
        if action == "load":
            kwargs.setdefault("duration_seconds", 300)

        return transition(
            state,
            action=action,
            expected_revision=state.revision,
            server_now=now,
            **kwargs,
        )

    def loaded(self):
        return self.change(
            self.empty, "load", 1000,
            video_id=VIDEO,
        )

    def test_initial_state(self):
        result = snapshot(self.empty, 2000)
        self.assertIsNone(result["video_id"])
        self.assertEqual(result["position"], 0)
        self.assertFalse(result["playing"])

    def test_load_is_paused(self):
        state = self.loaded()
        self.assertEqual(state.video_id, VIDEO)
        self.assertFalse(state.playing)
        self.assertEqual(state.revision, 1)

    def test_play_and_late_join(self):
        state = self.change(
            self.loaded(), "play", 1000
        )
        self.assertEqual(
            snapshot(state, 1045)["position"], 45
        )

    def test_pause_preserves_position(self):
        state = self.change(
            self.loaded(), "play", 1000
        )
        state = self.change(
            state, "pause", 1030
        )
        self.assertEqual(
            snapshot(state, 2000)["position"], 30
        )

    def test_seek_while_playing(self):
        state = self.change(
            self.loaded(), "play", 1000
        )
        state = self.change(
            state, "seek", 1010,
            position=120,
        )
        self.assertEqual(
            snapshot(state, 1015)["position"], 125
        )

    def test_seek_while_paused(self):
        state = self.change(
            self.loaded(), "seek", 1000,
            position=150,
        )
        self.assertEqual(
            snapshot(state, 2000)["position"], 150
        )

    def test_clear(self):
        state = self.change(
            self.loaded(), "clear", 1010
        )
        self.assertIsNone(state.video_id)
        self.assertEqual(state.position, 0)
        self.assertFalse(state.playing)

    def test_stale_revision(self):
        state = self.loaded()
        with self.assertRaisesRegex(
            ValueError, "cinema_stale_revision"
        ):
            transition(
                state,
                action="play",
                expected_revision=0,
                server_now=1001,
            )

    def test_boolean_revision(self):
        with self.assertRaises(ValueError):
            transition(
                self.loaded(),
                action="play",
                expected_revision=True,
                server_now=1001,
            )

    def test_invalid_positions(self):
        for value in (
            -1, 86401, True,
            float("nan"), float("inf"), "12",
        ):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    self.change(
                        self.loaded(), "seek", 1001,
                        position=value,
                    )

    def test_invalid_video(self):
        with self.assertRaises(ValueError):
            self.change(
                self.empty, "load", 1001,
                video_id="https://example.com",
            )

    def test_no_video_controls(self):
        for action in ("play", "pause", "seek"):
            with self.assertRaises(ValueError):
                self.change(
                    self.empty, action, 1001
                )

    def test_unexpected_fields(self):
        with self.assertRaises(ValueError):
            self.change(
                self.loaded(), "play", 1001,
                position=10,
            )

    def test_backward_clock(self):
        state = self.change(
            self.loaded(), "play", 1010
        )
        state = self.change(
            state, "pause", 1005
        )
        self.assertEqual(state.updated_at, 1010)
        self.assertEqual(state.position, 0)

    def test_invalid_action(self):
        with self.assertRaises(ValueError):
            self.change(
                self.loaded(), "invalid", 1001
            )


    def test_verified_duration(self):
        state = self.loaded()

        self.assertEqual(state.duration_seconds, 300)
        self.assertEqual(
            snapshot(state, 1000)["duration_seconds"],
            300,
        )

    def test_invalid_duration(self):
        for duration in (
            None, True, 0, -1, 86401,
            3.5, "300",
        ):
            with self.subTest(duration=duration):
                with self.assertRaisesRegex(
                    ValueError, "cinema_invalid_duration"
                ):
                    self.change(
                        self.empty, "load", 1000,
                        video_id=VIDEO,
                        duration_seconds=duration,
                    )

    def test_seek_past_video_end(self):
        with self.assertRaisesRegex(
            ValueError, "cinema_position_past_end"
        ):
            self.change(
                self.loaded(), "seek", 1000,
                position=301,
            )

    def test_natural_video_end(self):
        state = self.change(
            self.loaded(), "play", 1000
        )

        view = snapshot(state, 1500)

        self.assertEqual(view["position"], 300)
        self.assertTrue(view["ended"])
        self.assertFalse(view["playing"])

    def test_restart_finished_video(self):
        state = self.change(
            self.loaded(), "play", 1000
        )

        state = self.change(
            state, "play", 1500
        )

        self.assertTrue(state.playing)
        self.assertEqual(state.position, 0)

    def test_seek_finished_video_stays_paused(self):
        state = self.change(
            self.loaded(), "play", 1000
        )

        state = self.change(
            state, "seek", 1500, position=60
        )

        self.assertFalse(state.playing)
        self.assertEqual(state.position, 60)

    def test_seek_exact_end_pauses(self):
        state = self.change(
            self.loaded(), "play", 1000
        )

        state = self.change(
            state, "seek", 1001, position=300
        )

        self.assertFalse(state.playing)
        self.assertTrue(snapshot(state, 1100)["ended"])

    def test_clear_removes_duration(self):
        state = self.change(
            self.loaded(), "clear", 1000
        )

        self.assertIsNone(state.duration_seconds)

    def test_duration_cannot_change_on_seek(self):
        with self.assertRaisesRegex(
            ValueError, "cinema_invalid_duration"
        ):
            self.change(
                self.loaded(), "seek", 1000,
                position=100,
                duration_seconds=500,
            )

    def test_new_video_replaces_duration(self):
        state = self.change(
            self.loaded(), "load", 1000,
            video_id=VIDEO,
            duration_seconds=30,
        )

        self.assertEqual(state.duration_seconds, 30)
        self.assertEqual(state.position, 0)


if __name__ == "__main__":
    unittest.main()
