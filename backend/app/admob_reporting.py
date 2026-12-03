"""Read-only AdMob network reporting.

No wallet writes, ad clicks or client credentials.
"""

import os
import re
import time

from datetime import datetime, timedelta
from threading import Lock
from zoneinfo import ZoneInfo

import requests


TOKEN_URL = "https://oauth2.googleapis.com/token"
API_URL = "https://admob.googleapis.com/v1"

REPORT_TZ = "America/Los_Angeles"

CACHE_SECONDS = 300
FAILURE_SECONDS = 60

METRICS = {
    "AD_REQUESTS": ("requests", "integerValue"),
    "MATCHED_REQUESTS": ("matched", "integerValue"),
    "IMPRESSIONS": ("impressions", "integerValue"),
    "CLICKS": ("clicks", "integerValue"),
    "ESTIMATED_EARNINGS": (
        "earnings_micros", "microsValue"
    ),
}

_lock = Lock()
_cache = {}


def settings():
    return {
        "publisher": os.getenv(
            "LIDYACHAT_ADMOB_REPORT_PUBLISHER_ID", ""
        ).strip(),
        "app": os.getenv(
            "LIDYACHAT_ADMOB_REPORT_APP_ID", ""
        ).strip(),
        "client_id": os.getenv(
            "LIDYACHAT_ADMOB_REPORT_CLIENT_ID", ""
        ).strip(),
        "client_secret": os.getenv(
            "LIDYACHAT_ADMOB_REPORT_CLIENT_SECRET", ""
        ).strip(),
        "refresh_token": os.getenv(
            "LIDYACHAT_ADMOB_REPORT_REFRESH_TOKEN", ""
        ).strip(),
    }


def configured(cfg):
    publisher = cfg["publisher"]

    if not re.fullmatch(
        r"pub-[0-9]{16}", publisher
    ):
        return False

    if not re.fullmatch(
        r"ca-app-" + re.escape(publisher)
        + r"~[0-9]{10}",
        cfg["app"],
    ):
        return False

    return all(cfg.values())


def date_dict(value):
    return {
        "year": value.year,
        "month": value.month,
        "day": value.day,
    }


def report_spec(app, days, now=None):
    if days not in (7, 30):
        raise ValueError("Unsupported report period")

    now = now or datetime.now(
        ZoneInfo(REPORT_TZ)
    )

    end = now.astimezone(
        ZoneInfo(REPORT_TZ)
    ).date() - timedelta(days=1)

    start = end - timedelta(days=days-1)

    return {
        "dateRange": {
            "startDate": date_dict(start),
            "endDate": date_dict(end),
        },
        "dimensions": ["APP", "FORMAT"],
        "metrics": list(METRICS),
        "dimensionFilters": [
            {
                "dimension": "APP",
                "matchesAny": {
                    "values": [app]
                },
            },
        ],
        "maxReportRows": 100,
        "timeZone": REPORT_TZ,
    }


def integer(value, signed=False):
    if type(value) not in (str, int):
        raise ValueError("Invalid metric")

    raw = str(value)

    if not re.fullmatch(
        r"-?[0-9]{1,19}" if signed
        else r"[0-9]{1,19}",
        raw
    ):
        raise ValueError("Invalid metric")

    return int(raw)


def summarize(payload, app, spec):
    if not isinstance(payload, list) \
            or not 2 <= len(payload) <= 102:
        raise ValueError("Invalid report envelope")

    header = payload[0]["header"]
    footer = payload[-1]["footer"]

    if header.get("dateRange") != spec["dateRange"]:
        raise ValueError("Report dates differ")

    currency = header[
        "localizationSettings"
    ]["currencyCode"]

    if not re.fullmatch(r"[A-Z]{3}", currency):
        raise ValueError("Invalid currency")

    raw_rows = payload[1:-1]

    matching = integer(
        footer.get("matchingRowCount", 0)
    )

    row_limit = spec["maxReportRows"]

    if matching > row_limit or len(raw_rows) >= row_limit:
        raise ValueError("Potentially truncated report")

    count_mismatch = matching != len(raw_rows)

    rows = []
    seen = set()

    totals = {
        key: 0
        for key, _ in METRICS.values()
    }

    for item in raw_rows:
        row = item["row"]
        dimensions = row["dimensionValues"]

        if dimensions["APP"]["value"] != app:
            raise ValueError("Unexpected app")

        fmt = dimensions["FORMAT"]["value"]

        if not isinstance(fmt, str) \
                or not 1 <= len(fmt) <= 80 \
                or fmt in seen:
            raise ValueError("Invalid report format")

        seen.add(fmt)

        values = row["metricValues"]
        result = {"format": fmt}

        for metric, (key, field) in METRICS.items():
            amount = integer(
                values[metric][field],
                signed=(key == "earnings_micros")
            )

            result[key] = amount
            totals[key] += amount

        rows.append(result)

    return {
        "status": "ready",
        "source": "google_admob_network",
        "estimated": True,
        "currency": currency,
        "timezone": REPORT_TZ,
        "date_range": spec["dateRange"],
        "warnings_present": bool(
            footer.get("warnings")
        ) or count_mismatch,
        "row_count_mismatch": count_mismatch,
        "received_rows": len(raw_rows),
        "totals": totals,
        "formats": rows,
    }


def fetch_report(cfg, spec):
    token_response = requests.post(
        TOKEN_URL,
        data={
            "client_id": cfg["client_id"],
            "client_secret": cfg["client_secret"],
            "refresh_token": cfg["refresh_token"],
            "grant_type": "refresh_token",
        },
        timeout=(3, 8),
        allow_redirects=False,
    )

    token_response.raise_for_status()

    access_token = token_response.json()[
        "access_token"
    ]

    if not isinstance(access_token, str) \
            or not access_token:
        raise ValueError("Invalid token")

    response = requests.post(
        API_URL
        + "/accounts/"
        + cfg["publisher"]
        + "/networkReport:generate",
        headers={
            "Authorization": "Bearer " + access_token,
            "Accept": "application/json",
        },
        json={"reportSpec": spec},
        timeout=(3, 12),
        allow_redirects=False,
    )

    response.raise_for_status()

    return summarize(
        response.json(), cfg["app"], spec
    )


def get_report(days):
    if days not in (7, 30):
        raise ValueError("Unsupported report period")

    if os.getenv(
        "LIDYACHAT_ADMOB_REPORT_ENABLED",
        "false"
    ).lower() != "true":
        return {"status": "disabled"}

    cfg = settings()

    if not configured(cfg):
        return {"status": "not_configured"}

    spec = report_spec(cfg["app"], days)

    key = (
        cfg["app"],
        days,
        str(spec["dateRange"])
    )

    with _lock:
        now = time.monotonic()

        cached = _cache.get(key)

        if cached and cached[0] > now:
            return cached[1]

        try:
            result = fetch_report(cfg, spec)

            result["fetched_at"] = datetime.now(
                ZoneInfo("UTC")
            ).isoformat()

            ttl = CACHE_SECONDS

        except (
            requests.RequestException,
            ValueError,
            KeyError,
            TypeError,
            OverflowError
        ):
            # Never expose OAuth secrets or raw provider errors.
            result = {"status": "unavailable"}
            ttl = FAILURE_SECONDS

        _cache[key] = (
            time.monotonic() + ttl,
            result
        )

        if len(_cache) > 8:
            for old in list(_cache):
                if old != key:
                    _cache.pop(old, None)

        return result
