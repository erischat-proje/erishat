import unittest
from unittest.mock import patch

from app import room_sfu_control as control
from app.room_camera_media import (
    set_media, media_permission
)
from app.room_camera_reconcile import (
    reconcile_permissions
)


class CameraSFUTests(unittest.TestCase):

    def participant(self, mic=False, cam=False):
        return {
            "identity": "guest",
            "permission": media_permission(
                microphone=mic, camera=cam
            ),
            "tracks": []
        }

    @patch.object(control, "rpc")
    def test_camera_grant(self, rpc):
        rpc.return_value = self.participant(False, True)

        result = set_media(
            "node", "room1", "guest",
            microphone=False, camera=True
        )

        self.assertTrue(result["camera_allowed"])
        self.assertFalse(result["microphone_allowed"])

    @patch.object(control, "rpc")
    def test_wrong_identity(self, rpc):
        rpc.return_value = self.participant(False, True)
        rpc.return_value["identity"] = "other"

        with self.assertRaises(control.SFUControlError):
            set_media(
                "node", "room1", "guest",
                camera=True
            )

    @patch.object(control, "rpc")
    def test_unconfirmed_grant(self, rpc):
        rpc.return_value = self.participant()

        with self.assertRaises(control.SFUControlError):
            set_media(
                "node", "room1", "guest",
                camera=True
            )

    @patch.object(control, "rpc")
    def test_mute_preserves_camera(self, rpc):
        rpc.side_effect = [
            self.participant(True, True),
            self.participant(False, True),
            self.participant(False, True)
        ]

        self.assertEqual(
            reconcile_permissions(
                "node", "room1", "guest",
                microphone_allowed=False,
                camera_allowed=True
            ),
            "revoked"
        )

    @patch.object(control, "rpc")
    def test_disconnected(self, rpc):
        rpc.side_effect = control.SFUParticipantMissing(
            "disconnected"
        )

        self.assertEqual(
            reconcile_permissions(
                "node", "room1", "guest",
                microphone_allowed=False,
                camera_allowed=False
            ),
            "not_connected"
        )
