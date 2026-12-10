"""Authenticated LidyaChat Stage API."""

import time

from typing import Literal

from fastapi import (
    APIRouter, Depends, HTTPException, Response
)

from pydantic import (
    BaseModel, ConfigDict, Field,
    StrictBool, StrictInt, StrictStr
)

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import User

from . import room_stage_mode as modes
from . import room_stage_queue as queue
from . import room_stage_judges as judges
from . import room_stage_performance as performance
from . import room_stage_reactions as reactions
from . import room_stage_rankings as ranking

from .room_stage_access import require_room
from .room_stage_models import RoomStageEntry


class Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ModeRequest(Request):
    active: StrictBool
    expected_epoch: StrictStr = Field(
        pattern=r"^[A-Za-z0-9_-]{16,64}$"
    )
    expected_revision: StrictInt = Field(
        ge=0, lt=(1 << 63)-1
    )


class SessionRequest(Request):
    session_id: StrictStr = Field(
        pattern=r"^[a-f0-9]{32}$"
    )


class RevisionRequest(SessionRequest):
    expected_revision: StrictInt = Field(
        ge=0, lt=(1 << 63)-1
    )


class EntryRequest(SessionRequest):
    entry_id: StrictStr = Field(
        pattern=r"^[a-f0-9]{32}$"
    )


class DecisionRequest(EntryRequest):
    accept: StrictBool


class VoteRequest(EntryRequest):
    score: StrictInt = Field(ge=1, le=5)


class JudgeInvite(SessionRequest):
    slot: StrictInt = Field(ge=1, le=3)
    user_id: StrictStr = Field(
        min_length=1, max_length=64
    )


class JudgeResponse(SessionRequest):
    slot: StrictInt = Field(ge=1, le=3)
    invite_id: StrictStr = Field(
        pattern=r"^[a-f0-9]{32}$"
    )
    accept: StrictBool


class JudgeRemove(RevisionRequest):
    slot: StrictInt = Field(ge=1, le=3)


def execute(db, identifier, user, action):
    try:
        room = require_room(
            db, identifier, user, lock=True
        )
        result = action(room)
        db.commit()
        return result
    except Exception:
        db.rollback()
        raise


def check_revision(db, room, payload):
    mode = queue.require_session(
        db, room, payload.session_id
    )

    if mode.revision != payload.expected_revision:
        raise HTTPException(
            409, "stage_stale_revision"
        )


def stage_view(db, room, user):
    state = modes.mode_view(db, room, user)

    if not state.get("active"):
        return state

    sid = state["session_id"]

    current = performance.state_view(
        db, room, user, sid
    )

    latest = db.scalar(
        select(RoomStageEntry)
        .where(
            RoomStageEntry.room_id == room.id,
            RoomStageEntry.session_id == sid,
            RoomStageEntry.status == "completed",
            RoomStageEntry.ended_at.is_not(None)
        )
        .order_by(
            RoomStageEntry.ended_at.desc(),
            RoomStageEntry.id.desc()
        ).limit(1)
    )

    view = {
        **state,
        "host_user_id": room.owner_id,
        "server_time": int(time.time()),
        "queue": queue.queue_view(
            db, room, user, sid
        ),
        "judges": judges.jury_view(
            db, room, user, sid
        ),
        "performance": current,
        "reactions": (
            reactions.reaction_view(
                db, room, user,
                sid, current["entry_id"]
            ) if current else None
        ),
        "recent_voting": (
            reactions.reaction_view(
                db, room, user, sid, latest.id
            ) if latest else None
        )
    }

    visible_ids = set()

    def add_visible(entry):
        if isinstance(entry, dict):
            uid = entry.get("user_id")
            if isinstance(uid, str) and uid:
                visible_ids.add(uid)

    add_visible(view.get("performance"))

    for entry in view.get("queue") or []:
        add_visible(entry)

    for entry in view.get("judges") or []:
        if entry.get("status") == "accepted":
            add_visible(entry)

    view["names"] = {}
    view["avatars"] = {}

    if visible_ids:
        rows = db.execute(
            select(
                User.id,
                User.nickname,
                User.avatar,
                User.avatar_asset
            )
            .where(User.id.in_(visible_ids))
        ).all()

        view["names"] = {
            str(uid): nickname
            for uid, nickname, avatar, asset in rows
            if nickname
        }

        view["avatars"] = {
            str(uid): {
                "avatar": avatar,
                "avatar_asset": asset
            }
            for uid, nickname, avatar, asset in rows
            if avatar or asset
        }

    return view


