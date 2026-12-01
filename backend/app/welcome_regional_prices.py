"""Server-authoritative regional welcome prices."""
import os

AZN_PRICES = {
    "bronze": 349,
    "silver": 849,
    "gold": 1699,
}


def enabled():
    return os.getenv(
        "LIDYACHAT_WELCOME_AZN_ENABLED", "false"
    ).strip().lower() == "true"


def regional_catalog(tier):
    if not enabled():
        return {}

    return {
        "azn_price_qepik": AZN_PRICES[tier],
    }


def regional_grant(tier):
    if not enabled():
        return {}

    return {
        "azn_price_micros": AZN_PRICES[tier] * 10000,
    }
