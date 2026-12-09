"""LidyaChat YouTube cinema search foundation."""

import math
import re
import unicodedata

VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")

MAX_POSITION = 86400
MAX_QUERY = 120
MAX_RESULTS = 20

CATEGORIES = {
    "all": None,
    "film": "1",
    "music": "10",
    "entertainment": "24",
}

LANGUAGES = {"tr", "az"}


def validate_video_id(value):
    if (
        not isinstance(value, str)
        or not VIDEO_ID.fullmatch(value)
    ):
        raise ValueError("cinema_invalid_video")

    return value


def normalize_query(value):
    if not isinstance(value, str):
        raise ValueError("cinema_invalid_query")

    if len(value) > 500:
        raise ValueError("cinema_invalid_query")

    if any(
        unicodedata.category(c).startswith("C")
        for c in value
    ):
        raise ValueError("cinema_invalid_query")

    value = unicodedata.normalize("NFC", value)
    value = " ".join(value.split())

    if not 2 <= len(value) <= MAX_QUERY:
        raise ValueError("cinema_invalid_query")

    return value


def search_parameters(
    query,
    category="all",
    language="tr",
):
    if (
        not isinstance(category, str)
        or category not in CATEGORIES
    ):
        raise ValueError("cinema_invalid_category")

    if (
        not isinstance(language, str)
        or language not in LANGUAGES
    ):
        raise ValueError("cinema_invalid_language")

    params = {
        "part": "snippet",
        "q": normalize_query(query),
        "type": "video",
        "maxResults": MAX_RESULTS,
        "safeSearch": "strict",
        "videoEmbeddable": "true",
        "videoSyndicated": "true",
        "relevanceLanguage": language,
        "order": "relevance",
    }

    category_id = CATEGORIES[category]

    if category_id:
        params["videoCategoryId"] = category_id

    return params


def extract_search_ids(payload):
    if not isinstance(payload, dict):
        raise ValueError("cinema_invalid_response")

    items = payload.get("items")

    if not isinstance(items, list):
        raise ValueError("cinema_invalid_response")

    result = []

    for item in items[:MAX_RESULTS]:
        if not isinstance(item, dict):
            continue

        identity = item.get("id")

        if not isinstance(identity, dict):
            continue

        if identity.get("kind") != "youtube#video":
            continue

        try:
            video_id = validate_video_id(
                identity.get("videoId")
            )
        except ValueError:
            continue

        if video_id not in result:
            result.append(video_id)

    return result


def duration_seconds(value):
    if not isinstance(value, str):
        raise ValueError("cinema_invalid_duration")

    match = re.fullmatch(
        r"P(?:(\d{1,3})D)?"
        r"T(?:(\d{1,3})H)?"
        r"(?:(\d{1,3})M)?"
        r"(?:(\d{1,3})S)?",
        value,
    )

    if not match or not any(match.groups()):
        raise ValueError("cinema_invalid_duration")

    days, hours, minutes, seconds = [
        int(v or 0)
        for v in match.groups()
    ]

    total = (
        days * 86400
        + hours * 3600
        + minutes * 60
        + seconds
    )

    if not 0 < total <= MAX_POSITION:
        raise ValueError("cinema_invalid_duration")

    return total


def eligible_video(item):
    if not isinstance(item, dict):
        return False

    status = item.get("status")
    details = item.get("contentDetails")
    snippet = item.get("snippet")

    if not all(
        isinstance(v, dict)
        for v in (status, details, snippet)
    ):
        return False

    if (
        status.get("embeddable") is not True
        or status.get("privacyStatus") != "public"
        or status.get("uploadStatus") != "processed"
        or status.get("madeForKids") is not False
    ):
        return False

    ratings = details.get("contentRating", {})

    if not isinstance(ratings, dict):
        return False

    if ratings.get("ytRating") == "ytAgeRestricted":
        return False

    # V1A supports on-demand videos.
    # Live streams require separate synchronization.

    if snippet.get("liveBroadcastContent") != "none":
        return False

    try:
        validate_video_id(item.get("id"))
        duration_seconds(details.get("duration"))
    except ValueError:
        return False

    return True


def normalize_results(ids, payload):
    if not isinstance(payload, dict):
        raise ValueError("cinema_invalid_response")

    items = payload.get("items")

    if not isinstance(items, list):
        raise ValueError("cinema_invalid_response")

    indexed = {}

    for item in items[:MAX_RESULTS]:
        if eligible_video(item):
            indexed[item["id"]] = item

    results = []

    for video_id in ids:
        validate_video_id(video_id)

        item = indexed.get(video_id)

        if item is None:
            continue

        snippet = item["snippet"]
        details = item["contentDetails"]

        title = snippet.get("title")
        channel = snippet.get("channelTitle")

        if (
            not isinstance(title, str)
            or not isinstance(channel, str)
            or not title.strip()
        ):
            continue

        results.append({
            "video_id": video_id,
            "title": title[:500],
            "channel": channel[:250],
            "duration_seconds": duration_seconds(
                details["duration"]
            ),
            "thumbnail": (
                "https://i.ytimg.com/vi/"
                + video_id
                + "/hqdefault.jpg"
            ),
            "source": "youtube",
        })

    return results


def search_videos(
    transport,
    query,
    category="all",
    language="tr",
):
    params = search_parameters(
        query,
        category,
        language,
    )

    found = transport("search", params)
    ids = extract_search_ids(found)

    if not ids:
        return []

    details = transport("videos", {
        "part": "snippet,status,contentDetails",
        "id": ",".join(ids),
    })

    return normalize_results(ids, details)


def validate_position(value):
    if (
        isinstance(value, bool)
        or not isinstance(value, (int, float))
        or not 0 <= value <= MAX_POSITION
        or not math.isfinite(value)
    ):
        raise ValueError("cinema_invalid_position")

    return float(value)


def playback_position(
    position,
    updated_at,
    server_now,
    playing,
):
    position = validate_position(position)

    for stamp in (updated_at, server_now):
        if (
            isinstance(stamp, bool)
            or not isinstance(stamp, (int, float))
            or not 0 <= stamp <= 1e12
            or not math.isfinite(stamp)
        ):
            raise ValueError("cinema_invalid_time")

    if type(playing) is not bool:
        raise ValueError("cinema_invalid_state")

    elapsed = (
        max(0, server_now - updated_at)
        if playing else 0
    )

    return min(MAX_POSITION, position + elapsed)
