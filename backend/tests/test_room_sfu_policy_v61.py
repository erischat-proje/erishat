import unittest

from unittest.mock import patch

from app import room_sfu_policy as policy
from app.room_sfu_control import SFUControlError


class MicrophonePolicyTests(unittest.TestCase):

    def setUp(self):

        self.env = {
            "LIDYA_VOICE_PILOT_ENABLED": "true",
            "LIDYA_VOICE_LIFECYCLE_ENABLED": "true",
            "LIDYA_VOICE_PILOT_ROOMS": "room-1",
            "LIDYA_VOICE_PILOT_USERS": "user-1"
        }

    def test_default_disabled(self):

        self.assertFalse(
            policy.control_enabled(
                "room-1", "user-1", self.env
            )
        )

    def test_pilot_isolation(self):

        self.env[
            "LIDYA_VOICE_MIC_CONTROL_ENABLED"
        ] = "true"

        self.assertTrue(
            policy.control_enabled(
                "room-1", "user-1", self.env
            )
        )

        for room, user in (
            ("other-room", "user-1"),
            ("room-1", "other-user")
        ):

            self.assertFalse(
                policy.control_enabled(
                    room, user, self.env
                )
            )

    def test_emergency_disable(self):

        self.env[
            "LIDYA_VOICE_MIC_CONTROL_ENABLED"
        ] = "true"

        self.env[
            "LIDYA_VOICE_PILOT_ENABLED"
        ] = "false"

        self.assertFalse(
            policy.control_enabled(
                "room-1", "user-1", self.env
            )
        )

    def request(
        self, enabled=True,
        eligible=True, seated=True, muted=False
    ):

        return policy.request_microphone(
            "node", "room-1", "user-1", enabled,
            eligible=eligible,
            seated=seated,
            muted=muted
        )

    @patch(
        "app.room_sfu_policy.control.set_microphone"
    )
    def test_unauthorized_requests(self, rpc):

        for values in (
            {"eligible": False},
            {"seated": False},
            {"muted": True},
            {"enabled": "true"},
            {"enabled": 1}
        ):

            with self.assertRaises(
                policy.MicrophoneDenied
            ):

                self.request(**values)

        rpc.assert_not_called()

    @patch(
        "app.room_sfu_policy.control.set_microphone"
    )
    def test_explicit_grant(self, rpc):

        rpc.return_value = {
            "identity": "user-1",
            "permission": {"canPublish": True}
        }

        self.assertEqual(
            self.request(),
            {
                "can_publish": True,
                "can_subscribe": True
            }
        )

        rpc.assert_called_once_with(
            "node", "room-1", "user-1", True
        )

    @patch(
        "app.room_sfu_policy.control.set_microphone"
    )
    def test_listener_can_revoke(self, rpc):

        rpc.return_value = {
            "identity": "user-1",
            "permission": {"canPublish": False}
        }

        self.assertFalse(
            self.request(
                enabled=False,
                seated=False,
                muted=True
            )["can_publish"]
        )

    @patch(
        "app.room_sfu_policy.control.set_microphone"
    )
    def test_invalid_confirmation(self, rpc):

        for result in (
            {},
            {"identity": "other-user"},
            {
                "identity": "user-1",
                "permission": {"canPublish": False}
            },
            {
                "identity": "user-1",
                "permission": {"canPublish": 1}
            }
        ):

            rpc.return_value = result

            with self.assertRaises(SFUControlError):
                self.request()

    @patch(
        "app.room_sfu_policy.control.set_microphone"
    )
    def test_network_failure(self, rpc):

        rpc.side_effect = SFUControlError(
            "Unavailable"
        )

        with self.assertRaises(SFUControlError):
            self.request()


if __name__ == "__main__":
    unittest.main(verbosity=2)
