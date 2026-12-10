"""Stage jury service. Caller holds canonical room lock."""

import time
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select

from .models import User
from .platform_models import UserBlock
from .room_stage_models import RoomStageJudge
from .room_stage_access import require_live_member
from .room_stage_queue import require_session, eligible
from .room_cinema_revocation import revision_snapshot

INVITE_TTL = 60


def require_owner(db, room, user):
    require_live_member(db, room, user)

    if room.owner_id != user.id:
        raise HTTPException(403, "stage_owner_required")


def require_unblocked(db, first, second):
    blocked = db.scalar(
        select(UserBlock.id).where(
            (
                (UserBlock.blocker_id == first)
                & (UserBlock.blocked_id == second)
            ) | (
                (UserBlock.blocker_id == second)
                & (UserBlock.blocked_id == first)
            )
        ).limit(1)
    )

    if blocked is not None:
        raise HTTPException(
            403, "stage_judge_unavailable"
        )


def valid_slot(slot):
    if type(slot) is not int or not 1 <= slot <= 3:
        raise HTTPException(422, "stage_invalid_judge_slot")


def judge_view(row):
    return {
        "slot": row.slot,
        "user_id": row.user_id,
        "status": row.status
    }


def invite(db, room, actor, session_id, slot, target_id):
    require_owner(db, room, actor)
    valid_slot(slot)

    mode = require_session(db, room, session_id)

    if target_id == actor.id:
        raise HTTPException(409, "stage_owner_is_host")

    snapshot = revision_snapshot(
        db, room.id, target_id
    )

    target = db.get(
        User, target_id,
        populate_existing=True
    )

    if target is None:
        raise HTTPException(404, "stage_judge_unavailable")

    member = require_live_member(db, room, target)

    require_unblocked(db, actor.id, target.id)

    row = db.get(
        RoomStageJudge, (room.id, slot),
        populate_existing=True
    )

    if row is not None:
        raise HTTPException(409, "stage_judge_slot_occupied")

    duplicate = db.scalar(
        select(RoomStageJudge.slot).where(
            RoomStageJudge.room_id == room.id,
            RoomStageJudge.user_id == target_id
        )
    )

    if duplicate is not None:
        raise HTTPException(409, "stage_judge_duplicate")

    row = RoomStageJudge(
        room_id=room.id,
        session_id=session_id,
        slot=slot,
        user_id=target.id,
        invite_id=uuid4().hex,
        status="pending",
        member_id=member.id,
        member_joined_at=member.joined_at,
        revocation_snapshot=snapshot,
        expires_at=int(time.time())+INVITE_TTL
    )

    db.add(row)
    mode.revision += 1
    db.flush()

    return judge_view(row)


def respond(db, room, user, session_id,
            slot, invite_id, accept):

    require_live_member(db, room, user)
    valid_slot(slot)

    mode = require_session(db, room, session_id)

    row = db.get(
        RoomStageJudge, (room.id, slot),
        populate_existing=True
    )

    if (
        row is None
        or row.session_id != session_id
        or row.user_id != user.id
        or row.invite_id != invite_id
    ):
        raise HTTPException(404, "stage_invite_not_found")

    if row.status == "accepted" and accept:
        if not eligible(db, room, row):
            raise HTTPException(409, "stage_judge_unavailable")
        return judge_view(row)

    if row.status != "pending":
        raise HTTPException(409, "stage_invalid_transition")

    if row.expires_at <= int(time.time()):
        raise HTTPException(409, "stage_invite_expired")

    if not eligible(db, room, row):
        raise HTTPException(409, "stage_judge_unavailable")

    if accept:
        require_unblocked(db, room.owner_id, user.id)
        row.status = "accepted"
        result = judge_view(row)
    else:
        db.delete(row)
        result = {"slot": slot, "status": "rejected"}

    mode.revision += 1
    db.flush()

    return result


def remove(db, room, actor, session_id, slot):
    require_live_member(db, room, actor)
    valid_slot(slot)

    mode = require_session(db, room, session_id)

    row = db.get(
        RoomStageJudge, (room.id, slot),
        populate_existing=True
    )

    if row is None or row.session_id != session_id:
        raise HTTPException(404, "stage_judge_not_found")

    if actor.id not in (room.owner_id, row.user_id):
        raise HTTPException(403, "stage_access_denied")

    db.delete(row)
    mode.revision += 1
    db.flush()

    return {"slot": slot, "status": "empty"}


def jury_view(db, room, user, session_id):
    require_session(db, room, session_id)
    require_live_member(db, room, user)

    rows = db.scalars(
        select(RoomStageJudge).where(
            RoomStageJudge.room_id == room.id,
            RoomStageJudge.session_id == session_id
        )
    ).all()

    result = []

    for slot in (1, 2, 3):
        row = next(
            (r for r in rows if r.slot == slot),
            None
        )

        if row is None:
            result.append({
                "slot": slot,
                "status": "empty"
            })
            continue

        if not eligible(db, room, row) or (
            row.status == "pending"
            and row.expires_at <= int(time.time())
        ):
            result.append({
                "slot": slot,
                "status": "unavailable"
            })
            continue

        if row.status == "pending":
            if user.id == row.user_id:
                result.append({
                    **judge_view(row),
                    "invite_id": row.invite_id,
                    "expires_at": row.expires_at
                })
            elif user.id == room.owner_id:
                result.append(judge_view(row))
            else:
                result.append({
                    "slot": slot,
                    "status": "reserved"
                })
            continue

        result.append(judge_view(row))

    return result
