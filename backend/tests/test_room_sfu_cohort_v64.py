import unittest

from app.room_sfu import pilot_allowed
from app.room_sfu_mode import (
    client_allowed, voice_provider
)
from app.room_sfu_reconcile import configured_rooms


class CohortTests(unittest.TestCase):

    def setUp(self):

        self.env = {
            "LIDYA_VOICE_COHORT_ENABLED": "true",
            "LIDYA_VOICE_CLIENT_ENABLED": "true",
            "LIDYA_VOICE_PILOT_ENABLED": "true",
            "LIDYA_VOICE_LIFECYCLE_ENABLED": "true",
            "LIDYA_VOICE_RECONCILE_ENABLED": "true",
            "LIDYA_VOICE_SFU_SHARDS": "abcd",
            "LIDYA_VOICE_PILOT_ROOMS": ",".join(
                f"room-{i}" for i in range(50)
            )
        }

    def test_fifty_rooms(self):

        self.assertEqual(
            len(configured_rooms(self.env)), 50
        )

        self.assertTrue(client_allowed(
            "room-49", "new-user",
            "sfu-v1", self.env
        ))

    def test_other_room_legacy(self):

        self.assertEqual(
            voice_provider("other", self.env),
            "webrtc"
        )

        self.assertFalse(
            pilot_allowed(
                "other", "new-user", self.env
            )
        )

    def test_old_client_denied(self):

        self.assertFalse(client_allowed(
            "room-1", "new-user", None,
            self.env
        ))

    def test_overflow_denied(self):

        self.env[
            "LIDYA_VOICE_PILOT_ROOMS"
        ] += ",overflow"

        self.assertEqual(
            configured_rooms(self.env), ()
        )

        self.assertFalse(client_allowed(
            "room-1", "new-user",
            "sfu-v1", self.env
        ))

    def test_emergency_disable(self):

        self.env[
            "LIDYA_VOICE_PILOT_ENABLED"
        ] = "false"

        self.assertFalse(client_allowed(
            "room-1", "new-user",
            "sfu-v1", self.env
        ))

        self.assertEqual(
            len(configured_rooms(self.env)), 50
        )

    def test_wrong_topology(self):

        self.env[
            "LIDYA_VOICE_SFU_SHARDS"
        ] = "abcdefgh"

        self.assertEqual(
            configured_rooms(self.env), ()
        )

        self.assertFalse(client_allowed(
            "room-1", "new-user",
            "sfu-v1", self.env
        ))

    def test_default_pilot(self):

        self.env.pop(
            "LIDYA_VOICE_COHORT_ENABLED"
        )

        self.assertEqual(
            configured_rooms(self.env), ()
        )

        self.assertFalse(client_allowed(
            "room-1", "new-user",
            "sfu-v1", self.env
        ))


if __name__ == "__main__":
    unittest.main()
