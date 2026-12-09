"""Explicit Cinema activation generation."""

import os
import re


def enabled():
    return os.getenv(
        "ROOM_CINEMA_ENABLED", ""
    ).strip().lower() == "true"


def activation_epoch():
    value = os.getenv(
        "ROOM_CINEMA_ACTIVATION_EPOCH", ""
    ).strip()

    if not re.fullmatch(
        r"[A-Za-z0-9_-]{16,64}", value
    ):
        return None

    return value
