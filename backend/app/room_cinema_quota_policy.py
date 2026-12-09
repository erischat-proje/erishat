"""Server-controlled YouTube Cinema quota policy."""

import os
import re

DEFAULT_DAILY_LIMITS = {
    "search": 80,
    "videos": 1000,
}

QUOTA_ENV_KEYS = {
    "search": "ROOM_CINEMA_YOUTUBE_SEARCH_DAILY_LIMIT",
    "videos": "ROOM_CINEMA_YOUTUBE_VIDEOS_DAILY_LIMIT",
}

MAX_CONFIGURED_LIMIT = 1_000_000


def load_daily_limits(environ=None):
    env = os.environ if environ is None else environ
    limits = {}

    for endpoint, default in DEFAULT_DAILY_LIMITS.items():
        key = QUOTA_ENV_KEYS[endpoint]
        raw = env.get(key)

        if raw is None:
            limits[endpoint] = default
            continue

        if (
            not isinstance(raw, str)
            or not re.fullmatch(r"[0-9]{1,7}", raw)
        ):
            raise ValueError(
                f"Invalid Cinema quota configuration: {key}"
            )

        value = int(raw)

        if not 1 <= value <= MAX_CONFIGURED_LIMIT:
            raise ValueError(
                f"Cinema quota out of range: {key}"
            )

        limits[endpoint] = value

    return limits
