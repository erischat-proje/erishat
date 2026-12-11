import importlib.util
import json
import unittest

from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]

PATH = ROOT / "backend/app/room_radio_catalog.py"

spec = importlib.util.spec_from_file_location(
    "radio_catalog_test", PATH
)

catalog = importlib.util.module_from_spec(spec)
spec.loader.exec_module(catalog)


class RadioCatalogTests(unittest.TestCase):

    def finite(self, **updates):
        return {
            "id": "test_track",
            "kind": "finite",
            "title": "Test audio",
            "artist": "Test artist",
            "url": "https://media.example.org/test.mp3",
            "approved": True,
            "rights_ref": "unit_test_only",
            "duration_ms": 180000,
            **updates,
        }

    def live(self, **updates):
        source = self.finite()
        source.pop("duration_ms")

        source.update(
            id="test_station",
            kind="live",
            title="Test station",
            url="https://media.example.org/live",
        )

        source.update(updates)

        return source

    def environment(self, rows, hosts=None):
        return patch.dict(
            "os.environ",
            {
                "ROOM_RADIO_CATALOG_JSON":
                    json.dumps(rows),
                "ROOM_RADIO_MEDIA_HOSTS":
                    hosts if hosts is not None
                    else "media.example.org",
            },
            clear=True,
        )

    def denied(self, source, hosts=None):
        with self.environment([source], hosts):
            with self.assertRaises(
                catalog.CatalogError
            ):
                catalog.load_catalog()

    def test_empty_default(self):
        with patch.dict(
            "os.environ", {}, clear=True
        ):
            self.assertEqual(
                catalog.load_catalog(), {}
            )

    def test_valid_finite(self):
        with self.environment([self.finite()]):
            source = catalog.resolve_finite(
                "test_track"
            )

            self.assertEqual(
                source["duration_ms"], 180000
            )

            self.assertTrue(
                source["approved"]
            )

    def test_valid_live(self):
        with self.environment([self.live()]):
            source = catalog.resolve_media(
                "test_station"
            )

            self.assertEqual(
                source["kind"], "live"
            )

            self.assertIsNone(
                source["duration_ms"]
            )

    def test_live_not_finite(self):
        with self.environment([self.live()]):
            self.assertIsNone(
                catalog.resolve_finite(
                    "test_station"
                )
            )

    def test_unknown_source(self):
        with self.environment([self.finite()]):
            self.assertIsNone(
                catalog.resolve_finite("unknown")
            )

    def test_arbitrary_url_not_source_id(self):
        with self.environment([self.finite()]):
            self.assertIsNone(
                catalog.resolve_media(
                    "https://untrusted.test/audio"
                )
            )

    def test_public_metadata_hides_url(self):
        with self.environment([self.finite()]):
            source = catalog.public_sources()[0]

            self.assertNotIn("url", source)

    def test_rights_reference_private(self):
        with self.environment([self.finite()]):
            for source in (
                catalog.public_sources()[0],
                catalog.resolve_finite("test_track"),
                catalog.resolve_media("test_track"),
            ):
                self.assertNotIn(
                    "rights_ref", source
                )

    def test_approval_required(self):
        self.denied(
            self.finite(approved=False)
        )

    def test_strict_approval(self):
        self.denied(
            self.finite(approved=1)
        )

    def test_rights_reference_required(self):
        self.denied(
            self.finite(rights_ref="")
        )

    def test_unapproved_host(self):
        self.denied(self.finite(
            url="https://other.example.org/audio"
        ))

    def test_subdomain_not_implicitly_allowed(self):
        self.denied(self.finite(
            url="https://sub.media.example.org/a"
        ))

    def test_http_denied(self):
        self.denied(self.finite(
            url="http://media.example.org/audio"
        ))

    def test_credentials_denied(self):
        self.denied(self.finite(
            url="https://user:pass@media.example.org/a"
        ))

    def test_deceptive_host_denied(self):
        self.denied(self.finite(
            url="https://media.example.org@evil.test/a"
        ))

    def test_custom_port_denied(self):
        self.denied(self.finite(
            url="https://media.example.org:8443/a"
        ))

    def test_query_credentials_denied(self):
        self.denied(self.finite(
            url="https://media.example.org/a?token=x"
        ))

    def test_fragment_denied(self):
        self.denied(self.finite(
            url="https://media.example.org/a#x"
        ))

    def test_local_address_denied(self):
        self.denied(
            self.finite(
                url="https://127.0.0.1/audio"
            ),
            "127.0.0.1",
        )

    def test_internal_host_denied(self):
        self.denied(
            self.finite(
                url="https://media.internal/audio"
            ),
            "media.internal",
        )

    def test_missing_host_config_denied(self):
        self.denied(self.finite(), "")

    def test_invalid_duration(self):
        for duration in (0, -1, True, 86400001):
            with self.subTest(duration=duration):
                self.denied(
                    self.finite(duration_ms=duration)
                )

    def test_live_duration_denied(self):
        self.denied(
            self.live(duration_ms=1000)
        )

    def test_duplicate_source_denied(self):
        with self.environment([
            self.finite(),
            self.finite(),
        ]):
            with self.assertRaises(
                catalog.CatalogError
            ):
                catalog.load_catalog()

    def test_unknown_metadata_denied(self):
        self.denied(
            self.finite(secret="unexpected")
        )

    def test_malformed_config_denied(self):
        with patch.dict(
            "os.environ",
            {
                "ROOM_RADIO_CATALOG_JSON": "{broken",
                "ROOM_RADIO_MEDIA_HOSTS":
                    "media.example.org",
            },
            clear=True,
        ):
            with self.assertRaises(
                catalog.CatalogError
            ):
                catalog.load_catalog()

    def test_duplicate_json_key_denied(self):
        with self.assertRaises(
            catalog.CatalogError
        ):
            json.loads(
                '{"id":"a","id":"b"}',
                object_pairs_hook=catalog.strict_object,
            )

    def test_unicode_titles(self):
        with self.environment([
            self.finite(
                title="Lidya Azərbaycan",
                artist="Türkçe müzik",
            )
        ]):
            self.assertEqual(
                catalog.public_sources()[0]["title"],
                "Lidya Azərbaycan",
            )

    def test_catalog_size_limit(self):
        rows = [
            self.finite(id=f"track_{i}")
            for i in range(101)
        ]

        with self.environment(rows):
            with self.assertRaises(
                catalog.CatalogError
            ):
                catalog.load_catalog()

    def test_playback_integration(self):
        source = (
            ROOT /
            "backend/app/room_radio_playback.py"
        ).read_text()

        self.assertIn(
            "else resolve_source",
            source,
        )

        self.assertIn(
            "resolve_finite",
            source,
        )

        self.assertIn(
            "except CatalogError:",
            source,
        )


    def test_approved_live_resolver(self):
        with self.environment([self.live()]):
            source = catalog.resolve_live(
                "test_station"
            )

            self.assertTrue(source["approved"])
            self.assertEqual(source["kind"], "live")
            self.assertIsNone(source["duration_ms"])
            self.assertNotIn("url", source)
            self.assertNotIn("rights_ref", source)

    def test_finite_not_live(self):
        with self.environment([self.finite()]):
            self.assertIsNone(
                catalog.resolve_live("test_track")
            )


if __name__ == "__main__":
    unittest.main()
