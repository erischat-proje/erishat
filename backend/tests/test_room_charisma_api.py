import unittest

from pydantic import ValidationError

from app.room_charisma_api import (
    StartRequest,
    StopRequest,
    PermissionRequest,
    register_auth,
)


class RoomCharismaAPITests(unittest.TestCase):

    def test_duration_strict_integer(self):
        self.assertEqual(
            StartRequest(
                duration_minutes=60
            ).duration_minutes,
            60,
        )

        for value in (True, "60", 60.0):
            with self.assertRaises(
                ValidationError
            ):
                StartRequest(
                    duration_minutes=value
                )

    def test_permission_strict_boolean(self):
        self.assertTrue(
            PermissionRequest(enabled=True).enabled
        )

        for value in (1, "true", "yes"):
            with self.assertRaises(
                ValidationError
            ):
                PermissionRequest(
                    enabled=value
                )

    def test_reject_client_score_mutation(self):
        with self.assertRaises(
            ValidationError
        ):
            StartRequest(
                duration_minutes=60,
                points=100000,
            )

        with self.assertRaises(
            ValidationError
        ):
            StopRequest(
                round_id="a" * 32,
                user_id="other",
            )

    def test_reject_invalid_round_id(self):
        for value in ("", "x", "a" * 65):
            with self.assertRaises(
                ValidationError
            ):
                StopRequest(
                    round_id=value
                )

    def test_no_ranking_or_score_write_routes(self):
        def auth():
            return None

        router = register_auth(auth)

        routes = {
            (route.path, method)
            for route in router.routes
            for method in route.methods
        }

        expected = {
            (
                "/v1/rooms/{room_id}/charisma",
                "GET",
            ),
            (
                "/v1/rooms/{room_id}/charisma/start",
                "POST",
            ),
            (
                "/v1/rooms/{room_id}/charisma/stop",
                "POST",
            ),
            (
                "/v1/rooms/{room_id}/charisma/permissions",
                "GET",
                 ),
            (
                "/v1/rooms/{room_id}/charisma/permissions/{target_id}",
                "PUT",
            ),
        }

        self.assertEqual(routes, expected)
