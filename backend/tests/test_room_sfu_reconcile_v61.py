import unittest

from unittest.mock import patch

from app import room_sfu_reconcile as reconcile
from app import room_sfu_control as control
from app import room_sfu_policy as policy


class ReconcileTests(unittest.TestCase):

    def setUp(self):

        self.env = {
            "LIDYA_VOICE_RECONCILE_ENABLED": "true",
            "LIDYA_VOICE_LIFECYCLE_ENABLED": "true",
            "LIDYA_VOICE_PILOT_ROOMS": "room-1"
        }

    def action(
        self, eligible=True,
        seated=True, muted=False,
        publishing=True, tracks=None,
        mic_enabled=True
    ):

        return reconcile.required_action(
            eligible=eligible,
            seated=seated,
            muted=muted,
            participant={
                "permission": {
                    "canPublish": publishing
                },
                "tracks": tracks or []
            },
            mic_enabled=mic_enabled
        )

    def test_default_disabled(self):

        self.assertEqual(
            reconcile.configured_rooms({}),
            ()
        )

    def test_pilot_scope(self):

        self.assertEqual(
            reconcile.configured_rooms(
                self.env
            ),
            ("room-1",)
        )

        self.assertFalse(
            reconcile.reconciliation_configured(
                "room-2", self.env
            )
        )

    def test_maximum_scope(self):

        self.env[
            "LIDYA_VOICE_PILOT_ROOMS"
        ] = "a,b,c,d,e,f"

        self.assertEqual(
            reconcile.configured_rooms(
                self.env
            ),
            ()
        )

    def test_cleanup_after_pilot_disable(self):

        self.env[
            "LIDYA_VOICE_PILOT_ENABLED"
        ] = "false"

        self.assertEqual(
            reconcile.configured_rooms(
                self.env
            ),
            ("room-1",)
        )

    def test_ineligible_removed(self):

        self.assertEqual(
            self.action(eligible=False),
            "remove"
        )

    def test_unseated_revoked(self):

        self.assertEqual(
            self.action(seated=False),
            "revoke"
        )

    def test_muted_revoked(self):

        self.assertEqual(
            self.action(muted=True),
            "revoke"
        )

    def test_emergency_mic_disable(self):

        self.assertEqual(
            self.action(mic_enabled=False),
            "revoke"
        )

    def test_listener_preserved(self):

        self.assertEqual(
            self.action(
                seated=False,
                publishing=False
            ),
            "none"
        )

    def test_stale_track_revoked(self):

        self.assertEqual(
            self.action(
                seated=False,
                publishing=False,
                tracks=[{"sid": "old-track"}]
            ),
            "revoke"
        )

    def test_no_automatic_grant(self):

        self.assertEqual(
            self.action(publishing=False),
            "none"
        )

    @patch.object(
        policy, "disconnect_participant"
    )
    @patch.object(
        policy, "revoke_microphone"
    )
    def test_targeted_actions(
        self, revoke, remove
    ):

        reconcile.apply_action(
            "node", "room-1",
            "user-1", "remove"
        )

        remove.assert_called_once_with(
            "node", "room-1", "user-1"
        )

        revoke.assert_not_called()

        reconcile.apply_action(
            "node", "room-1",
            "user-2", "revoke"
        )

        revoke.assert_called_once_with(
            "node", "room-1", "user-2"
        )

    @patch.object(
        control, "list_participants"
    )
    @patch.object(
        reconcile, "reconcile_participant"
    )
    def test_failure_isolation(
        self, check, participants
    ):

        participants.return_value = [
            {"identity": "user-1"},
            {"identity": "user-2"}
        ]

        check.side_effect = [
            control.SFUControlError(),
            "revoked"
        ]

        result = reconcile.scan_room(
            "node", "room-1"
        )

        self.assertEqual(
            result,
            {
                "checked": 2,
                "revoked": 1,
                "removed": 0,
                "errors": 1
            }
        )

    @patch.object(
        control, "list_participants"
    )
    def test_empty_room(self, participants):

        participants.side_effect = (
            control.SFUParticipantMissing()
        )

        result = reconcile.scan_room(
            "node", "room-1"
        )

        self.assertEqual(
            result["errors"], 0
        )

        self.assertEqual(
            result["checked"], 0
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
