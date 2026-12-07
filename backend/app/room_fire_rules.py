from datetime import timedelta

GIFT_THRESHOLD = 1500

COOLDOWNS = {
    "followers": timedelta(hours=8),
    "normal": timedelta(hours=24),
}

TARGETS = {
    "normal": 10,
    "purple": 30,
}


def nonnegative(value):
    if type(value) is not int or value < 0:
        raise ValueError("invalid amount")
    return value


def credit_gifts(progress, rights, amount):
    progress = nonnegative(progress)
    rights = nonnegative(rights)
    amount = nonnegative(amount)

    if progress >= GIFT_THRESHOLD:
        raise ValueError("invalid progress")

    earned, remainder = divmod(
        progress + amount,
        GIFT_THRESHOLD,
    )

    return remainder, rights + earned


def consume_purple(rights):
    rights = nonnegative(rights)

    if rights == 0:
        raise ValueError("no purple fire rights")

    return rights - 1


def cooldown_remaining(kind, last, now):
    if kind not in COOLDOWNS:
        raise ValueError("invalid cooldown type")

    if last is None:
        return timedelta(0)

    return max(
        timedelta(0),
        last + COOLDOWNS[kind] - now,
    )


def count_arrival(
    kind, count, accepted, joined, duplicate
):
    target = TARGETS[kind]
    count = nonnegative(count)

    if count > target:
        raise ValueError("invalid count")

    if (
        accepted and joined
        and not duplicate
        and count < target
    ):
        count += 1

    return count, count == target
