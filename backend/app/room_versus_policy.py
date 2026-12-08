"""Independent room-versus-room PK rules."""

from datetime import datetime, timedelta, timezone

DURATIONS = (90, 180, 300)
INVITE_SECONDS = 60
COUNTDOWN_SECONDS = 3
MAX_SCORE = 2**63 - 1


class VersusError(ValueError):
    pass


def utc(value: datetime):
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def validate_duration(duration):
    if type(duration) is not int or duration not in DURATIONS:
        raise VersusError("invalid_duration")
    return duration


def validate_rooms(left, right):
    for value in (left, right):
        if (
            type(value) is not str
            or not value
            or len(value) > 64
            or value != value.strip()
        ):
            raise VersusError("invalid_room")

    if left == right:
        raise VersusError("same_room")

    return tuple(sorted((left, right)))


def invite_deadline(now):
    return utc(now) + timedelta(seconds=INVITE_SECONDS)


def battle_window(now, duration):
    validate_duration(duration)
    start = utc(now) + timedelta(seconds=COUNTDOWN_SECONDS)
    return start, start + timedelta(seconds=duration)


def eligible_event(start, end, occurred_at):
    return utc(start) <= utc(occurred_at) < utc(end)


def add_points(current, amount):
    if type(current) is not int or not 0 <= current <= MAX_SCORE:
        raise VersusError("invalid_score")

    if type(amount) is not int or not 0 < amount <= MAX_SCORE:
        raise VersusError("invalid_gift_value")

    if current > MAX_SCORE - amount:
        raise VersusError("score_overflow")

    return current + amount


def outcome(left, right):
    for value in (left, right):
        if type(value) is not int or not 0 <= value <= MAX_SCORE:
            raise VersusError("invalid_score")

    if left == right:
        return "no_contest" if left == 0 else "draw"

    return "left" if left > right else "right"
