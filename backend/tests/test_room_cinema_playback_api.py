import unittest

from types import SimpleNamespace
from unittest.mock import Mock, AsyncMock, patch

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app import room_cinema_api as api
from app import room_cinema_playback_api as playback
from app import room_cinema_video as video


VIDEO = "abcdefghijk"
EPOCH = "cinema-test-epoch-001"


class CinemaPlaybackAPITests(unittest.TestCase):

    def setUp(self):
        self.db = Mock()
        self.user = SimpleNamespace(id="owner-user")

        app = FastAPI()

        self.on_change = AsyncMock()

        app.include_router(
            api.register_auth(
                lambda: self.user,
                on_playback_changed=self.on_change,
            )
        )

        app.dependency_overrides[api.get_db] = (
            lambda: self.db
        )

        self.client = TestClient(app)
        self.addCleanup(self.client.close)

        self.path = (
            "/v1/rooms/test-room/cinema/playback"
        )

        for name, value in (
            ("enabled", True),
            ("require_epoch", EPOCH),
            ("enforce_limit", None),
            ("require_controller",
             SimpleNamespace(id="canonical-room")),
            ("authorize_playback", (
                SimpleNamespace(id="canonical-room"),
                ("controller-stamp",),
            )),
            ("verify_video_for_user",
             {"duration_seconds": 300}),
            ("read_playback",
             {"room_id": "canonical-room", "revision": 0}),
            ("apply_playback",
             {"room_id": "canonical-room", "revision": 1}),
        ):
            p = patch.object(
                playback, name, return_value=value
            )

            setattr(self, name, p.start())
            self.addCleanup(p.stop)

    def command(self, action="load", **fields):
        payload = {
            "action": action,
            "expected_epoch": EPOCH,
            "expected_revision": 0,
        }

        if action == "load":
            payload["video_id"] = VIDEO

        payload.update(fields)

        return self.client.post(
            self.path, json=payload
        )

    def test_read(self):
        result = self.client.get(self.path)

        self.assertEqual(result.status_code, 200)
        self.assertIn(
            "no-store",
            result.headers["Cache-Control"],
        )
        self.db.commit.assert_not_called()

    def test_disabled(self):
        self.enabled.return_value = False

        self.assertEqual(
            self.command().status_code, 404
        )

        self.apply_playback.assert_not_called()

    def test_load_verified_and_committed(self):
        result = self.command()

        self.assertEqual(result.status_code, 200)

        self.verify_video_for_user.assert_called_once_with(
            "owner-user", VIDEO
        )

        self.assertEqual(
            self.require_controller.call_count, 1
        )

        self.db.rollback.assert_called_once()
        self.db.commit.assert_called_once()

    def test_unauthorized_load_no_upstream(self):
        self.authorize_playback.side_effect = (
            HTTPException(403, "denied")
        )

        self.assertEqual(
            self.command().status_code, 403
        )

        self.verify_video_for_user.assert_not_called()
        self.apply_playback.assert_not_called()
        self.db.commit.assert_not_called()

    def test_revoked_after_verification(self):
        self.apply_playback.side_effect = (
            HTTPException(403, "denied")
        )

        self.assertEqual(
            self.command().status_code, 403
        )

        self.db.commit.assert_not_called()

    def test_ineligible_no_mutation(self):
        self.verify_video_for_user.side_effect = (
            ValueError("cinema_video_ineligible")
        )

        self.assertEqual(
            self.command().status_code, 422
        )

        self.apply_playback.assert_not_called()
        self.db.commit.assert_not_called()

    def test_stale_revision(self):
        self.apply_playback.side_effect = (
            ValueError("cinema_stale_revision")
        )

        self.assertEqual(
            self.command("play").status_code, 409
        )

        self.db.commit.assert_not_called()

    def test_stale_epoch_no_upstream(self):
        self.require_epoch.return_value = (
            "another-valid-epoch"
        )

        self.assertEqual(
            self.command().status_code, 409
        )

        self.verify_video_for_user.assert_not_called()

    def test_invalid_payload(self):
        for fields in (
            {"user_id": "another-user"},
            {"expected_revision": True},
            {"expected_revision": "0"},
            {"video_id": "https://example.com"},
            {"position": 10},
        ):
            with self.subTest(fields=fields):
                self.assertEqual(
                    self.command(**fields).status_code,
                    422,
                )

        self.apply_playback.assert_not_called()

    def test_invalid_seek(self):
        for position in (True, -1, 86401, "100"):
            with self.subTest(position=position):
                self.assertEqual(
                    self.command(
                        "seek", position=position
                    ).status_code,
                    422,
                )

    def test_valid_seek_without_upstream(self):
        self.assertEqual(
            self.command(
                "seek", position=100
            ).status_code,
            200,
        )

        self.verify_video_for_user.assert_not_called()

    def test_final_authorization_failure(self):
        self.require_controller.side_effect = (
            HTTPException(403, "revoked")
        )

        self.assertEqual(
            self.command().status_code, 403
        )

        self.db.commit.assert_not_called()

    def test_rate_limit_no_mutation(self):
        self.enforce_limit.side_effect = (
            HTTPException(429, "limited")
        )

        self.assertEqual(
            self.command().status_code, 429
        )

        self.apply_playback.assert_not_called()


    def test_server_duration_forwarded(self):
        self.assertEqual(
            self.command().status_code, 200
        )

        self.assertEqual(
            self.apply_playback.call_args.kwargs[
                "duration_seconds"
            ],
            300,
        )

    def test_client_duration_rejected(self):
        self.assertEqual(
            self.command(duration_seconds=900).status_code,
            422,
        )

        self.apply_playback.assert_not_called()

    def test_seek_past_duration_rejected(self):
        self.apply_playback.side_effect = ValueError(
            "cinema_position_past_end"
        )

        self.assertEqual(
            self.command("seek", position=301).status_code,
            422,
        )

        self.db.commit.assert_not_called()


    def test_controller_stamp_forwarded(self):
        self.assertEqual(
            self.command().status_code, 200
        )

        self.assertEqual(
            self.apply_playback.call_args.kwargs[
                "expected_controller"
            ],
            ("controller-stamp",),
        )

    def test_old_controller_stamp_rejected(self):
        self.apply_playback.side_effect = ValueError(
            "cinema_stale_controller"
        )

        self.assertEqual(
            self.command().status_code, 409
        )

        self.db.commit.assert_not_called()


    def test_notification_after_commit(self):
        async def changed(room_id):
            self.db.commit.assert_called_once()
            self.assertEqual(
                room_id, "canonical-room"
            )

        self.on_change.side_effect = changed

        self.assertEqual(
            self.command().status_code, 200
        )

        self.on_change.assert_awaited_once_with(
            "canonical-room"
        )

    def test_failed_command_no_notification(self):
        self.apply_playback.side_effect = ValueError(
            "cinema_stale_revision"
        )

        self.assertEqual(
            self.command("play").status_code, 409
        )

        self.on_change.assert_not_awaited()

    def test_commit_failure_no_notification(self):
        self.db.commit.side_effect = RuntimeError(
            "Commit failed"
        )

        with self.assertRaises(RuntimeError):
            self.command()

        self.on_change.assert_not_awaited()

    def test_notification_failure_preserves_commit(self):
        self.on_change.side_effect = RuntimeError(
            "Socket unavailable"
        )

        self.assertEqual(
            self.command().status_code, 200
        )

        self.db.commit.assert_called_once()


