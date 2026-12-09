"""Authenticated room-scoped YouTube Cinema API."""

import os
import re

from datetime import datetime, timedelta, timezone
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
    StrictStr,
)

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import User

from .room_models import (
    RoomMember,
    RoomLivePresence,
)

from .room_cinema_core import search_parameters
from .room_cinema_access import search_for_user
from .room_cinema_youtube import CinemaYouTubeError


PRIVATE_HEADERS = {
    "Cache-Control": "no-store, private",
}


def enabled():
    return os.getenv(
        "ROOM_CINEMA_ENABLED", ""
    ).strip().lower() == "true"


def youtube_configured():
    return bool(re.fullmatch(
        r"[A-Za-z0-9_-]{20,128}",
        os.getenv("YOUTUBE_DATA_API_KEY", ""),
    ))


class CinemaSearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: StrictStr = Field(
        min_length=2,
        max_length=500,
    )

    category: Literal[
        "all",
        "film",
        "music",
        "entertainment",
    ] = "all"

    language: Literal["tr", "az"] = "tr"


def require_room(db, identifier, user, *, lock=False):
    from .room_routes import (
        lookup_room_or_404,
        require_sfu_member,
    )

    from . import couple_gifts

    if not enabled():
        raise HTTPException(
            404,
            "room_cinema_disabled",
            headers=PRIVATE_HEADERS,
        )

    room = lookup_room_or_404(
        db,
        identifier,
    )


    if lock:
        from .seat_workflow import lock_room

        room = lock_room(db, room)

        if room is None:
            raise HTTPException(
                404,
                "room_not_found",
                headers=PRIVATE_HEADERS,
            )

    if (
        room.id.startswith("couple_")
        or couple_gifts.room_house(db, room.id)
    ):
        raise HTTPException(
            409,
            "cinema_room_unsupported",
            headers=PRIVATE_HEADERS,
        )

    require_sfu_member(
        db,
        room,
        user,
    )

    cutoff = (
        datetime.now(timezone.utc)
        - timedelta(seconds=48)
    )

    present = db.scalar(
        select(RoomLivePresence.user_id)
        .join(
            RoomMember,
            (
                RoomMember.room_id
                == RoomLivePresence.room_id
            )
            & (
                RoomMember.user_id
                == RoomLivePresence.user_id
            ),
        )
        .where(
            RoomLivePresence.room_id == room.id,
            RoomLivePresence.user_id == user.id,
            RoomLivePresence.last_seen_at >= cutoff,
            RoomMember.ghost.is_(False),
        )
        .limit(1)
    )

    if not room.is_active or present is None:
        raise HTTPException(
            403,
            "cinema_live_member_required",
            headers=PRIVATE_HEADERS,
        )

    return room


def search_error(error):
    code = str(error)

    if code == "cinema_search_in_progress":
        return HTTPException(
            409,
            code,
            headers={
                **PRIVATE_HEADERS,
                "Retry-After": "2",
            },
        )

    if code in (
        "cinema_quota_exhausted",
        "cinema_youtube_rate_limited",
    ):
        return HTTPException(
            429,
            code,
            headers=PRIVATE_HEADERS,
        )

    if code in (
        "cinema_youtube_not_configured",
        "cinema_youtube_access_denied",
    ):
        return HTTPException(
            503,
            "cinema_search_unavailable",
            headers=PRIVATE_HEADERS,
        )

    return HTTPException(
        503,
        "cinema_search_unavailable",
        headers=PRIVATE_HEADERS,
    )



class CinemaDJRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_id: StrictStr | None = Field(
        ...,
        min_length=1,
        max_length=64,
    )


