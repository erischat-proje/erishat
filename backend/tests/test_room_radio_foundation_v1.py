import ast
import importlib.util
import unittest

from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]

MODULE = ROOT / "backend/app/room_radio_activation.py"

spec = importlib.util.spec_from_file_location(
    "radio_activation_test",
    MODULE,
)

radio = importlib.util.module_from_spec(spec)
spec.loader.exec_module(radio)


class RadioFoundationTests(unittest.TestCase):

    def test_disabled_by_default(self):
        with patch.dict("os.environ", {}, clear=True):
            self.assertFalse(radio.enabled())

    def test_enabled_requires_epoch(self):
        with patch.dict("os.environ", {
            "ROOM_RADIO_ENABLED": "true",
        }, clear=True):
            self.assertIsNone(
                radio.activation_epoch()
            )

    def test_valid_activation(self):
        epoch = "radio_activation_v1_test"
        with patch.dict("os.environ", {
            "ROOM_RADIO_ENABLED": "true",
            "ROOM_RADIO_EPOCH": epoch,
        }, clear=True):
            self.assertEqual(
                radio.activation_epoch(),
                epoch,
            )

    def test_invalid_epochs(self):
        invalid = [
            "",
            "short",
            "a" * 65,
            "invalid epoch value",
            "../invalid_activation",
            "valid_epoch_1234\n",
        ]

        for epoch in invalid:
            with self.subTest(epoch=epoch):
                with patch.dict("os.environ", {
                    "ROOM_RADIO_ENABLED": "true",
                    "ROOM_RADIO_EPOCH": epoch,
                }, clear=True):
                    self.assertFalse(radio.enabled())

    def test_disabled_with_valid_epoch(self):
        with patch.dict("os.environ", {
            "ROOM_RADIO_ENABLED": "false",
            "ROOM_RADIO_EPOCH": "radio_activation_v1_test",
        }, clear=True):
            self.assertFalse(radio.enabled())

    def test_independent_activation(self):
        with patch.dict("os.environ", {
            "ROOM_STAGE_ENABLED": "true",
            "ROOM_STAGE_EPOCH": "stage_activation_v1_test",
            "ROOM_CINEMA_ENABLED": "true",
            "ROOM_CINEMA_EPOCH": "cinema_activation_v1_test",
        }, clear=True):
            self.assertFalse(radio.enabled())

    def test_model_syntax(self):
        path = ROOT / "backend/app/room_radio_models.py"
        tree = ast.parse(path.read_text())

        names = {
            node.name for node in tree.body
            if isinstance(node, ast.ClassDef)
        }

        self.assertEqual(
            names,
            {"RoomRadioMode", "RoomRadioDJ"},
        )

    def test_independent_tables(self):
        path = ROOT / "backend/app/room_radio_models.py"
        source = path.read_text()

        self.assertIn(
            '__tablename__ = "room_radio_modes"',
            source,
        )

        self.assertIn(
            '__tablename__ = "room_radio_djs"',
            source,
        )


if __name__ == "__main__":
    unittest.main()
