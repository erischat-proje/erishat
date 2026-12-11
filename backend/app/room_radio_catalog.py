"""Server-managed approved Radio media catalogue.

No remote fetching, user URLs or automatic
discovery of external media sources.
"""

import json
import os
import re

from urllib.parse import urlsplit


MAX_SOURCES = 100
MAX_DURATION_MS = 86400000
MAX_CONFIG_LENGTH = 262144

SOURCE_ID = re.compile(
    r"[A-Za-z0-9_-]{1,128}"
)

HOST_LABEL = re.compile(
    r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
)


class CatalogError(ValueError):
    pass


def invalid():
    raise CatalogError(
        "radio_invalid_catalog_configuration"
    )


def strict_object(pairs):
    result = {}

    for key, value in pairs:
        if key in result:
            invalid()

        result[key] = value

    return result


def valid_host(host):
    if not isinstance(host, str):
        return False

    if len(host) > 253:
        return False

    labels = host.split(".")

    if len(labels) < 2:
        return False

    if not all(
        HOST_LABEL.fullmatch(label)
        for label in labels
    ):
        return False

    if not re.fullmatch(
        r"[a-z]{2,63}", labels[-1]
    ):
        return False

    if host.endswith((
        ".localhost",
        ".local",
        ".internal",
        ".lan",
        ".home",
        ".onion",
    )):
        return False

    return True


def parse_hosts(value):
    if not isinstance(value, str):
        invalid()

    hosts = {
        item.strip().lower()
        for item in value.split(",")
        if item.strip()
    }

    if (
        not hosts
        or len(hosts) > 100
        or not all(
            valid_host(host)
            for host in hosts
        )
    ):
        invalid()

    return hosts


def validate_url(value, hosts):
    if (
        not isinstance(value, str)
        or not value
        or len(value) > 2048
        or not value.isascii()
        or "\\" in value
        or any(
            ord(c) <= 32 or ord(c) == 127
            for c in value
        )
    ):
        invalid()

    try:
        parts = urlsplit(value)
        host = parts.hostname

        if (
            parts.scheme != "https"
            or not host
            or host not in hosts
            or not valid_host(host)
            or parts.username is not None
            or parts.password is not None
            or parts.port not in (None, 443)
            or parts.query
            or parts.fragment
            or parts.netloc not in (
                host,
                host + ":443",
            )
            or not parts.path.startswith("/")
        ):
            invalid()

    except ValueError:
        invalid()

    return value


def clean_text(value, limit, required=True):
    if not isinstance(value, str):
        invalid()

    value = value.strip()

    if not value and not required:
        return ""

    if (
        not value
        or len(value) > limit
        or not value.isprintable()
    ):
        invalid()

    return value


def validate_languages(value):
    if not isinstance(value, list):
        invalid()

    if not 1 <= len(value) <= 20:
        invalid()

    if any(
        not isinstance(lang, str)
        or not re.fullmatch(r"[a-z]{2,3}", lang)
        for lang in value
    ):
        invalid()

    if len(set(value)) != len(value):
        invalid()

    return list(value)


def validate_entry(entry, hosts):
    if not isinstance(entry, dict):
        invalid()

    required = {
        "id",
        "kind",
        "title",
        "url",
        "approved",
        "rights_ref",
    }

    allowed = required | {
        "artist",
        "duration_ms",
        "languages",
    }

    if (
        not required.issubset(entry)
        or set(entry) - allowed
    ):
        invalid()

    source_id = entry["id"]

    if (
        not isinstance(source_id, str)
        or not SOURCE_ID.fullmatch(source_id)
    ):
        invalid()

    if entry["approved"] is not True:
        invalid()

    languages = validate_languages(
        entry.get("languages", ["und"])
    )

    kind = entry["kind"]

    if kind not in ("finite", "live"):
        invalid()

    duration = entry.get("duration_ms")

    if kind == "finite":
        if (
            type(duration) is not int
            or not 1 <= duration <= MAX_DURATION_MS
        ):
            invalid()

    elif "duration_ms" in entry:
        invalid()

    return {
        "id": source_id,
        "kind": kind,
        "title": clean_text(
            entry["title"], 128
        ),
        "artist": clean_text(
            entry.get("artist", ""),
            128,
            required=False,
        ),
        "url": validate_url(
            entry["url"], hosts
        ),
        "approved": True,
        "rights_ref": clean_text(
            entry["rights_ref"], 256
        ),
        "duration_ms": duration,
        "languages": languages,
    }


def load_catalog():
    raw = os.getenv(
        "ROOM_RADIO_CATALOG_JSON", ""
    )

    if not raw.strip():
        return {}

    if len(raw) > MAX_CONFIG_LENGTH:
        invalid()

    hosts = parse_hosts(
        os.getenv(
            "ROOM_RADIO_MEDIA_HOSTS", ""
        )
    )

    try:
        rows = json.loads(
            raw,
            object_pairs_hook=strict_object,
        )
    except (ValueError, RecursionError):
        invalid()

    if (
        not isinstance(rows, list)
        or len(rows) > MAX_SOURCES
    ):
        invalid()

    result = {}

    for row in rows:
        source = validate_entry(
            row, hosts
        )

        source_id = source["id"]

        if source_id in result:
            invalid()

        result[source_id] = source

    return result


def public_view(source):
    return {
        "id": source["id"],
        "kind": source["kind"],
        "title": source["title"],
        "artist": source["artist"],
        "duration_ms": source["duration_ms"],
        "languages": list(source.get("languages", ["und"])),
    }


def public_sources():
    return [
        public_view(source)
        for source in load_catalog().values()
    ]


def resolve_finite(source_id):
    if (
        not isinstance(source_id, str)
        or not SOURCE_ID.fullmatch(source_id)
    ):
        return None

    source = load_catalog().get(source_id)

    if (
        source is None
        or source["kind"] != "finite"
    ):
        return None

    return {
        **public_view(source),
        "approved": True,
    }


def resolve_live(source_id):
    if (
        not isinstance(source_id, str)
        or not SOURCE_ID.fullmatch(source_id)
    ):
        return None

    source = load_catalog().get(source_id)

    if (
        source is None
        or source["kind"] != "live"
    ):
        return None

    return {
        **public_view(source),
        "approved": True,
    }


def resolve_media(source_id):
    """Internal resolver.

    Future API callers must authorize current
    room membership and active playback first.
    """

    if (
        not isinstance(source_id, str)
        or not SOURCE_ID.fullmatch(source_id)
    ):
        return None

    source = load_catalog().get(source_id)

    if source is None:
        return None

    return {
        **public_view(source),
        "url": source["url"],
    }
