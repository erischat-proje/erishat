import unittest
from unittest.mock import Mock, patch

from app.room_camera_lifecycle import cleanup_stale_slots


class CameraHardeningTests(unittest.TestCase):

    @patch("app.room_camera_lifecycle.cleanup_departure")
    @patch("app.room_camera_lifecycle.enabled", return_value=True)
    def test_disabled_media_cleans_camera_slots(
        self, feature, cleanup
    ):
        db = Mock()
        room = Mock(id="room1", owner_id="owner1")
        cleanup.return_value = 6

        with patch.dict("os.environ", {
            "ROOM_CAMERA_MEDIA_ENABLED": "false"
        }):
            result = cleanup_stale_slots(db, room)

        self.assertEqual(result, 6)
        cleanup.assert_called_once_with(
            db, room, room.owner_id, force=True
        )

    @patch("app.room_camera_lifecycle.cleanup_departure")
    @patch("app.room_camera_lifecycle.enabled", return_value=False)
    def test_disabled_feature_cleans_camera_slots(
        self, feature, cleanup
    ):
        db = Mock()
        room = Mock(id="room1", owner_id="owner1")

        with patch.dict("os.environ", {
            "ROOM_CAMERA_MEDIA_ENABLED": "true"
        }):
            cleanup_stale_slots(db, room)

        cleanup.assert_called_once_with(
            db, room, room.owner_id, force=True
        )

    @patch("app.room_camera_lifecycle.slots", return_value=[])
    @patch("app.room_camera_lifecycle.cleanup_departure")
    @patch("app.room_camera_lifecycle.enabled", return_value=True)
    def test_enabled_empty_room_preserved(
        self, feature, cleanup, slots
    ):
        with patch.dict("os.environ", {
            "ROOM_CAMERA_MEDIA_ENABLED": "true"
        }):
            self.assertEqual(
                cleanup_stale_slots(Mock(), Mock()), 0
            )

        cleanup.assert_not_called()


if __name__ == "__main__":
    unittest.main()


class CameraMicrophoneIsolationTests(unittest.TestCase):

    @patch("app.room_camera_publish.set_media")
    @patch("app.room_camera_reconcile.camera_entitled",
           return_value=False)
    @patch("app.room_camera_intents.pending_intent",
           return_value=False)
    @patch("app.room_sfu_policy.request_microphone")
    @patch("app.room_camera_flags.enabled",
           return_value=True)
    def test_invalid_camera_entitlement(
        self, feature, legacy, pending,
        entitled, media
    ):
        from app.room_camera_publish import change_microphone

        db = Mock()
        db.get.return_value = Mock(enabled=True)
        db.scalar.return_value = Mock(camera_enabled=True)

        room = Mock(id="room1")
        user = Mock(id="user1")
        node = Mock()

        legacy.return_value = {
            "can_publish": True,
            "can_subscribe": True
        }

        with patch.dict("os.environ", {
            "ROOM_CAMERA_MEDIA_ENABLED": "true"
        }):
            result = change_microphone(
                db, room, user, node, True,
                seated=True, muted=False
            )

        entitled.assert_called_once_with(
            db, room, user.id
        )

        media.assert_not_called()
        legacy.assert_called_once()

        self.assertTrue(result["can_publish"])
        self.assertFalse(result.get("camera_allowed", False))


class CameraRevocationRetryTests(unittest.TestCase):

    def run_reconcile(self, targets):
        from app.room_camera_reconcile import reconcile_permissions
        from app import room_sfu_control as control

        with (
            patch.object(control, "get_participant",
                         return_value={"identity": "guest"}) as get,
            patch("app.room_camera_media.set_media") as media,
            patch("app.room_camera_reconcile.reconcile_target",
                  side_effect=targets),
            patch("time.sleep") as sleep
        ):
            try:
                result = reconcile_permissions(
                    Mock(), "room1", "guest",
                    microphone_allowed=True,
                    camera_allowed=False
                )
            except control.SFUControlError:
                result = "unconfirmed"

            return result, get.call_count, media, sleep

    def test_delayed_camera_revocation_confirmed(self):
        result, count, media, sleep = self.run_reconcile([
            (True, False),
            (True, False),
            None
        ])

        self.assertEqual(result, "revoked")
        self.assertEqual(count, 3)
        self.assertEqual(sleep.call_count, 1)
        self.assertEqual(media.call_count, 1)
        self.assertTrue(media.call_args.kwargs["microphone"])
        self.assertFalse(media.call_args.kwargs["camera"])

    def test_unconfirmed_revocation_rejected(self):
        result, count, media, sleep = self.run_reconcile([
            (True, False)
        ] * 5)

        self.assertEqual(result, "unconfirmed")
        self.assertEqual(count, 5)
        self.assertEqual(sleep.call_count, 3)
        self.assertEqual(media.call_count, 1)

    def test_clean_participant_needs_no_update(self):
        result, count, media, sleep = self.run_reconcile([
            None
        ])

        self.assertEqual(result, "unchanged")
        self.assertEqual(count, 1)
        media.assert_not_called()
        sleep.assert_not_called()
