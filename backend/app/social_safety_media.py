"""Bounded media preparation for social moderation."""

import math
import time
import warnings
from io import BytesIO

from .social_safety import ScanUnavailable

MAX_PIXELS = 16_000_000
MAX_SIDE = 768
MAX_BYTES = 80 * 1024 * 1024
MAX_ANIMATION_FRAMES = 300


def jpeg_frame(image):
    from PIL import Image, ImageOps

    if image.width * image.height > MAX_PIXELS:
        raise ScanUnavailable()

    image = ImageOps.exif_transpose(image)
    image.thumbnail((MAX_SIDE, MAX_SIDE))

    rgba = image.convert("RGBA")
    background = Image.new("RGB", rgba.size, "white")
    background.paste(rgba, mask=rgba.getchannel("A"))

    out = BytesIO()

    background.save(
        out, format="JPEG", quality=85
    )

    return out.getvalue()


def image_frames(data, mime):
    from PIL import Image

    formats = {
        "image/jpeg": "JPEG",
        "image/png": "PNG",
        "image/webp": "WEBP",
        "image/gif": "GIF",
    }

    with warnings.catch_warnings():

        warnings.simplefilter(
            "error", Image.DecompressionBombWarning
        )

        with Image.open(BytesIO(data)) as image:

            if image.format != formats.get(mime):
                raise ScanUnavailable()

            if image.width * image.height > MAX_PIXELS:
                raise ScanUnavailable()

            count = getattr(image, "n_frames", 1)

            if not 1 <= count <= MAX_ANIMATION_FRAMES:
                raise ScanUnavailable()

            indices = sorted({
                round(i * (count - 1) / 5)
                for i in range(6)
            })

            frames = []

            for index in indices:
                image.seek(index)
                frames.append(jpeg_frame(image))

            return frames


def video_frames(data, mime):
    import av

    fmt = "mp4" if mime == "video/mp4" else "webm"

    started = time.monotonic()
    frames = {}
    first_time = None
    last = None

    with av.open(BytesIO(data), format=fmt) as container:

        if not container.streams.video:
            raise ScanUnavailable()

        stream = container.streams.video[0]

        if stream.width * stream.height > MAX_PIXELS:
            raise ScanUnavailable()

        stream.codec_context.thread_count = 1

        for index, frame in enumerate(
            container.decode(stream)
        ):

            if index >= 1800:
                raise ScanUnavailable()

            if time.monotonic() - started > 20:
                raise ScanUnavailable()

            if frame.width * frame.height > MAX_PIXELS:
                raise ScanUnavailable()

            stamp = frame.time

            if stamp is None or not math.isfinite(stamp):
                raise ScanUnavailable()

            if first_time is None:
                first_time = stamp

            elapsed = stamp - first_time

            if elapsed < 0 or elapsed > 30.5:
                raise ScanUnavailable()

            bucket = min(5, int(elapsed / 6))

            if bucket not in frames:
                frames[bucket] = jpeg_frame(
                    frame.to_image()
                )

            last = frame

        if last is None:
            raise ScanUnavailable()

        final = jpeg_frame(last.to_image())

        result = list(frames.values())

        if final != result[-1]:
            result.append(final)

        return result


def prepare_frames(data, mime):

    if not isinstance(data, bytes):
        raise ScanUnavailable()

    if not data or len(data) > MAX_BYTES:
        raise ScanUnavailable()

    try:

        if mime in {
            "image/jpeg", "image/png",
            "image/webp", "image/gif"
        }:
            return image_frames(data, mime)

        if mime in {"video/mp4", "video/webm"}:
            return video_frames(data, mime)

        raise ScanUnavailable()

    except Exception:
        raise ScanUnavailable() from None
