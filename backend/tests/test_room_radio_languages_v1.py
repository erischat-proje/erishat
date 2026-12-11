import importlib.util
import unittest
from pathlib import Path

path = (
    Path(__file__).resolve().parents[1]
    / "app/room_radio_catalog.py"
)

spec = importlib.util.spec_from_file_location(
    "catalog", path
)

catalog = importlib.util.module_from_spec(spec)
spec.loader.exec_module(catalog)


class RadioLanguageTests(unittest.TestCase):

    def source(self, **extra):
        return {
            "id": "test_station",
            "kind": "live",
            "title": "Test",
            "url": "https://radio.example.com/live",
            "approved": True,
            "rights_ref": "test-only",
            **extra,
        }

    def validate(self, **extra):
        return catalog.validate_entry(
            self.source(**extra),
            {"radio.example.com"},
        )

    def test_supported_languages(self):
        for lang in (
            "tr", "az", "en",
            "de", "ru", "ar", "fra",
        ):
            result = self.validate(
                languages=[lang]
            )

            self.assertEqual(
                result["languages"], [lang]
            )

    def test_multiple_languages(self):
        result = self.validate(
            languages=["tr", "az"]
        )

        self.assertEqual(
            result["languages"], ["tr", "az"]
        )

    def test_invalid_languages(self):
        for value in (
            [], None, "tr",
            ["TR"], ["tr-TR"],
            ["tr", "tr"],
            [123], [None],
            ["../"],
        ):
            with self.assertRaises(
                catalog.CatalogError
            ):
                self.validate(languages=value)

    def test_legacy_unclassified(self):
        self.assertEqual(
            self.validate()["languages"],
            ["und"],
        )

    def test_public_metadata(self):
        result = catalog.public_view(
            self.validate(languages=["az"])
        )

        self.assertEqual(
            result["languages"], ["az"]
        )

        for key in (
            "url", "rights_ref", "approved"
        ):
            self.assertNotIn(key, result)

    def test_unapproved_source_rejected(self):
        with self.assertRaises(
            catalog.CatalogError
        ):
            self.validate(
                languages=["tr"],
                approved=False,
            )

    def test_language_does_not_bypass_host(self):
        with self.assertRaises(
            catalog.CatalogError
        ):
            self.validate(
                languages=["az"],
                url="https://invalid.example.net/live",
            )


if __name__ == "__main__":
    unittest.main()
