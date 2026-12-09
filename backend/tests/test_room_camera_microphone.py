import unittest
from unittest.mock import Mock, patch

from app.room_camera_microphone import (
    microphone_allowed,
    feature_requested,
    camera_mic_mode,
    camera_mic_entitled
)


class CameraMicrophonePolicyTests(unittest.TestCase):

    def allowed(self, **changes):
        state = dict(
            feature=True,
            camera_room=True,
            host_valid=True,
            reserved=True,
            eligible=True,
            recovery_pending=False,
            moderated=False
        )
        state.update(changes)
        return microphone_allowed(**state)

    def test_valid_participant(self):
        self.assertTrue(self.allowed())

    def test_disabled_feature(self):
        self.assertFalse(
            self.allowed(feature=False)
        )

    def test_voice_room_isolation(self):
        self.assertFalse(
            self.allowed(camera_room=False)
        )

    def test_viewer_denied(self):
        self.assertFalse(
            self.allowed(reserved=False)
        )

    def test_pending_request_denied(self):
        self.assertFalse(
            self.allowed(reserved=False)
        )

    def test_removed_guest_denied(self):
        self.assertFalse(
            self.allowed(reserved=False)
        )

    def test_invalid_host_denied(self):
        self.assertFalse(
            self.allowed(host_valid=False)
        )

    def test_blocked_member_denied(self):
        self.assertFalse(
            self.allowed(eligible=False)
        )

    def test_muted_user_denied(self):
        self.assertFalse(
            self.allowed(moderated=True)
        )

    def test_pending_recovery_denied(self):
        self.assertFalse(
            self.allowed(recovery_pending=True)
        )

    def test_strict_boolean_policy(self):
        self.assertFalse(
            self.allowed(reserved=1)
        )

    def test_default_disabled(self):
        self.assertFalse(feature_requested({}))

    def test_all_flags_required(self):
        flags = {
            "ROOM_CAMERA_ENABLED": "true",
            "ROOM_CAMERA_MEDIA_ENABLED": "true",
            "ROOM_CAMERA_MIC_ENABLED": "true",
            "LIDYA_VOICE_MIC_CONTROL_ENABLED": "true"
        }

        self.assertTrue(
            feature_requested(flags)
        )

        for key in flags:
            invalid = dict(flags)
            invalid[key] = "false"

            self.assertFalse(
                feature_requested(invalid)
            )

    @patch(
        "app.room_camera_microphone.feature_requested",
        return_value=False
    )
    def test_disabled_policy_never_queries_db(
        self, feature
    ):
        db = Mock()
        room = Mock()

        self.assertFalse(
            camera_mic_mode(db, room)
        )

        self.assertFalse(
            camera_mic_entitled(db, room, "u1")
        )

        self.assertEqual(db.mock_calls, [])

    @patch(
        "app.room_camera_microphone.camera_mic_mode",
        return_value=True
    )
    @patch(
        "app.room_camera_intents.pending_intent",
        return_value=True
    )
    def test_recovery_blocks_entitlement(
        self, pending, mode
    ):
        db = Mock()
        room = Mock(id="r1")

        self.assertFalse(
            camera_mic_entitled(db, room, "u1")
        )

        db.get.assert_not_called()


if __name__ == "__main__":
    unittest.main()
