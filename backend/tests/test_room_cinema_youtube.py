import io
import json
import unittest

from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit, parse_qs

from app.room_cinema_youtube import (
    YouTubeClient,
    CinemaYouTubeError,
    NoRedirect,
    MAX_RESPONSE,
)

KEY = "test_only_fake_key_1234567890"
VID = "M7lc1UVf-VE"


class Response:

    status = 200

    def __init__(self, payload):
        self.data = (
            payload
            if isinstance(payload, bytes)
            else json.dumps(payload).encode()
        )

    def read(self, limit):
        return self.data[:limit]

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class FakeOpener:

    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def open(self, request, timeout):
        self.calls.append((request, timeout))
        result = self.responses.pop(0)

        if isinstance(result, Exception):
            raise result

        return Response(result)


class YouTubeClientTests(unittest.TestCase):

    def make_client(
        self,
        responses,
        reserve=lambda endpoint: True,
    ):
        opener = FakeOpener(responses)

        client = YouTubeClient(
            reserve,
            api_key=KEY,
            opener=opener,
        )

        return client, opener

    def test_api_key_required(self):
        with self.assertRaises(CinemaYouTubeError):
            YouTubeClient(
                lambda endpoint: True,
                api_key="",
            )

    def test_quota_control_required(self):
        with self.assertRaises(CinemaYouTubeError):
            YouTubeClient(
                None,
                api_key=KEY,
            )

    def test_key_not_in_url(self):
        client, opener = self.make_client([
            {"items": []}
        ])

        client.search("Türk filmi")

        request, timeout = opener.calls[0]

        self.assertNotIn(KEY, request.full_url)

        headers = {
            k.lower(): v
            for k, v in request.header_items()
        }

        self.assertEqual(
            headers["x-goog-api-key"],
            KEY,
        )

        self.assertEqual(timeout, 8)

    def test_fixed_google_host(self):
        client, opener = self.make_client([
            {"items": []}
        ])

        client.search(
            "Film & key=malicious"
        )

        url = urlsplit(
            opener.calls[0][0].full_url
        )

        self.assertEqual(
            url.hostname,
            "www.googleapis.com",
        )

        self.assertEqual(
            url.path,
            "/youtube/v3/search",
        )

        query = parse_qs(url.query)

        self.assertNotIn("key", query)

        self.assertEqual(
            query["q"],
            ["Film & key=malicious"],
        )

    def test_unapproved_endpoint_rejected(self):
        client, opener = self.make_client([])

        with self.assertRaises(CinemaYouTubeError):
            client.request(
                "https://evil.test",
                {},
            )

        self.assertEqual(opener.calls, [])

    def test_unapproved_parameter_rejected(self):
        client, opener = self.make_client([])

        with self.assertRaises(CinemaYouTubeError):
            client.request(
                "search",
                {"key": "bad"},
            )

        self.assertEqual(opener.calls, [])

    def test_quota_exhaustion_blocks_network(self):
        client, opener = self.make_client(
            [],
            reserve=lambda endpoint: False,
        )

        with self.assertRaisesRegex(
            CinemaYouTubeError,
            "cinema_quota_exhausted",
        ):
            client.search("Film")

        self.assertEqual(opener.calls, [])

    def test_quota_reserved_for_each_endpoint(self):
        quota = []

        def reserve(endpoint):
            quota.append(endpoint)
            return True

        client, opener = self.make_client([
            {
                "items": [{
                    "id": {
                        "kind": "youtube#video",
                        "videoId": VID,
                    },
                }],
            },
            {
                "items": [{
                    "id": VID,
                    "status": {
                        "privacyStatus": "public",
                        "uploadStatus": "processed",
                        "embeddable": True,
                        "madeForKids": False,
                    },
                    "snippet": {
                        "title": "Film",
                        "channelTitle": "Channel",
                        "liveBroadcastContent": "none",
                    },
                    "contentDetails": {
                        "duration": "PT1H",
                    },
                }],
            },
        ], reserve=reserve)

        results = client.search("Film")

        self.assertEqual(
            quota,
            ["search", "videos"],
        )

        self.assertEqual(
            results[0]["video_id"],
            VID,
        )

        self.assertEqual(len(opener.calls), 2)

    def test_redirect_disabled(self):
        handler = NoRedirect()

        self.assertIsNone(
            handler.redirect_request(
                None, None, 302,
                "Found", {},
                "https://evil.test",
            )
        )

    def test_rate_limit(self):
        error = HTTPError(
            "https://www.googleapis.com/",
            429,
            "Too Many Requests",
            {},
            io.BytesIO(b"secret"),
        )

        client, _ = self.make_client([error])

        with self.assertRaisesRegex(
            CinemaYouTubeError,
            "cinema_youtube_rate_limited",
        ):
            client.search("Film")

    def test_network_error_sanitized(self):
        client, _ = self.make_client([
            URLError(KEY),
        ])

        with self.assertRaises(
            CinemaYouTubeError
        ) as error:
            client.search("Film")

        self.assertNotIn(
            KEY,
            str(error.exception),
        )

    def test_response_size_limit(self):
        client, _ = self.make_client([
            b"x" * (MAX_RESPONSE + 1),
        ])

        with self.assertRaisesRegex(
            CinemaYouTubeError,
            "cinema_response_too_large",
        ):
            client.search("Film")

    def test_invalid_json(self):
        client, _ = self.make_client([
            b"invalid json",
        ])

        with self.assertRaises(CinemaYouTubeError):
            client.search("Film")

    def test_api_error_payload(self):
        client, _ = self.make_client([
            {"error": {"message": KEY}},
        ])

        with self.assertRaises(
            CinemaYouTubeError
        ) as error:
            client.search("Film")

        self.assertNotIn(
            KEY,
            str(error.exception),
        )


if __name__ == "__main__":
    unittest.main()
