"""Unicode room names: preserve original decorative text."""

import regex
from fastapi import HTTPException

MAX_CODEPOINTS = 256
MAX_GRAPHEMES = 40
MAX_CLUSTER_SIZE = 24
MAX_MARKS = 8

GRAPHEMES = regex.compile(r"\X")

MARK = regex.compile(r"\A\p{M}\Z")
LETTER = regex.compile(r"\A\p{L}\Z")
PICTOGRAPH = regex.compile(
    r"\A\p{Extended_Pictographic}\Z"
)
MODIFIER = regex.compile(r"\A\p{Emoji_Modifier}\Z")
IGNORABLE = regex.compile(
    r"\A\p{Default_Ignorable_Code_Point}\Z"
)
VARIATION = regex.compile(
    r"\A\p{Variation_Selector}\Z"
)
VISIBLE = regex.compile(
    r"\A[\p{L}\p{N}\p{P}\p{S}]\Z"
)
FORBIDDEN = regex.compile(
    r"[\p{Cc}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}]"
)

FILLERS = {
    "\u115f", "\u1160",
    "\u3164", "\uffa0",
    "\u2800"
}

JOINERS = {"\u200c", "\u200d"}

# Temporarily reserve markup-sensitive ASCII delimiters.
MARKUP = set("<>\"'`\\&")

FLAG_TAGS = {
    "\U0001f3f4"
    + "".join(chr(0xE0000 + ord(c)) for c in region)
    + "\U000e007f"
    for region in ("gbeng", "gbsct", "gbwls")
}


def reject():
    raise HTTPException(
        status_code=422,
        detail="Geçersiz oda adı."
    )


def visible(c):
    return bool(
        c not in FILLERS
        and VISIBLE.fullmatch(c)
        and not IGNORABLE.fullmatch(c)
    )


def neighbor(name, index, step):
    i = index + step

    while 0 <= i < len(name):
        c = name[i]

        if MARK.fullmatch(c) or MODIFIER.fullmatch(c):
            i += step
            continue

        return c

    return ""


def valid_joiner(name, index):
    left = neighbor(name, index, -1)
    right = neighbor(name, index, 1)

    if not left or not right:
        return False

    if (
        LETTER.fullmatch(left)
        and LETTER.fullmatch(right)
        and left not in FILLERS
        and right not in FILLERS
    ):
        return True

    return bool(
        name[index] == "\u200d"
        and PICTOGRAPH.fullmatch(left)
        and PICTOGRAPH.fullmatch(right)
    )


def validate_room_name(value):
    if not isinstance(value, str):
        reject()

    if len(value) > MAX_CODEPOINTS:
        reject()

    if FORBIDDEN.search(value):
        reject()

    name = value.strip()

    if not name or not any(map(visible, name)):
        reject()

    clusters = GRAPHEMES.findall(name)

    if len(clusters) > MAX_GRAPHEMES:
        raise HTTPException(
            status_code=422,
            detail="Oda adı 1–40 karakter olmalı."
        )

    for i, c in enumerate(name):
        if c in MARKUP:
            reject()

        if c in JOINERS:
            if not valid_joiner(name, i):
                reject()
            continue

        if VARIATION.fullmatch(c):
            if i == 0 or not visible(name[i - 1]):
                reject()
            continue

        if c in FILLERS:
            continue

        if 0xE0020 <= ord(c) <= 0xE007F:
            continue

        if IGNORABLE.fullmatch(c):
            reject()

        if regex.fullmatch(r"\p{Cf}", c):
            reject()

    for cluster in clusters:
        if len(cluster) > MAX_CLUSTER_SIZE:
            reject()

        marks = sum(
            bool(MARK.fullmatch(c))
            for c in cluster
        )

        if marks > MAX_MARKS:
            reject()

        if any(
            0xE0020 <= ord(c) <= 0xE007F
            for c in cluster
        ):
            if cluster not in FLAG_TAGS:
                reject()

        if all(MARK.fullmatch(c) for c in cluster):
            reject()

    # No normalization: preserve the decorative spelling.
    return name


# Search-only folding. Never use this for identity,
# permission checks or rewriting displayed room names.
import unicodedata

SMALL_CAPS = str.maketrans(
    "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢı",
    "abcdefghijklmnopqrstuvwyzi"
)


def room_search_key(value):
    source = str(value or "")

    # Enclosed negative-square letters lack a standard
    # compatibility decomposition on some runtimes.
    source = "".join(
        chr(ord(c) - 0x1F170 + ord("A"))
        if 0x1F170 <= ord(c) <= 0x1F189
        else chr(ord(c) - 0x1F130 + ord("A"))
        if 0x1F130 <= ord(c) <= 0x1F149
        else c
        for c in source
    )

    folded = unicodedata.normalize("NFKD", source)
    folded = folded.translate(SMALL_CAPS).casefold()
    folded = folded.replace("ə", "e")

    return "".join(
        c for c in folded
        if c.isalnum()
        and c not in FILLERS
        and not IGNORABLE.fullmatch(c)
    )


def backfill_room_search_keys(conn):
    from sqlalchemy import text

    count = 0

    while True:
        rows = conn.execute(text(
            "SELECT id, name FROM rooms "
            "WHERE name_search_key IS NULL "
            "ORDER BY id LIMIT 500"
        )).all()

        if not rows:
            return count

        conn.execute(text(
            "UPDATE rooms SET name_search_key=:key "
            "WHERE id=:id AND name_search_key IS NULL"
        ), [
            {
                "id": rid,
                "key": room_search_key(name)
            }
            for rid, name in rows
        ])

        count += len(rows)


def migrate_room_unicode_schema(conn):
    """Expand existing PostgreSQL rooms without changing names."""
    from sqlalchemy import text

    if conn.dialect.name != "postgresql":
        raise RuntimeError("PostgreSQL migration required")

    conn.execute(text(
        "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS "
        "name VARCHAR(256) NOT NULL DEFAULT 'LidyaChat Odası'"
    ))

    size = conn.execute(text(
        "SELECT character_maximum_length "
        "FROM information_schema.columns "
        "WHERE table_schema=current_schema() "
        "AND table_name='rooms' AND column_name='name'"
    )).scalar()

    if size is not None and size < 256:
        conn.execute(text(
            "ALTER TABLE rooms "
            "ALTER COLUMN name TYPE VARCHAR(256)"
        ))

    conn.execute(text(
        "ALTER TABLE rooms ADD COLUMN IF NOT EXISTS "
        "name_search_key TEXT"
    ))

    return backfill_room_search_keys(conn)
