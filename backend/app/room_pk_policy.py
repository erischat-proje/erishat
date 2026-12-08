"""Pure rules shared by the future PK transaction and API layers."""
from datetime import datetime, timedelta, timezone

DURATIONS = (90, 180)
INVITE_SECONDS = 30
COUNTDOWN_SECONDS = 3
OPEN_STATES = ('pending', 'running')
MAX_SCORE = 2**63 - 1


def utc(value: datetime) -> datetime:
    # SQLite test databases can return naive UTC values.
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def validate_pair(left, right, seated_ids, duration):
    if type(duration) is not int or duration not in DURATIONS:
        raise ValueError('invalid_duration')
    if not left or not right or left == right:
        raise ValueError('invalid_pair')
    if not {left, right}.issubset(set(seated_ids)):
        raise ValueError('both_must_be_seated')


def invite_deadline(now):
    return utc(now) + timedelta(seconds=INVITE_SECONDS)


def battle_window(now, duration):
    if type(duration) is not int or duration not in DURATIONS:
        raise ValueError('invalid_duration')
    start = utc(now) + timedelta(seconds=COUNTDOWN_SECONDS)
    return start, start + timedelta(seconds=duration)


def eligible_event(start, end, occurred_at):
    return utc(start) <= utc(occurred_at) < utc(end)


def gift_points(total_price):
    if type(total_price) is not int or not 0 < total_price <= MAX_SCORE:
        raise ValueError('invalid_gift_value')
    return total_price


def outcome(left_score, right_score):
    if any(type(x) is not int or not 0 <= x <= MAX_SCORE for x in (left_score, right_score)):
        raise ValueError('invalid_score')
    if left_score == right_score:
        return 'no_contest' if left_score == 0 else 'draw'
    return 'left' if left_score > right_score else 'right'
