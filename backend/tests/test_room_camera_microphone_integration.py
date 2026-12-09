import unittest

from unittest.mock import Mock, patch

from app.room_camera_publish import (
    change_camera_microphone
)

from app.room_camera_reconcile import (
    reconcile_media,
    reconcile_target
)

from app.room_camera_media import media_permission
from app.room_sfu_policy import MicrophoneDenied
from app.room_sfu_control import SFUControlError


class CameraMicrophoneIntegrationTests(
    unittest.TestCase
):

    def setUp(self):
        self.db = Mock()
        self.room = Mock(id="r1")
        self.user = Mock(id="u1")
        self.node = Mock()

    def participant(self, mic=False, cam=False):
        return {
            "identity": "u1",
            "permission": media_permission(
                microphone=mic,
                camera=cam
            ),
            "tracks": []
        }

    def change(self, enabled):
        return change_camera_microphone(
            self.db,
            self.room,
            self.user,
            self.node,
            enabled
        )

    def test_viewer_cannot_publish_microphone(self):
        with (
            patch(
                "app.room_camera_microphone.camera_mic_entitled",
                return_value=False
            ),
            patch(
                "app.room_camera_publish.set_media"
            ) as media
        ):
            with self.assertRaises(MicrophoneDenied):
                self.change(True)

            media.assert_not_called()

    def test_reserved_user_can_open_microphone(self):
        with (
            patch(
                "app.room_camera_microphone.camera_mic_entitled",
                return_value=True
            ),
            patch(
                "app.room_camera_publish.control.get_participant",
                return_value=self.participant()
            ),
            patch(
                "app.room_camera_publish.set_media"
            ) as media
        ):
            result = self.change(True)

            self.assertTrue(result["can_publish"])
            self.assertFalse(result["camera_allowed"])

            media.assert_called_once_with(
                self.node, "r1", "u1",
                microphone=True,
                camera=False
            )

    def test_mic_off_preserves_authorized_camera(self):
        with (
            patch(
                "app.room_camera_reconcile.camera_entitled",
                return_value=True
            ),
            patch(
                "app.room_camera_publish.control.get_participant",
                return_value=self.participant(True, True)
            ),
            patch(
                "app.room_camera_publish.set_media"
            ) as media
        ):
            result = self.change(False)

            self.assertFalse(result["can_publish"])
            self.assertTrue(result["camera_allowed"])

            media.assert_called_once_with(
                self.node, "r1", "u1",
                microphone=False,
                camera=True
            )

    def test_revoked_camera_is_not_preserved(self):
        with (
            patch(
                "app.room_camera_reconcile.camera_entitled",
                return_value=False
            ),
            patch(
                "app.room_camera_publish.control.get_participant",
                return_value=self.participant(True, True)
            ),
            patch(
                "app.room_camera_publish.set_media"
            ) as media
        ):
            self.change(False)

            media.assert_called_once_with(
                self.node, "r1", "u1",
                microphone=False,
                camera=False
            )

    def test_microphone_does_not_auto_grant_camera(self):
        with (
            patch(
                "app.room_camera_microphone.camera_mic_entitled",
                return_value=True
            ),
            patch(
                "app.room_camera_reconcile.camera_entitled",
                return_value=True
            ),
            patch(
                "app.room_camera_publish.control.get_participant",
                return_value=self.participant()
            ),
            patch(
                "app.room_camera_publish.set_media"
            ) as media
        ):
            self.change(True)

            media.assert_called_once_with(
                self.node, "r1", "u1",
                microphone=True,
                camera=False
            )

    def test_wrong_participant_denied(self):
        row = self.participant()
        row["identity"] = "other"

        with (
            patch(
                "app.room_camera_publish.control.get_participant",
                return_value=row
            ),
            patch(
                "app.room_camera_publish.set_media"
            ) as media
        ):
            with self.assertRaises(SFUControlError):
                self.change(False)

            media.assert_not_called()

    def test_screen_share_permission_rejected(self):
        row = self.participant(True, True)

        row["permission"]["canPublishSources"].append(
            "SCREEN_SHARE"
        )

        with (
            patch(
                "app.room_camera_publish.control.get_participant",
                return_value=row
            ),
            patch(
                "app.room_camera_publish.set_media"
            ) as media
        ):
            with self.assertRaises(SFUControlError):
                self.change(False)

            media.assert_not_called()

    def test_camera_reconcile_without_voice_seat(self):
        with (
            patch(
                "app.room_camera_microphone.camera_mic_mode",
                return_value=True
            ),
            patch(
                "app.room_camera_microphone.camera_mic_entitled",
                return_value=True
            ),
            patch(
                "app.room_camera_reconcile.camera_entitled",
                return_value=True
            ),
            patch(
                "app.room_camera_reconcile.reconcile_permissions"
            ) as reconcile
        ):
            reconcile_media(
                self.db, self.room, self.node, "u1",
                seated=False,
                muted=True,
                mic_enabled=True
            )

            reconcile.assert_called_once_with(
                self.node, "r1", "u1",
                microphone_allowed=True,
                camera_allowed=True
            )

    def test_reconcile_revokes_removed_guest(self):
        with (
            patch(
                "app.room_camera_microphone.camera_mic_mode",
                return_value=True
            ),
            patch(
                "app.room_camera_microphone.camera_mic_entitled",
                return_value=False
            ),
            patch(
                "app.room_camera_reconcile.camera_entitled",
                return_value=False
            ),
            patch(
                "app.room_camera_reconcile.reconcile_permissions"
            ) as reconcile
        ):
            reconcile_media(
                self.db, self.room, self.node, "u1",
                seated=True,
                muted=False,
                mic_enabled=True
            )

            reconcile.assert_called_once_with(
                self.node, "r1", "u1",
                microphone_allowed=False,
                camera_allowed=False
            )

    def test_disabled_mic_cannot_be_restored(self):
        with (
            patch(
                "app.room_camera_microphone.camera_mic_mode",
                return_value=True
            ),
            patch(
                "app.room_camera_microphone.camera_mic_entitled",
                return_value=True
            ),
            patch(
                "app.room_camera_reconcile.camera_entitled",
                return_value=True
            ),
            patch(
                "app.room_camera_reconcile.reconcile_permissions"
            ) as reconcile
        ):
            reconcile_media(
                self.db, self.room, self.node, "u1",
                seated=False,
                muted=True,
                mic_enabled=False
            )

            reconcile.assert_called_once_with(
                self.node, "r1", "u1",
                microphone_allowed=False,
                camera_allowed=True
            )

    def test_normal_voice_room_preserves_policy(self):
        with (
            patch(
                "app.room_camera_microphone.camera_mic_mode",
                return_value=False
            ),
            patch(
                "app.room_camera_reconcile.camera_entitled",
                return_value=False
            ),
            patch(
                "app.room_camera_reconcile.reconcile_permissions"
            ) as reconcile
        ):
            reconcile_media(
                self.db, self.room, self.node, "u1",
                seated=True,
                muted=False,
                mic_enabled=True
            )

            reconcile.assert_called_once_with(
                self.node, "r1", "u1",
                microphone_allowed=True,
                camera_allowed=False
            )

    def test_reconcile_never_opens_microphone(self):
        result = reconcile_target(
            self.participant(),
            microphone_allowed=True,
            camera_allowed=True
        )

        self.assertIsNone(result)


if __name__ == "__main__":
    unittest.main()
