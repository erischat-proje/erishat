import unittest

from unittest.mock import patch

from app import room_sfu_policy as policy
from app import room_sfu_control as control


def participant(enabled, tracks=None):

    return {
        "identity": "user-1",
        "permission": {
            "canPublish": enabled
        },
        "tracks": tracks or []
    }


class LifecycleTests(unittest.TestCase):

    def test_default_disabled(self):

        self.assertFalse(
            policy.lifecycle_enabled(
                "room-1", {}
            )
        )

    def test_legacy_no_network(self):

        with patch.object(
            policy, "load_cluster"
        ) as cluster:

            self.assertEqual(
                policy.revoke_for_room(
                    "room-1", "user-1", {}
                ),
                "legacy"
            )

            cluster.assert_not_called()

    def test_cleanup_survives_admission_disable(self):

        env = {
            "LIDYA_VOICE_LIFECYCLE_ENABLED": "true",
            "LIDYA_VOICE_PILOT_ENABLED": "false",
            "LIDYA_VOICE_PILOT_ROOMS": "room-1"
        }

        self.assertTrue(
            policy.lifecycle_enabled(
                "room-1", env
            )
        )

        self.assertFalse(
            policy.lifecycle_enabled(
                "other-room", env
            )
        )

    def test_grant_requires_lifecycle(self):

        env = {
            "LIDYA_VOICE_PILOT_ENABLED": "true",
            "LIDYA_VOICE_MIC_CONTROL_ENABLED": "true",
            "LIDYA_VOICE_PILOT_ROOMS": "room-1",
            "LIDYA_VOICE_PILOT_USERS": "user-1"
        }

        self.assertFalse(
            policy.control_enabled(
                "room-1", "user-1", env
            )
        )

    def revoke(self):

        return policy.revoke_microphone(
            "node", "room-1", "user-1"
        )

    @patch.object(control, "set_microphone")
    @patch.object(control, "get_participant")
    def test_revoke_active(self, get, set_mic):

        get.side_effect = [
            participant(True, [{"sid": "track"}]),
            participant(False)
        ]

        set_mic.return_value = participant(False)

        self.assertEqual(
            self.revoke(), "revoked"
        )

        set_mic.assert_called_once_with(
            "node", "room-1", "user-1", False
        )

    @patch.object(control, "set_microphone")
    @patch.object(control, "get_participant")
    def test_listener_preserved(self, get, set_mic):

        get.return_value = participant(False)

        self.assertEqual(
            self.revoke(), "already_revoked"
        )

        set_mic.assert_not_called()

    @patch.object(control, "get_participant")
    def test_not_connected(self, get):

        get.side_effect = (
            control.SFUParticipantMissing()
        )

        self.assertEqual(
            self.revoke(), "not_connected"
        )

    @patch.object(control, "get_participant")
    def test_network_failure(self, get):

        get.side_effect = control.SFUControlError()

        with self.assertRaises(
            control.SFUControlError
        ):
            self.revoke()

    @patch.object(policy.time, "sleep")
    @patch.object(control, "set_microphone")
    @patch.object(control, "get_participant")
    def test_stale_publication_rejected(
        self, get, set_mic, sleep
    ):

        get.return_value = participant(
            True, [{"sid": "track"}]
        )

        set_mic.return_value = participant(False)

        with self.assertRaises(
            control.SFUControlError
        ):
            self.revoke()

    @patch.object(control, "set_microphone")
    @patch.object(control, "get_participant")
    def test_wrong_identity_rejected(
        self, get, set_mic
    ):

        get.return_value = {
            **participant(True),
            "identity": "other-user"
        }

        with self.assertRaises(
            control.SFUControlError
        ):
            self.revoke()

        set_mic.assert_not_called()


if __name__ == "__main__":
    unittest.main(verbosity=2)
