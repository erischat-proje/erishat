"""Server-verified YouTube playback eligibility."""

from .room_cinema_access import (
    AccountCinemaSearchStore,
    account_actor,
)

from .room_cinema_core import (
    validate_video_id,
    eligible_video,
    duration_seconds,
)

from .room_cinema_youtube import YouTubeClient
from .security_limits import enforce_limit


def verify_video_for_user(user_id, video_id):
    video_id = validate_video_id(video_id)
    actor = account_actor(user_id)

    enforce_limit(
        actor,
        "cinema_video_verify_minute",
        6,
        60,
    )

    enforce_limit(
        actor,
        "cinema_video_verify_daily",
        60,
        86400,
    )

    store = AccountCinemaSearchStore(user_id)

    client = YouTubeClient(
        store.reserve_quota
    )

    payload = client.request(
        "videos",
        {
            "part": "snippet,status,contentDetails",
            "id": video_id,
        },
    )

    matches = [
        item for item in payload["items"]
        if isinstance(item, dict)
        and item.get("id") == video_id
    ]

    if len(matches) != 1:
        raise ValueError(
            "cinema_video_unavailable"
        )

    item = matches[0]

    if not eligible_video(item):
        raise ValueError(
            "cinema_video_ineligible"
        )

    return {
        "video_id": video_id,
        "duration_seconds": duration_seconds(
            item["contentDetails"]["duration"]
        ),
    }
