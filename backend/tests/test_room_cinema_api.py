import os
import unittest

from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app import room_cinema_api as api
from app.room_cinema_youtube import CinemaYouTubeError


class CinemaAPITests(unittest.TestCase):

    def setUp(self):
        self.db = Mock()
        self.user = SimpleNamespace(
            id="authenticated-user",
        )
        self.room = SimpleNamespace(
            id="canonical-room",
        )

        app = FastAPI()

        def authenticated():
            return self.user

        app.include_router(
            api.register_auth(authenticated)
        )

        app.dependency_overrides[api.get_db] = (
            lambda: self.db
        )

        self.client = TestClient(app)
        self.addCleanup(self.client.close)

        for name, value in (
            ("enabled", True),
            ("youtube_configured", True),
            ("require_room", self.room),
            ("search_for_user", []),
        ):
            p = patch.object(
                api,
                name,
                return_value=value,
            )
            setattr(self, name, p.start())
            self.addCleanup(p.stop)

        self.path = "/v1/rooms/public-room/cinema"

    def test_disabled_state(self):
        self.enabled.return_value = False

        result = self.client.get(self.path)

        self.assertEqual(result.status_code, 200)
        self.assertFalse(result.json()["enabled"])
        self.assertFalse(result.json()["search_available"])
        self.require_room.assert_not_called()

    def test_enabled_state(self):
        result = self.client.get(self.path)

        self.assertEqual(result.status_code, 200)
        self.assertTrue(result.json()["enabled"])
        self.assertEqual(
            result.json()["room_id"],
            "canonical-room",
        )
        self.assertIn(
            "no-store",
            result.headers["Cache-Control"],
        )

    def test_disabled_search(self):
        self.require_room.side_effect = HTTPException(
            404,
            "room_cinema_disabled",
        )

        result = self.client.post(
            self.path + "/search",
            json={"query": "music"},
        )

        self.assertEqual(result.status_code, 404)
        self.search_for_user.assert_not_called()

    def test_room_permission_denied(self):
        self.require_room.side_effect = HTTPException(
            403,
            "cinema_live_member_required",
        )

        result = self.client.post(
            self.path + "/search",
            json={"query": "music"},
        )

        self.assertEqual(result.status_code, 403)
        self.search_for_user.assert_not_called()

    def test_missing_api_key(self):
        self.youtube_configured.return_value = False

        result = self.client.post(
            self.path + "/search",
            json={"query": "music"},
        )

        self.assertEqual(result.status_code, 503)
        self.search_for_user.assert_not_called()

    def test_authenticated_actor_only(self):
        result = self.client.post(
            self.path + "/search",
            json={
                "query": "music",
                "category": "music",
                "language": "az",
            },
        )

        self.assertEqual(result.status_code, 200)

        self.search_for_user.assert_called_once_with(
            "authenticated-user",
            "music",
            "music",
            "az",
        )

        self.assertEqual(
            result.json()["room_id"],
            "canonical-room",
        )

        self.assertEqual(
            self.require_room.call_count,
            2,
        )

        self.db.rollback.assert_called_once()

        self.assertIn(
            "no-store",
            result.headers["Cache-Control"],
        )

    def test_client_user_id_rejected(self):
        result = self.client.post(
            self.path + "/search",
            json={
                "query": "music",
                "user_id": "another-account",
            },
        )

        self.assertEqual(result.status_code, 422)
        self.search_for_user.assert_not_called()

    def test_invalid_category_rejected(self):
        result = self.client.post(
            self.path + "/search",
            json={
                "query": "music",
                "category": "invalid",
            },
        )

        self.assertEqual(result.status_code, 422)
        self.search_for_user.assert_not_called()

    def test_invalid_language_rejected(self):
        result = self.client.post(
            self.path + "/search",
            json={
                "query": "music",
                "language": "invalid",
            },
        )

        self.assertEqual(result.status_code, 422)
        self.search_for_user.assert_not_called()

    def test_invalid_query_type(self):
        result = self.client.post(
            self.path + "/search",
            json={"query": 12345},
        )

        self.assertEqual(result.status_code, 422)
        self.search_for_user.assert_not_called()

    def test_quota_error(self):
        self.search_for_user.side_effect = (
            CinemaYouTubeError(
                "cinema_quota_exhausted"
            )
        )

        result = self.client.post(
            self.path + "/search",
            json={"query": "music"},
        )

        self.assertEqual(result.status_code, 429)

    def test_pending_search(self):
        self.search_for_user.side_effect = (
            CinemaYouTubeError(
                "cinema_search_in_progress"
            )
        )

        result = self.client.post(
            self.path + "/search",
            json={"query": "music"},
        )

        self.assertEqual(result.status_code, 409)
        self.assertEqual(
            result.headers["Retry-After"],
            "2",
        )

    def test_user_rate_limit_preserved(self):
        self.search_for_user.side_effect = HTTPException(
            429,
            "rate limited",
            headers={"Retry-After": "30"},
        )

        result = self.client.post(
            self.path + "/search",
            json={"query": "music"},
        )

        self.assertEqual(result.status_code, 429)
        self.assertEqual(
            result.headers["Retry-After"],
            "30",
        )

    def test_upstream_error_sanitized(self):
        self.search_for_user.side_effect = (
            CinemaYouTubeError(
                "private upstream diagnostic"
            )
        )

        result = self.client.post(
            self.path + "/search",
            json={"query": "music"},
        )

        self.assertEqual(result.status_code, 503)
        self.assertNotIn(
            "private upstream",
            result.text,
        )

    def test_membership_rechecked_after_search(self):
        self.require_room.side_effect = [
            self.room,
            HTTPException(
                403,
                "membership revoked",
            ),
        ]

        self.search_for_user.return_value = [
            {"video_id": "abcdefghijk"}
        ]

        result = self.client.post(
            self.path + "/search",
            json={"query": "music"},
        )

        self.assertEqual(result.status_code, 403)
        self.assertNotIn(
            "abcdefghijk",
            result.text,
        )


    def test_shared_viewer_search_denied_before_quota(self):
        from app import room_cinema_dj as dj

        with patch.dict(os.environ,{
            "ROOM_CINEMA_ENABLED":"true",
            "ROOM_CINEMA_ROOM_MODE_ENABLED":"true",
        }), patch.object(
            dj,"require_controller",
            side_effect=HTTPException(
                403,"cinema_controller_required"
            )
        ):
            result = self.client.post(
                self.path+"/search",
                json={"query":"music"},
            )

        self.assertEqual(result.status_code,403)
        self.search_for_user.assert_not_called()

    def test_shared_search_rechecks_moderator(self):
        from app import room_cinema_dj as dj

        self.search_for_user.return_value = [
            {"video_id":"abcdefghijk"}
        ]

        with patch.dict(os.environ,{
            "ROOM_CINEMA_ENABLED":"true",
            "ROOM_CINEMA_ROOM_MODE_ENABLED":"true",
        }), patch.object(
            dj,"require_controller",
            side_effect=[
                self.room,
                HTTPException(
                    403,"cinema_controller_required"
                ),
            ]
        ):
            result = self.client.post(
                self.path+"/search",
                json={"query":"music"},
            )

        self.assertEqual(result.status_code,403)
        self.assertNotIn(
            "abcdefghijk",result.text
        )


class CinemaFeatureFlagTests(unittest.TestCase):

    def test_disabled_by_default(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertFalse(api.enabled())
            self.assertFalse(api.youtube_configured())

    def test_explicit_activation(self):
        with patch.dict(os.environ, {
            "ROOM_CINEMA_ENABLED": "true",
        }):
            self.assertTrue(api.enabled())

    def test_invalid_activation_rejected(self):
        with patch.dict(os.environ, {
            "ROOM_CINEMA_ENABLED": "invalid",
        }):
            self.assertFalse(api.enabled())

    def test_valid_api_key_configuration(self):
        with patch.dict(os.environ, {
            "YOUTUBE_DATA_API_KEY": "A" * 39,
        }):
            self.assertTrue(api.youtube_configured())

    def test_invalid_api_key_configuration(self):
        with patch.dict(os.environ, {
            "YOUTUBE_DATA_API_KEY": "invalid",
        }):
            self.assertFalse(api.youtube_configured())


if __name__ == "__main__":
    unittest.main()
