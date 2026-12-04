import sys
import unittest

from io import BytesIO
from pathlib import Path

sys.path.insert(
    0,
    str(Path(__file__).resolve().parents[1] / "app")
)

try:
    from PIL import Image
except ImportError:
    Image = None

if Image is not None:
    from custom_avatar_image import (
        MAX_BYTES, normalize_image
    )


@unittest.skipIf(Image is None, "Pillow unavailable")
class AvatarImageTests(unittest.TestCase):

    def image(self, fmt="PNG", size=(100, 100)):
        out = BytesIO()
        Image.new("RGB", size, "gold").save(
            out, format=fmt
        )
        return out.getvalue()

    def test_supported_formats(self):
        for fmt in ("JPEG", "PNG", "WEBP"):
            result = normalize_image(self.image(fmt))
            with Image.open(BytesIO(result)) as im:
                self.assertEqual(im.format, "WEBP")

    def test_resize(self):
        result = normalize_image(
            self.image(size=(1200, 1200))
        )
        with Image.open(BytesIO(result)) as im:
            self.assertEqual(im.size, (720, 720))

    def test_invalid_bytes(self):
        for data in (b"", b"invalid", b"<svg/>"):
            with self.assertRaises(ValueError):
                normalize_image(data)

    def test_oversized_file(self):
        with self.assertRaises(ValueError):
            normalize_image(b"x" * (MAX_BYTES + 1))

    def test_dimensions(self):
        with self.assertRaises(ValueError):
            normalize_image(
                self.image(size=(4097, 10))
            )

    def test_unsupported_format(self):
        with self.assertRaises(ValueError):
            normalize_image(self.image("GIF"))

    def test_metadata_removed(self):
        out = BytesIO()
        image = Image.new("RGB", (100, 100))

        exif = image.getexif()
        exif[271] = "Private device"

        image.save(
            out, format="JPEG", exif=exif
        )

        result = normalize_image(out.getvalue())

        with Image.open(BytesIO(result)) as im:
            self.assertFalse(im.getexif())
            self.assertNotIn("exif", im.info)


if __name__ == "__main__":
    unittest.main(verbosity=2)
