import unittest

from types import SimpleNamespace

from app.room_camera_policy import (
    MAX_CAMERAS,
    MAX_GUESTS,
    HOST_SLOT,
    layout_size,
    next_guest_slot,
    can_manage,
    camera_allowed,
    require_camera_access,
    CameraDenied,
    allowed_sources
)

from app.room_camera_flags import enabled


class CameraFoundationTests(unittest.TestCase):

    def test_capacity(self):
        self.assertEqual(MAX_CAMERAS, 6)
        self.assertEqual(MAX_GUESTS, 5)
        self.assertEqual(HOST_SLOT, 0)

    def test_all_layouts(self):
        for n, expected in enumerate(
            (1, 1, 2, 4, 4, 6, 6)
        ):
            self.assertEqual(
                layout_size(n), expected
            )

    def test_invalid_layout(self):
        for value in (-1, 7, 9, True, 2.5, "6", None):
            with self.assertRaises(ValueError):
                layout_size(value)

    def test_host_slot_reserved(self):
        self.assertEqual(next_guest_slot([]), 1)
        self.assertEqual(next_guest_slot([0]), 1)

    def test_five_guests_only(self):
        occupied = [0]

        for i in range(1, 6):
            slot = next_guest_slot(occupied)

            self.assertEqual(slot, i)
            occupied.append(slot)

        self.assertIsNone(
            next_guest_slot(occupied)
        )

    def test_guest_slot_reuse(self):
        self.assertEqual(
            next_guest_slot([0, 1, 3, 4, 5]),
            2
        )

    def test_invalid_slots(self):
        for slots in (
            [6], [-1], [True],
            [1, 1], ["2"]
        ):
            with self.assertRaises(ValueError):
                next_guest_slot(slots)

    def test_owner_only_management(self):
        self.assertTrue(
            can_manage("owner", "owner")
        )

        self.assertFalse(
            can_manage("owner", "guest")
        )

        self.assertFalse(
            can_manage(None, None)
        )

    def test_explicit_consent(self):
        conditions = dict(
            feature_enabled=True,
            camera_room=True,
            eligible=True,
            live_member=True,
            slot_reserved=True,
            user_consent=True
        )

        self.assertTrue(
            camera_allowed(**conditions)
        )

        for key in conditions:
            invalid = dict(conditions)
            invalid[key] = False

            self.assertFalse(
                camera_allowed(**invalid)
            )

            with self.assertRaises(CameraDenied):
                require_camera_access(**invalid)

    def test_nonboolean_consent_denied(self):
        conditions = dict(
            feature_enabled=True,
            camera_room=True,
            eligible=True,
            live_member=True,
            slot_reserved=True,
            user_consent="true"
        )

        self.assertFalse(
            camera_allowed(**conditions)
        )

    def test_independent_media_sources(self):
        self.assertEqual(
            allowed_sources(),
            ()
        )

        self.assertEqual(
            allowed_sources(microphone=True),
            ("MICROPHONE",)
        )

        self.assertEqual(
            allowed_sources(camera=True),
            ("CAMERA",)
        )

        self.assertEqual(
            allowed_sources(
                microphone=True,
                camera=True
            ),
            ("MICROPHONE", "CAMERA")
        )

    def test_invalid_media_permission(self):
        with self.assertRaises(ValueError):
            allowed_sources(camera="true")

    def test_feature_disabled_by_default(self):
        db = SimpleNamespace(
            get_bind=lambda: SimpleNamespace(
                dialect=SimpleNamespace(
                    name="postgresql"
                )
            )
        )

        self.assertFalse(enabled(db, {}))

        self.assertFalse(
            enabled(db, {
                "ROOM_CAMERA_ENABLED": "false"
            })
        )

        self.assertTrue(
            enabled(db, {
                "ROOM_CAMERA_ENABLED": "true"
            })
        )

    def test_sqlite_activation_denied(self):
        db = SimpleNamespace(
            get_bind=lambda: SimpleNamespace(
                dialect=SimpleNamespace(
                    name="sqlite"
                )
            )
        )

        self.assertFalse(
            enabled(db, {
                "ROOM_CAMERA_ENABLED": "true"
            })
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
