"""Authenticated Cinema playback command endpoints."""

from typing import Literal

from fastapi import (
    Depends,
    HTTPException,
    Response,
)

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictInt,
    StrictFloat,
    StrictStr,
    model_validator,
)

from sqlalchemy.orm import Session

from .db import get_db
from .models import User
from .room_cinema_api import (
    PRIVATE_HEADERS,
    search_error,
)

from .room_cinema_activation import enabled
from .room_cinema_notifications import notify_after_commit
from .room_cinema_access import account_actor
from .room_cinema_dj import require_controller
from .room_cinema_playback_auth import authorize_playback

from .room_cinema_playback_store import (
    read_playback,
    apply_playback,
    require_epoch,
)

from .room_cinema_video import (
    verify_video_for_user,
)

from .room_cinema_youtube import CinemaYouTubeError
from .security_limits import enforce_limit


class CinemaPlaybackCommand(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        allow_inf_nan=False,
    )

    action: Literal[
        "load", "play", "pause", "seek", "clear"
    ]

    expected_epoch: StrictStr = Field(
        pattern=r"^[A-Za-z0-9_-]{16,64}$"
    )

    expected_revision: StrictInt = Field(
        ge=0,
        le=(1 << 63) - 1,
    )

    video_id: StrictStr | None = Field(
        default=None,
        pattern=r"^[A-Za-z0-9_-]{11}$",
    )

    position: StrictInt | StrictFloat | None = Field(
        default=None,
        ge=0,
        le=86400,
    )

    @model_validator(mode="after")
    def validate_command(self):
        if (self.action == "load") != (
            self.video_id is not None
        ):
            raise ValueError(
                "cinema_invalid_video_fields"
            )

        if (self.action == "seek") != (
            self.position is not None
        ):
            raise ValueError(
                "cinema_invalid_position_fields"
            )

        return self


def private_error(exc):
    return HTTPException(
        exc.status_code,
        exc.detail,
        headers={
            **(exc.headers or {}),
            **PRIVATE_HEADERS,
        },
    )


def playback_error(exc):
    code = str(exc)

    if code == "cinema_activation_unavailable":
        status = 503

    elif code in (
        "cinema_stale_activation",
        "cinema_stale_revision",
        "cinema_stale_controller",
        "cinema_no_video",
        "cinema_revision_exhausted",
    ):
        status = 409

    elif code in (
        "cinema_video_unavailable",
        "cinema_video_ineligible",
        "cinema_invalid_position",
        "cinema_invalid_duration",
        "cinema_position_past_end",
        "cinema_invalid_video",
    ):
        status = 422

    else:
        return HTTPException(
            500,
            "cinema_playback_failed",
            headers=PRIVATE_HEADERS,
        )

    return HTTPException(
        status,
        code,
        headers=PRIVATE_HEADERS,
    )


def require_enabled():
    if not enabled():
        raise HTTPException(
            404,
            "room_cinema_disabled",
            headers=PRIVATE_HEADERS,
        )


def register_playback(
    router, current_user, *, on_playback_changed=None
):

    @router.get("/playback")
    def playback(
        room_id: str,
        response: Response,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        response.headers.update(PRIVATE_HEADERS)

        try:
            require_enabled()

            return read_playback(
                db, room_id, user
            )

        except HTTPException as exc:
            raise private_error(exc) from None

        except ValueError as exc:
            raise playback_error(exc) from None

    @router.post("/playback")
    def command(
        room_id: str,
        payload: CinemaPlaybackCommand,
        response: Response,
        db: Session = Depends(get_db),
        user: User = Depends(current_user),
    ):
        response.headers.update(PRIVATE_HEADERS)

        try:
            require_enabled()

            actor_id = str(user.id)

            enforce_limit(
                account_actor(actor_id),
                "cinema_playback_command",
                60,
                60,
            )

            if require_epoch() != payload.expected_epoch:
                raise ValueError(
                    "cinema_stale_activation"
                )

            canonical_id = room_id
            verified_duration = None
            controller_stamp = None

            if payload.action == "load":
                room, controller_stamp = authorize_playback(
                    db, room_id, user
                )

                canonical_id = str(room.id)

                # Never retain a room lock during
                # an external YouTube request.
                db.rollback()

                verified = verify_video_for_user(
                    actor_id,
                    payload.video_id,
                )

                verified_duration = verified[
                    "duration_seconds"
                ]

            # Authorization and revision are checked
            # again after the external request.
            result = apply_playback(
                db,
                canonical_id,
                user,
                action=payload.action,
                expected_epoch=payload.expected_epoch,
                expected_revision=payload.expected_revision,
                video_id=payload.video_id,
                position=payload.position,
                duration_seconds=verified_duration,
                expected_controller=controller_stamp,
            )

            require_controller(
                db, result["room_id"], user
            )

            db.commit()

            notify_after_commit(
                on_playback_changed,
                result["room_id"],
            )

            return result

        except CinemaYouTubeError as exc:
            db.rollback()
            raise search_error(exc) from None

        except HTTPException as exc:
            db.rollback()
            raise private_error(exc) from None

        except ValueError as exc:
            db.rollback()
            raise playback_error(exc) from None

        except Exception:
            db.rollback()
            raise
