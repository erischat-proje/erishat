import unittest

from types import SimpleNamespace
from unittest.mock import patch

from app import reviewer_access as reviewer


PLAY_PASSWORD = "play_test_" + "a" * 30
YOUTUBE_PASSWORD = "youtube_test_" + "b" * 30


class YouTubeReviewerTests(unittest.TestCase):

    def setUp(self):
        self.config = SimpleNamespace(
            play_reviewer_enabled=True,
            play_reviewer_username="play-reviewer",
            play_reviewer_password=PLAY_PASSWORD,
            youtube_reviewer_enabled=True,
            youtube_reviewer_username="lidyachat-youtube-review",
            youtube_reviewer_password=YOUTUBE_PASSWORD,
        )

        self.patcher = patch.object(
            reviewer,
            "settings",
            self.config,
        )

        self.patcher.start()
        self.addCleanup(self.patcher.stop)

    def test_existing_play_credentials(self):
        self.assertEqual(
            reviewer.matched_username(
                "play-reviewer",
                PLAY_PASSWORD,
            ),
            "play-reviewer",
        )

    def test_youtube_credentials(self):
        self.assertEqual(
            reviewer.matched_username(
                "lidyachat-youtube-review",
                YOUTUBE_PASSWORD,
            ),
            "lidyachat-youtube-review",
        )

    def test_wrong_password(self):
        self.assertIsNone(
            reviewer.matched_username(
                "lidyachat-youtube-review",
                "wrong-password",
            )
        )

    def test_cross_account_password(self):
        self.assertIsNone(
            reviewer.matched_username(
                "lidyachat-youtube-review",
                PLAY_PASSWORD,
            )
        )

        self.assertIsNone(
            reviewer.matched_username(
                "play-reviewer",
                YOUTUBE_PASSWORD,
            )
        )

    def test_disabled_youtube(self):
        self.config.youtube_reviewer_enabled = False

        self.assertFalse(reviewer.youtube_enabled())

        self.assertIsNone(
            reviewer.matched_username(
                "lidyachat-youtube-review",
                YOUTUBE_PASSWORD,
            )
        )

        self.assertTrue(reviewer.enabled())

    def test_play_disabled_youtube_enabled(self):
        self.config.play_reviewer_enabled = False

        self.assertTrue(reviewer.enabled())

        self.assertIsNone(
            reviewer.matched_username(
                "play-reviewer",
                PLAY_PASSWORD,
            )
        )

    def test_both_disabled(self):
        self.config.play_reviewer_enabled = False
        self.config.youtube_reviewer_enabled = False

        self.assertFalse(reviewer.enabled())

    def test_duplicate_username_rejected(self):
        self.config.youtube_reviewer_username = \
            "play-reviewer"

        self.assertFalse(reviewer.youtube_enabled())

        self.assertTrue(reviewer.play_enabled())

    def test_duplicate_case_variant_rejected(self):
        self.config.youtube_reviewer_username = \
            "PLAY-REVIEWER"

        self.assertFalse(reviewer.youtube_enabled())

    def test_short_password_rejected(self):
        self.config.youtube_reviewer_password = \
            "short"

        self.assertFalse(reviewer.youtube_enabled())

    def test_empty_username_rejected(self):
        self.config.youtube_reviewer_username = " "

        self.assertFalse(reviewer.youtube_enabled())

    def test_unknown_username_rejected(self):
        self.assertIsNone(
            reviewer.matched_username(
                "unknown",
                YOUTUBE_PASSWORD,
            )
        )

    def test_config_does_not_expose_credentials(self):
        self.assertEqual(
            reviewer.reviewer_config(),
            {"enabled": True},
        )


if __name__ == "__main__":
    unittest.main()
