"""Independent, fail-closed DJ Radio activation."""

import os
import re


def activation_epoch():
    enabled = os.getenv(
        "ROOM_RADIO_ENABLED", ""
    ).strip().lower()

    if enabled != "true":
        return None

    epoch = os.getenv("ROOM_RADIO_EPOCH", "")

    if not re.fullmatch(
        r"[A-Za-z0-9_-]{16,64}", epoch
    ):
        return None

    return epoch


def enabled():
    return activation_epoch() is not None
