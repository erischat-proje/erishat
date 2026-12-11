"""Independent fail-closed Quiz activation."""

import os
import re


def activation_epoch():
    if os.getenv(
        "ROOM_QUIZ_ENABLED", ""
    ).strip().lower() != "true":
        return None

    epoch = os.getenv("ROOM_QUIZ_EPOCH", "")

    if not re.fullmatch(
        r"[A-Za-z0-9_-]{16,64}", epoch
    ):
        return None

    return epoch


def enabled():
    return activation_epoch() is not None
