"""Public social media moderation adapter."""

import base64
import json
import os
import time
from threading import BoundedSemaphore

MAX_IMAGE = 4 * 1024 * 1024
MAX_RESPONSE = 64 * 1024
MODEL = "omni-moderation-latest"
ENDPOINT = "https://api.openai.com/v1/moderations"

_slots = BoundedSemaphore(2)
_media_slots = BoundedSemaphore(2)


class ScanUnavailable(Exception):
    pass


def enabled():
    return os.getenv(
        "LIDYA_SOCIAL_SAFETY_ENABLED", "0"
    ) == "1"


def parse_result(payload):

    if not isinstance(payload, dict):
        raise ScanUnavailable()

    results = payload.get("results")

    if not isinstance(results, list) or len(results) != 1:
        raise ScanUnavailable()

    result = results[0]

    if not isinstance(result, dict):
        raise ScanUnavailable()

    categories = result.get("categories")

    if not isinstance(categories, dict):
        raise ScanUnavailable()

    value = categories.get("sexual")

    if type(value) is not bool:
        raise ScanUnavailable()

    return value


def send_request(key, payload):

    import requests

    started = time.monotonic()

    with requests.Session() as session:

        session.trust_env = False

        with session.post(
            ENDPOINT,
            json=payload,
            headers={
                "Authorization": "Bearer " + key
            },
            timeout=(4, 12),
            allow_redirects=False,
            stream=True,
        ) as response:

            if response.status_code != 200:
                raise ScanUnavailable()

            data = bytearray()

            for chunk in response.iter_content(4096):

                if time.monotonic() - started > 20:
                    raise ScanUnavailable()

                if len(data) + len(chunk) > MAX_RESPONSE:
                    raise ScanUnavailable()

                data.extend(chunk)

            return json.loads(data)


def scan_image(data, mime, transport=None):

    if mime not in {
        "image/jpeg", "image/png", "image/webp"
    }:
        raise ScanUnavailable()

    if not isinstance(data, bytes):
        raise ScanUnavailable()

    if not data or len(data) > MAX_IMAGE:
        raise ScanUnavailable()

    key = os.getenv("OPENAI_API_KEY", "").strip()

    if not key:
        raise ScanUnavailable()

    if not _slots.acquire(blocking=False):
        raise ScanUnavailable()

    try:

        encoded = base64.b64encode(data).decode("ascii")

        payload = {
            "model": MODEL,
            "input": [{
                "type": "image_url",
                "image_url": {
                    "url": "data:" + mime + ";base64," + encoded
                }
            }]
        }

        sender = transport or send_request

        return parse_result(sender(key, payload))

    except Exception:
        raise ScanUnavailable() from None

    finally:
        _slots.release()


def scan_media(data, mime, transport=None):

    if not _media_slots.acquire(blocking=False):
        raise ScanUnavailable()

    try:
        return _scan_media(data, mime, transport)
    finally:
        _media_slots.release()


def _scan_media(data, mime, transport=None):

    from .social_safety_media import prepare_frames

    frames = prepare_frames(data, mime)

    if not frames or len(frames) > 7:
        raise ScanUnavailable()

    for frame in frames:

        if scan_image(
            frame, "image/jpeg", transport
        ):
            return True

    return False


def require_public_media(data, mime, public=True):

    if not public or data is None or not enabled():
        return

    from fastapi import HTTPException

    try:
        blocked = scan_media(data, mime)
    except ScanUnavailable:
        raise HTTPException(
            503,
            "Medya guvenlik kontrolu gecici olarak kullanilamiyor."
        ) from None

    if blocked:
        raise HTTPException(
            422,
            "Medya icerik guvenligi kontrolunden gecemedi."
        )
