"""Validate and normalize personal avatar images."""

from io import BytesIO
from PIL import Image, ImageOps

MAX_BYTES = 5 * 1024 * 1024
MAX_DIMENSION = 4096
OUTPUT_DIMENSION = 720

ALLOWED_FORMATS = {
    "JPEG", "PNG", "WEBP"
}


def normalize_image(data):
    if type(data) is not bytes or not data:
        raise ValueError("Empty image")

    if len(data) > MAX_BYTES:
        raise ValueError("Image too large")

    try:
        with Image.open(BytesIO(data)) as source:
            if source.format not in ALLOWED_FORMATS:
                raise ValueError("Unsupported format")

            if not (
                1 <= source.width <= MAX_DIMENSION
                and 1 <= source.height <= MAX_DIMENSION
            ):
                raise ValueError("Invalid dimensions")

            if getattr(source, "n_frames", 1) != 1:
                raise ValueError("Animated image")

            source.verify()

        with Image.open(BytesIO(data)) as source:
            source.load()

            image = ImageOps.exif_transpose(source)
            image = image.convert("RGBA")

            image.thumbnail(
                (OUTPUT_DIMENSION, OUTPUT_DIMENSION),
                Image.Resampling.LANCZOS,
            )

            # Create a fresh image without metadata.
            clean = Image.new("RGBA", image.size)
            clean.paste(image)

            output = BytesIO()

            clean.save(
                output,
                format="WEBP",
                quality=90,
                method=4,
            )

            result = output.getvalue()

            if len(result) > MAX_BYTES:
                raise ValueError("Output too large")

            return result

    except Exception as exc:
        raise ValueError("Invalid avatar image") from exc
