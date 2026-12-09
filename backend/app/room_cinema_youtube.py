"""Restricted server-side YouTube Data API transport."""

import json
import os
import re

from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import (
    Request,
    build_opener,
    HTTPRedirectHandler,
    ProxyHandler,
)

from .room_cinema_core import search_videos


BASE_URL = "https://www.googleapis.com/youtube/v3/"
MAX_RESPONSE = 2 * 1024 * 1024

ALLOWED_PARAMETERS = {
    "search": {
        "part", "q", "type", "maxResults",
        "safeSearch", "videoEmbeddable",
        "videoSyndicated", "relevanceLanguage",
        "order", "videoCategoryId",
    },
    "videos": {
        "part", "id",
    },
}


class CinemaYouTubeError(RuntimeError):
    pass


class NoRedirect(HTTPRedirectHandler):

    def redirect_request(self, *args, **kwargs):
        return None


class YouTubeClient:

    def __init__(
        self,
        reserve_quota,
        *,
        api_key=None,
        opener=None,
    ):
        if not callable(reserve_quota):
            raise CinemaYouTubeError(
                "cinema_quota_control_required"
            )

        key = (
            os.getenv("YOUTUBE_DATA_API_KEY", "")
            if api_key is None
            else api_key
        )

        if (
            not isinstance(key, str)
            or not re.fullmatch(
                r"[A-Za-z0-9_-]{20,128}",
                key,
            )
        ):
            raise CinemaYouTubeError(
                "cinema_youtube_not_configured"
            )

        self._key = key
        self._reserve_quota = reserve_quota

        self._opener = opener or build_opener(
            ProxyHandler({}),
            NoRedirect(),
        )

    def request(self, endpoint, params):
        allowed = ALLOWED_PARAMETERS.get(endpoint)

        if (
            allowed is None
            or not isinstance(params, dict)
            or not set(params).issubset(allowed)
        ):
            raise CinemaYouTubeError(
                "cinema_invalid_endpoint"
            )

        # Reserve quota before every external call.
        # Reservations are not refunded on failures.

        if self._reserve_quota(endpoint) is not True:
            raise CinemaYouTubeError(
                "cinema_quota_exhausted"
            )

        url = (
            BASE_URL
            + endpoint
            + "?"
            + urlencode(params)
        )

        request = Request(
            url,
            method="GET",
            headers={
                "Accept": "application/json",
                "X-Goog-Api-Key": self._key,
                "User-Agent": "LidyaChat-Cinema/1.0",
            },
        )

        try:
            with self._opener.open(
                request,
                timeout=8,
            ) as response:

                if response.status != 200:
                    raise CinemaYouTubeError(
                        "cinema_youtube_unavailable"
                    )

                data = response.read(
                    MAX_RESPONSE + 1
                )

        except HTTPError as exc:
            code = exc.code

            exc.close()

            if code == 429:
                error = "cinema_youtube_rate_limited"

            elif code in (401, 403):
                error = "cinema_youtube_access_denied"

            else:
                error = "cinema_youtube_unavailable"

            raise CinemaYouTubeError(error) from None

        except (URLError, OSError, TimeoutError):
            raise CinemaYouTubeError(
                "cinema_youtube_unavailable"
            ) from None

        if len(data) > MAX_RESPONSE:
            raise CinemaYouTubeError(
                "cinema_response_too_large"
            )

        try:
            payload = json.loads(data)

        except (ValueError, UnicodeError, RecursionError):
            raise CinemaYouTubeError(
                "cinema_invalid_response"
            ) from None

        if (
            not isinstance(payload, dict)
            or "error" in payload
            or not isinstance(
                payload.get("items"),
                list,
            )
        ):
            raise CinemaYouTubeError(
                "cinema_invalid_response"
            )

        return payload

    def search(
        self,
        query,
        category="all",
        language="tr",
    ):
        return search_videos(
            self.request,
            query,
            category,
            language,
        )
