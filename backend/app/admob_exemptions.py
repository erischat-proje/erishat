"""Server-authorized passive advertisement exemptions.

Rewarded advertisements are intentionally unaffected.
"""

import os

from . import vip_membership
from . import nobility_policy


def threshold(name, maximum):
    raw = os.getenv(name, "1").strip()

    if raw not in {
        str(n) for n in range(maximum + 1)
    }:
        return None

    return int(raw)


def disabled(policy, reason):
    return {
        **policy,
        "enabled": False,
        "mode": "disabled",
        "reason": reason,
    }


def apply_passive_exemptions(db, user, policy):
    if not policy.get("enabled"):
        return policy

    if not user.is_active:
        return disabled(
            policy, "inactive_account"
        )

    vip_min = threshold(
        "LIDYACHAT_ADMOB_VIP_EXEMPT_MIN",
        12
    )

    nobility_min = threshold(
        "LIDYACHAT_ADMOB_NOBILITY_EXEMPT_MIN",
        4
    )

    # Invalid configuration must not expose ads.
    if vip_min is None or nobility_min is None:
        return disabled(
            policy, "configuration_invalid"
        )

    if vip_min:
        membership = vip_membership.status_view(
            db, user.id
        )

        level = membership.get("level")

        if type(level) is not int \
                or not 0 <= level <= 12:
            return disabled(
                policy, "membership_unavailable"
            )

        # Persist existing VIP cycle settlement,
        # using the established membership engine.
        db.commit()

        if level >= vip_min:
            return disabled(
                policy, "vip_exempt"
            )

    if nobility_min:
        rank = nobility_policy.active_rank(
            db, user.id
        )

        if type(rank) is not int \
                or not 0 <= rank <= 4:
            return disabled(
                policy, "membership_unavailable"
            )

        if rank >= nobility_min:
            return disabled(
                policy, "nobility_exempt"
            )

    return policy
