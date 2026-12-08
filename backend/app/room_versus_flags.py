"""Disabled until explicitly approved for PostgreSQL."""

import os


def enabled(db):
    return (
        os.getenv("ROOM_VERSUS_ENABLED", "").lower()
        == "true"
        and db.get_bind().dialect.name == "postgresql"
    )
