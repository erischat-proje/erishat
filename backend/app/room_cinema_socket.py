"""Read-only Cinema synchronization on the room socket."""

from fastapi import HTTPException

from .db import SessionLocal
from .models import User
from .room_cinema_activation import enabled
from .room_cinema_playback_store import read_playback


SYNC_INTERVAL = 2.0


def cinema_message(data):
    if not isinstance(data, dict):
        return False

    kind = data.get("type")

    return (
        isinstance(kind, str)
        and kind.startswith("cinema_")
    )


class CinemaSocketGate:
    """Per-connection request validation and throttling."""

    def __init__(self):
        self.last_sync = float("-inf")

    def accept(self, data, now):
        if data != {"type": "cinema_sync"}:
            return False

        if now - self.last_sync < SYNC_INTERVAL:
            return False

        self.last_sync = now

        return True


def sync_error(code):
    return {
        "type": "cinema_sync_error",
        "code": code,
    }


def read_socket_state(
    room_id,
    user_id,
    *,
    sessions=SessionLocal,
):
    if not enabled():
        return sync_error(
            "cinema_disabled"
        )

    try:
        with sessions() as db:
            user = db.get(User, user_id)

            if user is None or not user.is_active:
                return sync_error(
                    "cinema_access_denied"
                )

            state = read_playback(
                db, room_id, user
            )

            if state["room_id"] != room_id:
                return sync_error(
                    "cinema_access_denied"
                )

            return {
                "type": "cinema_state",
                "state": state,
            }

    except HTTPException:
        return sync_error(
            "cinema_access_denied"
        )

    except ValueError:
        return sync_error(
            "cinema_sync_unavailable"
        )
