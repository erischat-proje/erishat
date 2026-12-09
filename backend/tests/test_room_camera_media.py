import unittest

from app.room_camera_media import (
    media_permission, permission_confirmed
)
from app.room_camera_reconcile import reconcile_target


class CameraMediaTests(unittest.TestCase):

    def participant(self, mic=False, cam=False):
        return {
            "permission": media_permission(
                microphone=mic, camera=cam
            ),
            "tracks": []
        }

    def check(self, participant, mic, cam):
        return reconcile_target(
            participant,
            microphone_allowed=mic,
            camera_allowed=cam
        )

    def test_all_permission_combinations(self):
        for mic in (False, True):
            for cam in (False, True):
                p = self.participant(mic, cam)
                self.assertTrue(
                    permission_confirmed(
                        p["permission"],
                        microphone=mic,
                        camera=cam
                    )
                )

    def test_camera_only(self):
        self.assertIsNone(
            self.check(
                self.participant(False, True),
                False, True
            )
        )

    def test_mute_preserves_camera(self):
        self.assertEqual(
            self.check(
                self.participant(True, True),
                False, True
            ),
            (False, True)
        )

    def test_camera_revoke_preserves_mic(self):
        self.assertEqual(
            self.check(
                self.participant(True, True),
                True, False
            ),
            (True, False)
        )

    def test_revoke_both(self):
        self.assertEqual(
            self.check(
                self.participant(True, True),
                False, False
            ),
            (False, False)
        )

    def test_never_auto_grant(self):
        self.assertIsNone(
            self.check(
                self.participant(), True, True
            )
        )

    def test_reject_screen_share(self):
        p = self.participant(True, True)
        p["permission"]["canPublishSources"].append(
            "SCREEN_SHARE"
        )
        self.assertEqual(
            self.check(p, True, True),
            (False, False)
        )

    def test_reject_unrestricted_publish(self):
        p = self.participant()
        p["permission"]["canPublish"] = True
        self.assertEqual(
            self.check(p, True, True),
            (False, False)
        )
