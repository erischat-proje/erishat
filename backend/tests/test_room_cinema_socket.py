import unittest

from unittest.mock import Mock, MagicMock, patch

from app import room_cinema_socket as socket


class CinemaSocketTests(unittest.TestCase):

    def test_cinema_namespace(self):
        self.assertTrue(socket.cinema_message({
            "type": "cinema_sync"
        }))

        self.assertTrue(socket.cinema_message({
            "type": "cinema_play"
        }))

    def test_non_cinema_messages_unchanged(self):
        for data in (
            {"type": "ping"},
            {"type": "rtc_offer"},
            {"type": "room_chat"},
            {"type": "music_sync"},
            {"type": []},
            None,
            [],
        ):
            self.assertFalse(
                socket.cinema_message(data)
            )

    def test_valid_sync(self):
        gate = socket.CinemaSocketGate()

        self.assertTrue(
            gate.accept(
                {"type": "cinema_sync"}, 100
            )
        )

    def test_sync_throttling(self):
        gate = socket.CinemaSocketGate()
        data = {"type": "cinema_sync"}

        self.assertTrue(gate.accept(data, 100))
        self.assertFalse(gate.accept(data, 100.1))
        self.assertFalse(gate.accept(data, 101.9))
        self.assertTrue(gate.accept(data, 102))

    def test_connection_isolation(self):
        data = {"type": "cinema_sync"}

        first = socket.CinemaSocketGate()
        second = socket.CinemaSocketGate()

        self.assertTrue(first.accept(data, 100))
        self.assertTrue(second.accept(data, 100))

    def test_forged_commands_denied(self):
        gate = socket.CinemaSocketGate()

        for action in (
            "load", "play", "pause", "seek",
            "clear", "state",
        ):
            self.assertFalse(gate.accept(
                {"type": "cinema_" + action},
                100,
            ))

    def test_client_identity_rejected(self):
        gate = socket.CinemaSocketGate()

        for field in (
            "user_id", "room_id", "video_id",
            "position", "revision", "playing",
        ):
            self.assertFalse(gate.accept(
                {
                    "type": "cinema_sync",
                    field: "forged",
                },
                100,
            ))

    def test_invalid_request_does_not_consume_gate(self):
        gate = socket.CinemaSocketGate()

        self.assertFalse(gate.accept(
            {"type": "cinema_play"}, 100
        ))

        self.assertTrue(gate.accept(
            {"type": "cinema_sync"}, 100
        ))

    def test_disabled_no_database_access(self):
        sessions = Mock()

        with patch.object(
            socket, "enabled", return_value=False
        ):
            result = socket.read_socket_state(
                "room", "user",
                sessions=sessions,
            )

        self.assertEqual(
            result["code"], "cinema_disabled"
        )

        sessions.assert_not_called()

    def test_room_mismatch_rejected(self):
        sessions = MagicMock()

        db = sessions.return_value.__enter__.return_value
        db.get.return_value.is_active = True

        with patch.object(
            socket, "enabled", return_value=True
        ), patch.object(
            socket,
            "read_playback",
            return_value={"room_id": "another-room"},
        ):
            result = socket.read_socket_state(
                "room", "user",
                sessions=sessions,
            )

        self.assertEqual(
            result["code"], "cinema_access_denied"
        )

        self.assertNotIn("state", result)


if __name__ == "__main__":
    unittest.main()
