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


@pytest.mark.parametrize("name, expected", [
    ("꧁𝓛𝓲𝓭𝔂𝓪꧂", "lidya"),
    ("♛ 𝕶𝖗𝖆𝖑𝖑ı𝖐 ♛", "krallik"),
    ("『𝐕𝐈𝐏』", "vip"),
    ("Ｓｏｈｂｅｔ", "sohbet"),
    ("♬ M̲ü̲z̲i̲k̲ ♬", "muzik"),
    ("Ⓔⓕⓢⓐⓝⓔ", "efsane"),
    ("🅻🅸🅳🆈🅰", "lidya"),
    ("ʟɪᴅʏᴀ", "lidya"),
    ("İstanbul", "istanbul"),
    ("Azərbaycan", "azerbaycan"),
    ("👑💎", ""),
])
def test_decorative_search_key(name, expected):
    from backend.app.room_unicode import room_search_key
    assert room_search_key(name) == expected


def test_room_search_migration():
    from sqlalchemy import create_engine, text
    from backend.app.room_unicode import backfill_room_search_keys

    engine = create_engine("sqlite://")

    with engine.begin() as conn:
        conn.execute(text(
            "CREATE TABLE rooms ("
            "id TEXT PRIMARY KEY, name TEXT, "
            "name_search_key TEXT)"
        ))

        original = "꧁𝓛𝓲𝓭𝔂𝓪꧂"

        conn.execute(text(
            "INSERT INTO rooms (id,name) "
            "VALUES ('r1',:name)"
        ), {"name": original})

        assert backfill_room_search_keys(conn) == 1
        assert backfill_room_search_keys(conn) == 0

        result = conn.execute(text(
            "SELECT name,name_search_key FROM rooms"
        )).one()

        assert tuple(result) == (original, "lidya")

    engine.dispose()


def test_postgres_room_unicode_migration_v13():
    import os
    from uuid import uuid4
    from sqlalchemy import create_engine, text
    from backend.app.room_unicode import (
        migrate_room_unicode_schema,
        validate_room_name,
        room_search_key,
    )

    if os.getenv("ROOM_UNICODE_TEST_POSTGRES") != "1":
        pytest.skip("Isolated PostgreSQL CI only")

    url = os.environ["SECURITY_TEST_DATABASE_URL"]
    engine = create_engine(url)

    assert engine.dialect.name == "postgresql"
    assert engine.url.database == "lidyachat_security_test"

    schema = "roomunicode_" + uuid4().hex

    try:
        with engine.connect() as conn:
            with conn.begin():
                conn.execute(text(
                    f'CREATE SCHEMA "{schema}"'
                ))
                conn.execute(text(
                    f'SET LOCAL search_path TO "{schema}"'
                ))

                conn.execute(text(
                    "CREATE TABLE rooms ("
                    "id TEXT PRIMARY KEY, "
                    "name VARCHAR(64) NOT NULL)"
                ))

                old_name = "꧁𝓛𝓲𝓭𝔂𝓪꧂"

                conn.execute(text(
                    "INSERT INTO rooms (id,name) "
                    "VALUES ('old',:name)"
                ), {"name": old_name})

                assert migrate_room_unicode_schema(conn) == 1

                assert migrate_room_unicode_schema(conn) == 0

                row = conn.execute(text(
                    "SELECT name,name_search_key "
                    "FROM rooms WHERE id='old'"
                )).one()

                assert tuple(row) == (old_name, "lidya")

                long_name = "👨‍👩‍👧‍👦" * 30

                assert len(long_name) == 210
                assert validate_room_name(long_name) == long_name

                conn.execute(text(
                    "INSERT INTO rooms "
                    "(id,name,name_search_key) "
                    "VALUES ('new',:name,:key)"
                ), {
                    "name": long_name,
                    "key": room_search_key(long_name)
                })

                assert conn.execute(text(
                    "SELECT name FROM rooms WHERE id='new'"
                )).scalar_one() == long_name

                conn.execute(text(
                    f'DROP SCHEMA "{schema}" CASCADE'
                ))

    finally:
        engine.dispose()
