"""Charisma stays disabled until production approval."""

import os


def enabled(db):
    return (
        os.getenv(
            "ROOM_CHARISMA_ENABLED", ""
        ).lower() == "true"
        and db.get_bind().dialect.name == "postgresql"
    )
