import unittest

from unittest.mock import patch

from app import room_sfu_policy as policy
from app import room_sfu_control as control


class DepartureTests(unittest.TestCase):

    def disconnect(self):

        return policy.disconnect_participant(
            "node", "room-1", "user-1"
        )

    @patch.object(control, "remove_participant")
    @patch.object(control, "get_participant")
    def test_targeted_disconnect(self, get, remove):

        get.side_effect = [
            {"identity": "user-1"},
            control.SFUParticipantMissing()
        ]

        self.assertEqual(
            self.disconnect(),
            "disconnected"
        )

        remove.assert_called_once_with(
            "node", "room-1", "user-1"
        )

    @patch.object(control, "remove_participant")
    @patch.object(control, "get_participant")
    def test_already_disconnected(self, get, remove):

        get.side_effect = (
            control.SFUParticipantMissing()
        )

        self.assertEqual(
            self.disconnect(),
            "disconnected"
        )

        remove.assert_not_called()

    @patch.object(control, "remove_participant")
    @patch.object(control, "get_participant")
    def test_wrong_identity(self, get, remove):

        get.return_value = {
            "identity": "other-user"
        }

        with self.assertRaises(
            control.SFUControlError
        ):
            self.disconnect()

        remove.assert_not_called()

    @patch.object(control, "remove_participant")
    @patch.object(control, "get_participant")
    def test_network_failure(self, get, remove):

        get.return_value = {
            "identity": "user-1"
        }

        remove.side_effect = (
            control.SFUControlError()
        )

        with self.assertRaises(
            control.SFUControlError
        ):
            self.disconnect()

    @patch.object(policy.time, "sleep")
    @patch.object(control, "remove_participant")
    @patch.object(control, "get_participant")
    def test_unconfirmed_removal(
        self, get, remove, sleep
    ):

        get.return_value = {
            "identity": "user-1"
        }

        with self.assertRaises(
            control.SFUControlError
        ):
            self.disconnect()

    @patch.object(policy, "load_cluster")
    def test_legacy_isolation(self, load):

        self.assertEqual(
            policy.disconnect_for_room(
                "room-1", "user-1", {}
            ),
            "legacy"
        )

        load.assert_not_called()

    @patch.object(policy, "disconnect_participant")
    @patch.object(policy, "route_room")
    @patch.object(policy, "load_cluster")
    def test_cleanup_after_admission_disabled(
        self, load, route, disconnect
    ):

        env = {
            "LIDYA_VOICE_PILOT_ENABLED": "false",
            "LIDYA_VOICE_LIFECYCLE_ENABLED": "true",
            "LIDYA_VOICE_PILOT_ROOMS": "room-1"
        }

        route.return_value = "node"

        disconnect.return_value = "disconnected"

        self.assertEqual(
            policy.disconnect_for_room(
                "room-1", "user-1", env
            ),
            "disconnected"
        )

        disconnect.assert_called_once_with(
            "node", "room-1", "user-1"
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
