"""Stage microphone authorization. Never grants media itself."""

import time

from fastapi import HTTPException
from sqlalchemy import select

from .models import User
from .room_stage_models import (
    RoomStageMode,
    RoomStageJudge,
    RoomStageEntry
)
from .room_stage_mode import stage_mode_requested
from .room_stage_access import require_live_member
from .room_stage_queue import eligible


def stage_mic_entitled(db, room, user_id):
    if not stage_mode_requested(db, room.id):
        return False

    mode = db.get(
        RoomStageMode,
        room.id,
        populate_existing=True
    )

    if not mode or not mode.session_id:
        return False

    user = db.get(
        User, user_id,
        populate_existing=True
    )

    if user is None:
        return False

    try:
        require_live_member(db, room, user)
    except HTTPException as exc:
        if exc.status_code in (403, 404, 409, 410):
            return False
        raise

    if room.owner_id == user_id:
        return True

    judge = db.scalar(
        select(RoomStageJudge).where(
            RoomStageJudge.room_id == room.id,
            RoomStageJudge.session_id == mode.session_id,
            RoomStageJudge.user_id == user_id,
            RoomStageJudge.status == "accepted"
        ).execution_options(populate_existing=True)
    )

    if judge and eligible(db, room, judge):
        from .room_stage_judges import require_unblocked

        try:
            require_unblocked(db, room.owner_id, user_id)
        except HTTPException as exc:
            if exc.status_code == 403:
                return False
            raise

        return True

    artist = db.scalar(
        select(RoomStageEntry).where(
            RoomStageEntry.room_id == room.id,
            RoomStageEntry.session_id == mode.session_id,
            RoomStageEntry.user_id == user_id,
            RoomStageEntry.status == "performing",
            RoomStageEntry.deadline_at > int(time.time())
        ).execution_options(populate_existing=True)
    )

    return bool(
        artist and eligible(db, room, artist)
    )


def restrict_seat(db, room, user_id, seated):
    if not seated:
        return False

    if not stage_mode_requested(db, room.id):
        return True

    return stage_mic_entitled(db, room, user_id)