def register_auth(current_user):

    def private(response: Response):
        response.headers["Cache-Control"] = (
            "no-store, private"
        )

    router = APIRouter(
        prefix="/v1/rooms/{room_id}/stage",
        tags=["room-stage"],
        dependencies=[Depends(private)]
    )

    @router.get("")
    def state(
        room_id: str,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        if not modes.activation_epoch():
            return {"available": False}

        room = require_room(db, room_id, user)
        return stage_view(db, room, user)

    @router.put("/mode")
    def mode(
        room_id: str, p: ModeRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        return execute(
            db, room_id, user,
            lambda room: modes.set_mode(
                db, room, user, p.active,
                p.expected_epoch, p.expected_revision
            )
        )

    @router.post("/sync")
    def sync(
        room_id: str, p: SessionRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        def action(room):
            performance.reconcile(
                db, room, p.session_id
            )
            return stage_view(db, room, user)

        return execute(db, room_id, user, action)

    @router.post("/apply")
    def apply(
        room_id: str, p: SessionRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        return execute(
            db, room_id, user,
            lambda room: queue.apply(
                db, room, user, p.session_id
            )
        )

    @router.post("/decision")
    def decide(
        room_id: str, p: DecisionRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        return execute(
            db, room_id, user,
            lambda room: queue.decide(
                db, room, user, p.session_id,
                p.entry_id, p.accept
            )
        )

    @router.post("/judges/invite")
    def invite(
        room_id: str, p: JudgeInvite,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        return execute(
            db, room_id, user,
            lambda room: judges.invite(
                db, room, user, p.session_id,
                p.slot, p.user_id
            )
        )

    @router.post("/judges/respond")
    def respond(
        room_id: str, p: JudgeResponse,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        return execute(
            db, room_id, user,
            lambda room: judges.respond(
                db, room, user, p.session_id,
                p.slot, p.invite_id, p.accept
            )
        )

    @router.post("/judges/remove")
    def remove(
        room_id: str, p: JudgeRemove,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        def action(room):
            check_revision(db, room, p)
            return judges.remove(
                db, room, user,
                p.session_id, p.slot
            )

        return execute(db, room_id, user, action)

    @router.post("/performance/start")
    def start(
        room_id: str, p: RevisionRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        def action(room):
            check_revision(db, room, p)
            return performance.start_next(
                db, room, user, p.session_id
            )

        return execute(db, room_id, user, action)

    @router.post("/performance/finish")
    def finish(
        room_id: str, p: EntryRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        return execute(
            db, room_id, user,
            lambda room: performance.finish(
                db, room, user,
                p.session_id, p.entry_id
            )
        )

    @router.post("/vote")
    def vote(
        room_id: str, p: VoteRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        return execute(
            db, room_id, user,
            lambda room: reactions.vote(
                db, room, user,
                p.session_id, p.entry_id, p.score
            )
        )

    @router.post("/applause")
    def applaud(
        room_id: str, p: EntryRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        return execute(
            db, room_id, user,
            lambda room: reactions.applaud(
                db, room, user,
                p.session_id, p.entry_id
            )
        )

    @router.get("/rankings")
    def rankings(
        room_id: str,
        period: Literal[
            "daily", "weekly", "monthly"
        ] = "daily",
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        room = require_room(db, room_id, user)

        return ranking.rankings(
            db, room, user, period
        )

    return router
