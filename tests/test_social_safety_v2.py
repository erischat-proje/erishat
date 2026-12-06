import os
import unittest
from io import BytesIO
from unittest.mock import patch

from PIL import Image
import av

from app.social_safety import (
    scan_media, ScanUnavailable
)
from app.social_safety_media import prepare_frames


def sample(fmt="PNG"):
    output = BytesIO()

    Image.new(
        "RGB", (1600, 900), "blue"
    ).save(output, format=fmt)

    return output.getvalue()


class SocialSafetyTests(unittest.TestCase):

    def test_png(self):
        frames = prepare_frames(
            sample(), "image/png"
        )
        self.assertEqual(len(frames), 1)

        with Image.open(BytesIO(frames[0])) as im:
            self.assertEqual(im.format, "JPEG")
            self.assertLessEqual(max(im.size), 768)

    def test_jpeg(self):
        self.assertEqual(len(prepare_frames(
            sample("JPEG"), "image/jpeg"
        )), 1)

    def test_gif(self):
        images = [
            Image.new("RGB", (64, 64), color)
            for color in ("red", "green", "blue")
        ]

        out = BytesIO()

        images[0].save(
            out, format="GIF",
            save_all=True,
            append_images=images[1:],
            duration=200, loop=0
        )

        self.assertEqual(len(prepare_frames(
            out.getvalue(), "image/gif"
        )), 3)

    def test_mp4(self):
        out = BytesIO()

        with av.open(
            out, mode="w", format="mp4"
        ) as container:

            stream = container.add_stream(
                "mpeg4", rate=4
            )
            stream.width = 64
            stream.height = 64
            stream.pix_fmt = "yuv420p"

            for color in (
                "red", "green", "blue", "white"
            ):
                frame = av.VideoFrame.from_image(
                    Image.new(
                        "RGB", (64, 64), color
                    )
                )

                for packet in stream.encode(frame):
                    container.mux(packet)

            for packet in stream.encode():
                container.mux(packet)

        frames = prepare_frames(
            out.getvalue(), "video/mp4"
        )

        self.assertGreaterEqual(len(frames), 2)
        self.assertLessEqual(len(frames), 7)

    def test_invalid_media(self):
        with self.assertRaises(ScanUnavailable):
            prepare_frames(b"invalid", "image/png")

    def test_wrong_mime(self):
        with self.assertRaises(ScanUnavailable):
            prepare_frames(sample(), "image/jpeg")

    def test_unsupported(self):
        with self.assertRaises(ScanUnavailable):
            prepare_frames(sample(), "image/svg+xml")

    def test_missing_key(self):
        with patch.dict(
            os.environ, {"OPENAI_API_KEY": ""}
        ):
            with self.assertRaises(ScanUnavailable):
                scan_media(sample(), "image/png")

    def test_moderation_results(self):
        with patch.dict(
            os.environ,
            {"OPENAI_API_KEY": "test-only"}
        ):
            for decision in (True, False):
                def fake(key, payload):
                    return {"results": [{
                        "categories": {
                            "sexual": decision
                        }
                    }]}

                self.assertIs(
                    scan_media(
                        sample(), "image/png", fake
                    ),
                    decision
                )

    def test_api_failure(self):
        def failed(key, payload):
            raise TimeoutError()

        with patch.dict(
            os.environ,
            {"OPENAI_API_KEY": "test-only"}
        ):
            with self.assertRaises(ScanUnavailable):
                scan_media(
                    sample(), "image/png", failed
                )


class PublicationGuardTests(unittest.TestCase):

    def test_disabled(self):
        from app.social_safety import require_public_media

        with patch.dict(os.environ, {
            "LIDYA_SOCIAL_SAFETY_ENABLED": "0"
        }), patch(
            "app.social_safety.scan_media"
        ) as scan:
            require_public_media(b"image", "image/png")
            scan.assert_not_called()

    def test_private_media(self):
        from app.social_safety import require_public_media

        with patch.dict(os.environ, {
            "LIDYA_SOCIAL_SAFETY_ENABLED": "1"
        }), patch(
            "app.social_safety.scan_media"
        ) as scan:
            require_public_media(
                b"private", "image/png", public=False
            )
            scan.assert_not_called()

    def test_public_decision(self):
        from fastapi import HTTPException
        from app.social_safety import require_public_media

        with patch.dict(os.environ, {
            "LIDYA_SOCIAL_SAFETY_ENABLED": "1"
        }), patch(
            "app.social_safety.scan_media"
        ) as scan:

            scan.return_value = False
            require_public_media(b"image", "image/png")

            scan.return_value = True

            with self.assertRaises(HTTPException) as error:
                require_public_media(
                    b"image", "image/png"
                )

            self.assertEqual(
                error.exception.status_code, 422
            )

            scan.side_effect = ScanUnavailable()

            with self.assertRaises(HTTPException) as error:
                require_public_media(
                    b"image", "image/png"
                )

            self.assertEqual(
                error.exception.status_code, 503
            )


if __name__ == "__main__":
    unittest.main(verbosity=2)
