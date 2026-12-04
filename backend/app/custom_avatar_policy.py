"""Paid custom avatar entitlement policy."""

from datetime import datetime, timezone
from calendar import monthrange
from types import MappingProxyType

PRICES = MappingProxyType({
    1: 3500,
    3: 10000,
    6: 28000,
    12: 50000,
})


def quote(months):
    if type(months) is not int or months not in PRICES:
        raise ValueError("Invalid rental duration")
    return PRICES[months]


def aware(value):
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def active(expires_at, now=None):
    now = now or datetime.now(timezone.utc)
    return bool(
        expires_at and aware(expires_at) > now
    )


def next_expiry(expires_at, months, now=None):
    quote(months)
    now = now or datetime.now(timezone.utc)

    start = (
        aware(expires_at)
        if active(expires_at, now)
        else now
    )

    month = start.month - 1 + months
    year = start.year + month // 12
    month = month % 12 + 1

    return start.replace(
        year=year,
        month=month,
        day=min(
            start.day,
            monthrange(year, month)[1],
        ),
    )
