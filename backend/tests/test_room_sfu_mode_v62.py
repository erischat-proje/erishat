import unittest

from app import room_sfu_mode as mode


class VoiceModeTests(unittest.TestCase):

    def setUp(self):

        self.env = {
            "LIDYA_VOICE_CLIENT_ENABLED": "true",
            "LIDYA_VOICE_PILOT_ENABLED": "true",
            "LIDYA_VOICE_LIFECYCLE_ENABLED": "true",
            "LIDYA_VOICE_RECONCILE_ENABLED": "true",
            "LIDYA_VOICE_PILOT_ROOMS": "room-1",
            "LIDYA_VOICE_PILOT_USERS": "user-1,user-2"
        }

    def test_default_legacy(self):

        self.assertEqual(
            mode.voice_provider(
                "room-1", {}
            ),
            mode.LEGACY
        )

    def test_independent_activation(self):

        self.env.pop(
            "LIDYA_VOICE_CLIENT_ENABLED"
        )

        self.assertEqual(
            mode.voice_provider(
                "room-1", self.env
            ),
            mode.LEGACY
        )

    def test_pilot_room(self):

        self.assertEqual(
            mode.voice_provider(
                "room-1", self.env
            ),
            mode.SFU
        )

    def test_other_rooms_preserved(self):

        self.assertEqual(
            mode.voice_provider(
                "room-2", self.env
            ),
            mode.LEGACY
        )

        self.assertTrue(
            mode.client_allowed(
                "room-2",
                "other-user",
                None,
                self.env
            )
        )

    def test_old_client_denied(self):

        for protocol in (
            None, "", "webrtc", "sfu-v0"
        ):

            self.assertFalse(
                mode.client_allowed(
                    "room-1",
                    "user-1",
                    protocol,
                    self.env
                )
            )

    def test_approved_clients(self):

        for uid in (
            "user-1", "user-2"
        ):

            self.assertTrue(
                mode.client_allowed(
                    "room-1",
                    uid,
                    "sfu-v1",
                    self.env
                )
            )

    def test_unapproved_user(self):

        self.assertFalse(
            mode.client_allowed(
                "room-1",
                "other-user",
                "sfu-v1",
                self.env
            )
        )

    def test_no_legacy_signaling(self):

        self.assertFalse(
            mode.legacy_signaling_allowed(
                "room-1", self.env
            )
        )

        self.assertTrue(
            mode.legacy_signaling_allowed(
                "room-2", self.env
            )
        )

    def test_emergency_disable_no_fallback(self):

        self.env[
            "LIDYA_VOICE_PILOT_ENABLED"
        ] = "false"

        self.assertEqual(
            mode.voice_provider(
                "room-1", self.env
            ),
            mode.SFU
        )

        self.assertFalse(
            mode.client_allowed(
                "room-1",
                "user-1",
                "sfu-v1",
                self.env
            )
        )

    def test_reconciliation_required(self):

        self.env[
            "LIDYA_VOICE_RECONCILE_ENABLED"
        ] = "false"

        self.assertFalse(
            mode.client_allowed(
                "room-1",
                "user-1",
                "sfu-v1",
                self.env
            )
        )

    def test_lifecycle_required(self):

        self.env[
            "LIDYA_VOICE_LIFECYCLE_ENABLED"
        ] = "false"

        self.assertFalse(
            mode.client_allowed(
                "room-1",
                "user-1",
                "sfu-v1",
                self.env
            )
        )

    def test_oversized_pilot_denied(self):

        self.env[
            "LIDYA_VOICE_PILOT_ROOMS"
        ] = "room-1,b,c,d,e,f"

        self.assertFalse(
            mode.client_allowed(
                "room-1",
                "user-1",
                "sfu-v1",
                self.env
            )
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