class CinemaVideoVerificationTests(unittest.TestCase):

    def setUp(self):
        self.item = {
            "id": VIDEO,
            "status": {
                "embeddable": True,
                "privacyStatus": "public",
                "uploadStatus": "processed",
                "madeForKids": False,
            },
            "snippet": {
                "liveBroadcastContent": "none",
            },
            "contentDetails": {
                "duration": "PT5M",
            },
        }

        for name in (
            "enforce_limit",
            "AccountCinemaSearchStore",
            "YouTubeClient",
        ):
            p = patch.object(video, name)
            setattr(self, name, p.start())
            self.addCleanup(p.stop)

        self.client = self.YouTubeClient.return_value

        self.client.request.return_value = {
            "items": [self.item]
        }

    def verify(self):
        return video.verify_video_for_user(
            "owner-user", VIDEO
        )

    def test_valid_video(self):
        result = self.verify()

        self.assertEqual(
            result["duration_seconds"], 300
        )

        self.YouTubeClient.assert_called_once_with(
            self.AccountCinemaSearchStore
            .return_value.reserve_quota
        )

    def test_private_video(self):
        self.item["status"]["privacyStatus"] = "private"

        with self.assertRaises(ValueError):
            self.verify()

    def test_children_video(self):
        self.item["status"]["madeForKids"] = True

        with self.assertRaises(ValueError):
            self.verify()

    def test_live_video(self):
        self.item["snippet"]["liveBroadcastContent"] = "live"

        with self.assertRaises(ValueError):
            self.verify()

    def test_age_restricted(self):
        self.item["contentDetails"]["contentRating"] = {
            "ytRating": "ytAgeRestricted"
        }

        with self.assertRaises(ValueError):
            self.verify()

    def test_unembeddable(self):
        self.item["status"]["embeddable"] = False

        with self.assertRaises(ValueError):
            self.verify()

    def test_wrong_video_id(self):
        self.item["id"] = "ABCDEFGHIJK"

        with self.assertRaises(ValueError):
            self.verify()

    def test_duplicate_video(self):
        self.client.request.return_value = {
            "items": [self.item, self.item]
        }

        with self.assertRaises(ValueError):
            self.verify()


if __name__ == "__main__":
    unittest.main()
