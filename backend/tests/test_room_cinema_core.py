import unittest

from copy import deepcopy

from app.room_cinema_core import (
    validate_video_id,
    normalize_query,
    search_parameters,
    extract_search_ids,
    duration_seconds,
    eligible_video,
    normalize_results,
    search_videos,
    validate_position,
    playback_position,
)

VID = "M7lc1UVf-VE"


def video():
    return {
        "id": VID,
        "status": {
            "embeddable": True,
            "privacyStatus": "public",
            "uploadStatus": "processed",
            "madeForKids": False,
        },
        "contentDetails": {
            "duration": "PT1H30M",
            "contentRating": {},
        },
        "snippet": {
            "title": "Example film",
            "channelTitle": "Example channel",
            "liveBroadcastContent": "none",
        },
    }


def search_item():
    return {
        "id": {
            "kind": "youtube#video",
            "videoId": VID,
        }
    }


class CinemaCoreTests(unittest.TestCase):

    def test_turkish_search(self):
        self.assertEqual(
            normalize_query("  Türkçe   film "),
            "Türkçe film",
        )

    def test_azerbaijani_search(self):
        self.assertEqual(
            normalize_query("Azərbaycan filmi"),
            "Azərbaycan filmi",
        )

    def test_invalid_search(self):
        for value in (
            None, 42, "", "a",
            "a" * 121, "film\x00",
        ):
            with self.assertRaises(ValueError):
                normalize_query(value)

    def test_video_identifier(self):
        self.assertEqual(validate_video_id(VID), VID)

        for value in (
            "invalid",
            "https://youtube.com",
            "<iframe>",
            "../secret",
            None,
        ):
            with self.assertRaises(ValueError):
                validate_video_id(value)

    def test_safe_search_parameters(self):
        params = search_parameters("Türk filmi")

        self.assertEqual(params["type"], "video")
        self.assertEqual(params["safeSearch"], "strict")
        self.assertEqual(params["videoEmbeddable"], "true")
        self.assertEqual(params["videoSyndicated"], "true")

    def test_category_search(self):
        params = search_parameters(
            "Azerbaycan",
            "music",
            "az",
        )

        self.assertEqual(params["videoCategoryId"], "10")
        self.assertEqual(params["relevanceLanguage"], "az")

    def test_invalid_category(self):
        with self.assertRaises(ValueError):
            search_parameters("Film", "unknown")

    def test_invalid_language(self):
        with self.assertRaises(ValueError):
            search_parameters("Film", language="invalid")

    def test_duplicate_video_ids(self):
        payload = {
            "items": [
                search_item(),
                search_item(),
                {"id": {"kind": "youtube#channel"}},
            ]
        }

        self.assertEqual(extract_search_ids(payload), [VID])

    def test_duration(self):
        self.assertEqual(duration_seconds("PT1H30M"), 5400)
        self.assertEqual(duration_seconds("PT4M15S"), 255)
        self.assertEqual(duration_seconds("PT20S"), 20)

    def test_invalid_duration(self):
        for value in ("PT0S", "", None, "P99DT0S"):
            with self.assertRaises(ValueError):
                duration_seconds(value)

    def test_public_embeddable_video(self):
        self.assertTrue(eligible_video(video()))

    def test_private_video_rejected(self):
        item = video()
        item["status"]["privacyStatus"] = "private"

        self.assertFalse(eligible_video(item))

    def test_embedding_restriction(self):
        item = video()
        item["status"]["embeddable"] = False

        self.assertFalse(eligible_video(item))

    def test_made_for_kids_rejected(self):
        item = video()
        item["status"]["madeForKids"] = True

        self.assertFalse(eligible_video(item))

    def test_unknown_child_status_rejected(self):
        item = video()
        del item["status"]["madeForKids"]

        self.assertFalse(eligible_video(item))

    def test_age_restricted_rejected(self):
        item = video()
        item["contentDetails"]["contentRating"] = {
            "ytRating": "ytAgeRestricted"
        }

        self.assertFalse(eligible_video(item))

    def test_live_requires_separate_support(self):
        item = video()
        item["snippet"]["liveBroadcastContent"] = "live"

        self.assertFalse(eligible_video(item))

    def test_search_result(self):
        results = normalize_results(
            [VID],
            {"items": [video()]},
        )

        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]["video_id"], VID)
        self.assertEqual(results[0]["duration_seconds"], 5400)
        self.assertEqual(results[0]["source"], "youtube")

    def test_untrusted_thumbnail_not_used(self):
        item = video()
        item["snippet"]["thumbnails"] = {
            "high": {"url": "https://evil.test"}
        }

        result = normalize_results(
            [VID], {"items": [item]}
        )[0]

        self.assertEqual(
            result["thumbnail"],
            f"https://i.ytimg.com/vi/{VID}/hqdefault.jpg",
        )

    def test_search_integration(self):
        calls = []

        def transport(endpoint, params):
            calls.append(endpoint)

            if endpoint == "search":
                return {"items": [search_item()]}

            return {"items": [deepcopy(video())]}

        results = search_videos(
            transport,
            "Kemal Sunal filmi",
        )

        self.assertEqual(calls, ["search", "videos"])
        self.assertEqual(results[0]["video_id"], VID)

    def test_empty_search(self):
        calls = []

        def transport(endpoint, params):
            calls.append(endpoint)
            return {"items": []}

        self.assertEqual(search_videos(transport, "Film"), [])
        self.assertEqual(calls, ["search"])

    def test_playing_position(self):
        self.assertEqual(
            playback_position(20, 100, 115, True), 35
        )

    def test_paused_position(self):
        self.assertEqual(
            playback_position(20, 100, 115, False), 20
        )

    def test_clock_skew(self):
        self.assertEqual(
            playback_position(20, 100, 90, True), 20
        )

    def test_position_limit(self):
        self.assertEqual(
            playback_position(86399, 100, 110, True),
            86400,
        )

    def test_invalid_positions(self):
        for value in (
            -1, 86401, float("nan"),
            float("inf"), True, "10", None,
            10 ** 500,
        ):
            with self.assertRaises(ValueError):
                validate_position(value)

    def test_invalid_playback_state(self):
        with self.assertRaises(ValueError):
            playback_position(0, 100, 110, "true")


if __name__ == "__main__":
    unittest.main()
