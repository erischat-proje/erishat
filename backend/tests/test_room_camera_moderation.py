import unittest

from types import SimpleNamespace
from unittest.mock import Mock, patch

from app.room_camera_moderation import (
    set_camera_mute,
    prepare_broadcast
)

from app.room_camera_sessions import (
    CameraSessionError
)


class CameraModerationTests(unittest.TestCase):

    def setUp(self):
        self.db = Mock()
        self.room = SimpleNamespace(
            id="r1",
            owner_id="owner"
        )
        self.db.get.return_value = None

    def change(
        self,
        muted=True,
        actor="owner",
        target="guest"
    ):
        return set_camera_mute(
            self.db,
            self.room,
            actor,
            target,
            muted
        )

    def test_guest_cannot_moderate(self):
        with self.assertRaises(PermissionError):
            self.change(actor="guest2")

        self.db.add.assert_not_called()

    def test_owner_protected(self):
        with self.assertRaises(PermissionError):
            self.change(target="owner")

    def test_invalid_boolean(self):
        with self.assertRaises(CameraSessionError):
            self.change(muted=1)

    @patch(
        "app.room_camera_moderation.camera_mic_mode",
        return_value=False
    )
    def test_disabled_feature(self, mode):
        with self.assertRaises(CameraSessionError):
            self.change()

        self.db.add.assert_not_called()

    @patch(
        "app.room_camera_moderation.camera_mic_mode",
        return_value=True
    )
    def test_viewer_cannot_be_moderated_as_guest(
        self, mode
    ):
        self.db.scalar.return_value = None

        with self.assertRaises(CameraSessionError):
            self.change()

    @patch(
        "app.room_camera_moderation.camera_mic_mode",
        return_value=True
    )
    @patch(
        "app.room_camera_moderation.load_cluster"
    )
    @patch(
        "app.room_camera_moderation.route_room"
    )
    @patch(
        "app.room_camera_moderation.camera_entitled",
        return_value=True
    )
    @patch(
        "app.room_camera_moderation.reconcile_permissions"
    )
    def test_mute_preserves_video(
        self, reconcile, entitled,
        route, cluster, mode
    ):
        result = self.change()

        self.assertTrue(
            result["microphone_muted"]
        )

        self.db.add.assert_called_once()

        row = self.db.add.call_args.args[0]

        self.assertEqual(row.room_id, "r1")
        self.assertEqual(row.user_id, "guest")

        reconcile.assert_called_once_with(
            route.return_value,
            "r1",
            "guest",
            microphone_allowed=False,
            camera_allowed=True
        )

    @patch(
        "app.room_camera_moderation.camera_mic_mode",
        return_value=True
    )
    @patch(
        "app.room_camera_moderation.reconcile_permissions"
    )
    def test_unmute_never_grants(
        self, reconcile, mode
    ):
        row = Mock()
        self.db.get.return_value = row

        result = self.change(muted=False)

        self.assertFalse(
            result["microphone_muted"]
        )

        self.db.delete.assert_called_once_with(row)
        reconcile.assert_not_called()

    @patch(
        "app.room_camera_moderation.load_cluster"
    )
    @patch(
        "app.room_camera_moderation.route_room"
    )
    @patch(
        "app.room_camera_moderation.list_participants",
        return_value=[
            {"identity": "owner"},
            {"identity": "guest"}
        ]
    )
    @patch(
        "app.room_camera_moderation.reconcile_permissions"
    )
    def test_transition_revokes_legacy_publishers(
        self, reconcile, participants,
        route, cluster
    ):
        count = prepare_broadcast(
            self.db, self.room
        )

        self.assertEqual(count, 2)

        self.assertEqual(
            reconcile.call_count, 2
        )

        for call in reconcile.call_args_list:
            self.assertEqual(
                call.kwargs,
                {
                    "microphone_allowed": False,
                    "camera_allowed": False
                }
            )


if __name__ == "__main__":
    unittest.main()
