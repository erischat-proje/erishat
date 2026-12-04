import pytest
from fastapi import HTTPException

from backend.app.room_unicode import validate_room_name


@pytest.mark.parametrize("name", [
    "꧁༒𝓛𝓲𝓭𝔂𝓪༒꧂",
    "𓆩♛ 𝕶𝖗𝖆𝖑𝖑𝖎𝖐 ♛𓆪",
    "༺♡ 𝓐ş𝓴 𝓞𝓭𝓪𝓼ı ♡༻",
    "『🔥 𝐄𝐅𝐒𝐀𝐍𝐄 🔥』",
    "⋆｡°✩ 𝑮𝒆𝒄𝒆 ✩°｡⋆",
    "♚ 𝕻𝖗𝖊𝖒𝖎𝖚𝖒 ♚",
    "𓂀 𝑳𝒊𝒅𝒚𝒂 𓂀",
    "🦋⃝ 𝓚𝓮𝓵𝓮𝓫𝓮𝓴",
    "꧁💎 𝓥𝓘𝓟 💎꧂",
    "☾︎ 𝑨𝒚 𝑰şığı ☽︎",
    "♬ M̲ü̲z̲i̲k̲ ♬",
    "🇹🇷 𝓣ü𝓻𝓴𝓲𝔂𝓮 🇦🇿",
    "👨‍👩‍👧‍👦 Aile",
    "👩🏽‍💻 Teknoloji",
    "Ⓛⓘⓓⓨⓐ",
    "🅻🅸🅳🆈🅰",
    "Ｌｉｄｙａ",
    "ʟɪᴅʏᴀ",
    "ᴸⁱᵈʸᵃ",
    "L̶i̶d̶y̶a̶",
    "ɐʎpᴉ˥",
    "Azərbaycan",
    "İstanbul",
    "日本語",
    "한국어",
    "مرحبا",
    "Привет",
    "Ελλάδα",
    "💎",
    "♡",
    "A" * 40,
    "𝓐" * 40,
    "👨‍👩‍👧‍👦" * 30,
])
def test_valid_names(name):
    assert validate_room_name(name) == name


@pytest.mark.parametrize("name", [
    "",
    "   ",
    "\u2800",
    "\u3164",
    "\u200b",
    "\u200d",
    "\u202eLidya",
    "Lidya\u2066",
    "Lidya\x00",
    "Lidya\nChat",
    "Lidya\u2028Chat",
    "Lidya\u200bChat",
    "Lidya\u200d",
    "\ufe0f",
    "\u0301\u0302",
    "A" + "\u0301" * 80,
    "<script>alert(1)</script>",
    "A" * 41,
    "𝓐" * 41,
    "👨‍👩‍👧‍👦" * 40,
])
def test_rejected_names(name):
    with pytest.raises(HTTPException) as err:
        validate_room_name(name)

    assert err.value.status_code == 422


def test_trim_and_preserve():
    assert validate_room_name(
        "  ꧁𝓛𝓲𝓭𝔂𝓪꧂  "
    ) == "꧁𝓛𝓲𝓭𝔂𝓪꧂"
