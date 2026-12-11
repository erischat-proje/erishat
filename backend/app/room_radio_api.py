"""Authenticated room-scoped DJ Radio API."""

import re

from typing import Literal

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Response,
)

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    StrictStr,
)

from sqlalchemy.orm import Session

from .db import get_db
from .models import User

from . import room_radio_mode as modes
from . import room_radio_dj as dj
from . import room_radio_queue as queue
from . import room_radio_playback as playback
from . import room_radio_catalog as catalog

from .room_radio_access import require_room
from .room_radio_activation import activation_epoch


MAX_REVISION = (1 << 53) - 1


class Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ModeRequest(Request):
    active: StrictBool

    expected_epoch: StrictStr = Field(
        pattern=r"^[A-Za-z0-9_-]{16,64}$"
    )

    expected_revision: StrictInt = Field(
        ge=0, lt=MAX_REVISION
    )


class SessionRequest(Request):
    session_id: StrictStr = Field(
        pattern=r"^[a-f0-9]{32}$"
    )

    expected_revision: StrictInt = Field(
        ge=0, lt=MAX_REVISION
    )


class DJRequest(SessionRequest):
    user_id: StrictStr | None = Field(
        ...,
        min_length=1,
        max_length=64,
    )


class SongRequest(SessionRequest):
    title: StrictStr = Field(
        min_length=1,
        max_length=128,
    )

    artist: StrictStr = Field(
        default="",
        max_length=128,
    )


class DecisionRequest(SessionRequest):
    action: Literal[
        "approve",
        "reject",
        "cancel",
    ]


class PlaybackRequest(SessionRequest):
    action: Literal[
        "start",
        "pause",
        "resume",
        "seek",
        "stop",
    ]

    source_id: StrictStr | None = Field(
        default=None,
        pattern=r"^[A-Za-z0-9_-]{1,128}$",
    )

    position_ms: StrictInt | None = Field(
        default=None,
        ge=0,
        le=86400000,
    )

    request_id: StrictStr | None = Field(
        default=None,
        pattern=r"^[a-f0-9]{32}$",
    )


def validate_playback_command(
    action, source_id, position_ms,
    request_id=None,
):
    if request_id is not None and action != "start":
        raise HTTPException(
            422, "radio_unexpected_request"
        )

    if action == "start":
        if not source_id:
            raise HTTPException(
                422, "radio_source_required"
            )

        return

    if source_id is not None:
        raise HTTPException(
            422, "radio_unexpected_source"
        )

    if action == "seek":
        if position_ms is None:
            raise HTTPException(
                422, "radio_position_required"
            )

        return

    if action not in (
        "pause", "resume", "stop"
    ):
        raise HTTPException(
            422, "radio_invalid_playback_action"
        )

    if position_ms is not None:
        raise HTTPException(
            422, "radio_unexpected_position"
        )


def execute(db, action):
    try:
        result = action()
        db.commit()
        return result

    except Exception:
        db.rollback()
        raise


def media_for_playback(p, sources):
    if p.get("state") not in (
        "playing", "paused"
    ):
        return None

    source = sources.get(
        p.get("source_id")
    )

    if (
        source is None
        or source.get("approved") is not True
        or source.get("kind") != p.get("kind")
        or source.get("duration_ms") != p.get("duration_ms")
    ):
        return None

    return {
        "id": source["id"],
        "kind": source["kind"],
        "url": source["url"],
    }


def build_state(db, room, user):
    mode = modes.mode_view(
        db, room, user
    )

    if not mode["available"]:
        return {"available": False}

    result = {
        **mode,
        "can_control": False,
        "can_assign_dj": False,
        "dj_user_id": None,
        "queue": [],
        "pending": [],
        "sources": [],
        "catalog_available": False,
        "media": None,
        "playback": {
            "state": "idle",
            "server_time_ms":
                playback.server_now_ms(),
        },
    }

    if not mode["active"]:
        return result

    roles = queue.queue_view(
        db, room, user
    )

    current = playback.state_view(
        db, room, user
    )

    result.update(roles)

    result["playback"] = current[
        "playback"
    ]

    try:
        sources = catalog.load_catalog()

    except catalog.CatalogError:
        return result

    result["catalog_available"] = True

    result["sources"] = [
        catalog.public_view(source)
        for source in sources.values()
    ]

    result["media"] = media_for_playback(
        result["playback"],
        sources,
    )

    return result


def register_auth(current_user):

    def private(response: Response):
        response.headers[
            "Cache-Control"
        ] = "private, no-store"

        response.headers[
            "X-Content-Type-Options"
        ] = "nosniff"

    router = APIRouter(
        prefix="/v1/rooms/{room_id}/radio",
        tags=["room-radio"],
        dependencies=[Depends(private)],
    )

    @router.get("")
    def state(
        room_id: str,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        if not activation_epoch():
            return {"available": False}

        def action():
            room = require_room(
                db, room_id, user, lock=True
            )

            return build_state(
                db, room, user
            )

        return execute(db, action)

    @router.put("/mode")
    def mode(
        room_id: str,
        p: ModeRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        def action():
            room = require_room(
                db, room_id, user, lock=True
            )

            return modes.set_mode(
                db,
                room,
                user,
                p.active,
                p.expected_epoch,
                p.expected_revision,
            )

        return execute(db, action)

    @router.put("/dj")
    def assign_dj(
        room_id: str,
        p: DJRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        return execute(
            db,
            lambda: dj.set_dj(
                db,
                room_id,
                user,
                p.session_id,
                p.expected_revision,
                p.user_id,
            ),
        )

    @router.post("/requests")
    def request_song(
        room_id: str,
        p: SongRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        return execute(
            db,
            lambda: queue.request_song(
                db,
                room_id,
                user,
                p.session_id,
                p.expected_revision,
                p.title,
                p.artist,
            ),
        )

    @router.post(
        "/requests/{request_id}/decision"
    )
    def decide_request(
        room_id: str,
        request_id: str,
        p: DecisionRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        if not re.fullmatch(
            r"[a-f0-9]{32}", request_id
        ):
            raise HTTPException(
                422, "radio_invalid_request_id"
            )

        return execute(
            db,
            lambda: queue.change_request(
                db,
                room_id,
                user,
                p.session_id,
                p.expected_revision,
                request_id,
                p.action,
            ),
        )

    @router.post("/playback")
    def change_playback(
        room_id: str,
        p: PlaybackRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        validate_playback_command(
            p.action,
            p.source_id,
            p.position_ms,
            p.request_id,
        )

        return execute(
            db,
            lambda: playback.change_playback(
                db,
                room_id,
                user,
                p.session_id,
                p.expected_revision,
                p.action,
                source_id=p.source_id,
                position_ms=p.position_ms,
                request_id=p.request_id,
            ),
        )

    return router