def register_auth(current_user, *, on_playback_changed=None):

    router = APIRouter(
        prefix="/v1/rooms/{room_id}/cinema",
        tags=["room-cinema"],
    )

    @router.get("")
    def state(
        room_id: str,
        response: Response,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        response.headers.update(PRIVATE_HEADERS)

        if not enabled():
            return {
                "enabled": False,
                "search_available": False,
            }

        room = require_room(
            db,
            room_id,
            user,
        )

        return {
            "enabled": True,
            "room_id": room.id,
            "search_available": youtube_configured(),
        }

    from pydantic import StrictBool, StrictInt
    from .room_cinema_mode import mode_view, set_mode, mode_enabled

    class CinemaModeRequest(BaseModel):
        model_config = ConfigDict(extra="forbid")

        active: StrictBool
        expected_epoch: StrictStr = Field(
            pattern=r"^[A-Za-z0-9_-]{16,64}$"
        )
        expected_revision: StrictInt = Field(
            ge=0, lt=(1 << 63) - 1
        )

    @router.get("/mode")
    def get_mode(
        room_id: str,
        response: Response,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        response.headers.update(PRIVATE_HEADERS)

        room = require_room(db, room_id, user)

        if not mode_enabled():
            return {
                "available": False,
                "room_id": room.id,
            }

        return mode_view(db, room, user)

    @router.put("/mode")
    def update_mode(
        room_id: str,
        payload: CinemaModeRequest,
        response: Response,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        response.headers.update(PRIVATE_HEADERS)

        try:
            room = require_room(
                db, room_id, user, lock=True
            )

            result = set_mode(
                db, room, user,
                payload.active,
                payload.expected_epoch,
                payload.expected_revision,
            )

            db.commit()
            return result

        except Exception:
            db.rollback()
            raise

    @router.post("/search")
    def search(
        room_id: str,
        payload: CinemaSearchRequest,
        response: Response,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        response.headers.update(PRIVATE_HEADERS)

        room = require_room(
            db,
            room_id,
            user,
        )

        if mode_enabled():
            from .room_cinema_dj import require_controller
            room = require_controller(
                db, room.id, user
            )

        if not youtube_configured():
            raise HTTPException(
                503,
                "cinema_search_unavailable",
                headers=PRIVATE_HEADERS,
            )

        try:
            search_parameters(
                payload.query,
                payload.category,
                payload.language,
            )

        except ValueError:
            raise HTTPException(
                422,
                "cinema_invalid_search",
                headers=PRIVATE_HEADERS,
            ) from None

        actor_id = str(user.id)
        canonical_room_id = str(room.id)

        # Do not keep a room transaction open while
        # waiting for the external YouTube API.
        db.rollback()

        try:
            results = search_for_user(
                actor_id,
                payload.query,
                payload.category,
                payload.language,
            )

        except CinemaYouTubeError as exc:
            raise search_error(exc) from None

        # Recheck access after the upstream request.
        # A user may have left or been banned.
        require_room(
            db,
            canonical_room_id,
            user,
        )

        if mode_enabled():
            from .room_cinema_dj import require_controller
            require_controller(
                db, canonical_room_id, user
            )

        return {
            "room_id": canonical_room_id,
            "results": results,
            "count": len(results),
        }


    @router.get("/roles")
    def roles(
        room_id: str,
        response: Response,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        from .room_cinema_dj import role_view

        response.headers.update(PRIVATE_HEADERS)

        room = require_room(
            db, room_id, user
        )

        return {
            "room_id": room.id,
            **role_view(db, room, user),
        }

    @router.put("/dj")
    def update_dj(
        room_id: str,
        payload: CinemaDJRequest,
        response: Response,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        from .room_cinema_dj import set_dj

        response.headers.update(PRIVATE_HEADERS)

        try:
            result = set_dj(
                db,
                room_id,
                user,
                payload.user_id,
            )

            db.commit()

            return result

        except HTTPException as exc:
            db.rollback()

            raise HTTPException(
                status_code=exc.status_code,
                detail=exc.detail,
                headers={
                    **PRIVATE_HEADERS,
                    **(exc.headers or {}),
                },
            ) from None

        except Exception:
            db.rollback()
            raise

    from .room_cinema_playback_api import register_playback

    register_playback(
        router, current_user,
        on_playback_changed=on_playback_changed,
    )

    return router
