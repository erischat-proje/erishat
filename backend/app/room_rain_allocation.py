"""Pure Coin rain allocation; no purchase, wallet or settlement side effects."""
from secrets import SystemRandom

PACKAGES = frozenset((480, 960, 4800, 9600))
MAX_WINNERS = 15
WEIGHTS_15 = (25, 22, 20, 18, 16, 15, 14, 13, 12, 10, 9, 8, 7, 6, 5)
_RNG = SystemRandom()


def reward_weights(count: int) -> tuple[int, ...]:
    if type(count) is not int or not 1 <= count <= MAX_WINNERS:
        raise ValueError("Invalid participant count")
    if count == 15:
        return WEIGHTS_15
    # 5 winners: 30/25/20/15/10. Other counts use descending n+1..2.
    return tuple(range(count + 1, 1, -1))


def allocate_coin_rain(pool: int, participant_ids: list[str]) -> dict[str, int]:
    """Allocate exactly the pool to distinct, already-authorized participants.

    Caller must supply an authoritative roster of at most 15 winners.
    A zero-participant result makes no refund or wallet decision.
    Persist the result exactly once before any future settlement; never reroll.
    """
    if type(pool) is not int or pool not in PACKAGES:
        raise ValueError("Invalid Coin package")
    if any(type(uid) is not str or not uid or uid.strip() != uid for uid in participant_ids):
        raise ValueError("Invalid participant ID")
    users = list(dict.fromkeys(participant_ids))
    if len(users) > MAX_WINNERS:
        raise ValueError("Winner selection required before allocation")
    if not users:
        return {}
    weights = reward_weights(len(users))
    denominator = sum(weights)
    shares = [pool * weight // denominator for weight in weights]
    remainder = pool - sum(shares)
    order = sorted(range(len(users)), key=lambda i: (-(pool * weights[i] % denominator), i))
    for i in order[:remainder]:
        shares[i] += 1
    _RNG.shuffle(users)
    return dict(zip(users, shares))
