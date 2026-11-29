from pathlib import Path
import json
import xml.etree.ElementTree as ET
import pytest

from backend.app import welcome_wheel as w
from backend.app.welcome_wheel_rewards import catalog

ROOT = Path(__file__).resolve().parents[2]
FRONTEND = ROOT / "frontend"

SIZES = {
    "frame": "0 0 512 512",
    "bubble": "0 0 640 240",
    "profile": "0 0 360 512",
    "entrance": "0 0 800 280",
    "title": "0 0 480 140",
}


@pytest.mark.parametrize("item", catalog(),
                         ids=lambda i: i["asset_key"])
def test_reward_artwork(item):
    path = FRONTEND / item["preview_asset"]
    assert path.is_file()
    root = ET.parse(path).getroot()
    assert root.tag == "{http://www.w3.org/2000/svg}svg"
    assert root.get("viewBox") == SIZES[item["type"]]


@pytest.mark.parametrize("wheel", w.WHEELS)
def test_premium_wheel(wheel):
    config = w.Settings()
    preview = w.premium_preview_catalog(config)[wheel]
    path = FRONTEND / preview["wheel_asset"]
    data = path.read_bytes()

    assert data[:4] == b"RIFF"
    assert data[8:12] == b"WEBP"

    slots = preview["slots"]
    assert len(slots) == 8
    assert len({s["asset_key"] for s in slots}) == 5
    assert [s["weight"] for s in slots] == w.DEFAULT_WEIGHTS
    assert [s["duration_days"] for s in slots] == [1]*4+[3]*4
    assert sum(s["probability"] for s in slots) == pytest.approx(1)

    for i, slot in enumerate(slots):
        assert slot["slot"] == i
        assert slot["wheel"] == wheel
        assert slot["gender"] == w.WHEELS[wheel]
        assert slot["source"] == "welcome_wheel"

    assert {
        s["asset_key"] for s in slots
    }.isdisjoint(
        s["asset_key"] for s in w.slots_for(wheel,config)
    )


def test_all_assets_connected():
    previews = w.premium_preview_catalog(w.Settings())
    slots = [s for p in previews.values() for s in p["slots"]]

    assert len(previews) == 10
    assert len(slots) == 80
    assert {s["asset_key"] for s in slots} == {
        i["asset_key"] for i in catalog()
    }


def test_custom_weights():
    config = w.Settings(
        weights={"male_dragon":[1,2,3,4,5,6,7,8]}
    ).validate_policy()

    slots = w.premium_slots_for("male_dragon",config)
    assert [s["weight"] for s in slots] == list(range(1,9))
    assert slots[7]["probability"] == pytest.approx(8/36)


def test_wheel_layout():
    path = FRONTEND / "welcome-wheel-v3/wheels/layout.json"
    layout = json.loads(path.read_text())
    assert set(layout["wheels"]) == set(w.WHEELS)
