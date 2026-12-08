"""Pure server-side charisma rules."""

from datetime import datetime, timedelta, timezone

DURATIONS = (0, 15, 30, 60, 120, 180)
MAX_SCORE = 2**63 - 1


class CharismaError(ValueError):
    pass


def utc(value):
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def validate_duration(minutes):
    if type(minutes) is not int or minutes not in DURATIONS:
        raise CharismaError("invalid_charisma_duration")
    return minutes


def round_window(now, minutes):
    minutes = validate_duration(minutes)
    start = utc(now)
    end = None if minutes == 0 else (
        start + timedelta(minutes=minutes)
    )
    return start, end


def is_active(start, end, now):
    now = utc(now)
    return utc(start) <= now and (
        end is None or now < utc(end)
    )


def remaining_seconds(end, now):
    if end is None:
        return None

    from math import ceil

    return max(
        0,
        ceil((utc(end) - utc(now)).total_seconds()),
    )


def add_points(current, value):
    if type(current) is not int or not 0 <= current <= MAX_SCORE:
        raise CharismaError("invalid_charisma_score")

    if type(value) is not int or not 0 < value <= MAX_SCORE:
        raise CharismaError("invalid_charisma_value")

    if current > MAX_SCORE - value:
        raise CharismaError("charisma_score_overflow")

    return current + value
