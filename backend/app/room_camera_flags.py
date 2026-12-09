"""Camera feature disabled until explicit activation."""

import os


def enabled(db, environ=None):
    env = os.environ if environ is None else environ

    return (
        env.get("ROOM_CAMERA_ENABLED") == "true"
        and db.get_bind().dialect.name == "postgresql"
    )
