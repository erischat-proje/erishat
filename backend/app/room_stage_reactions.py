"""Free Stage voting and applause under canonical room lock."""

import time

from fastapi import HTTPException
from sqlalchemy import select, func

from .room_stage_models import (
    RoomStageEntry,
    RoomStageVote,
    RoomStageApplause
)

from .room_stage_access import require_live_member
from .room_stage_queue import require_session, eligible

from .room_stage_gifts import gift_summary

VOTE_GRACE_SECONDS = 30


def require_entry(db, room, user, session_id, entry_id):
    require_live_member(db, room, user)
    require_session(db, room, session_id)

    entry = db.get(
        RoomStageEntry,
        entry_id,
        populate_existing=True
    )

    if (
        entry is None
        or entry.room_id != room.id
        or entry.session_id != session_id
        or entry.status not in (
            "performing", "completed"
        )
    ):
        raise HTTPException(
            404, "stage_entry_not_found"
        )

    return entry


def live_performance(entry, now):
    return bool(
        entry.status == "performing"
        and entry.started_at is not None
        and entry.deadline_at is not None
        and entry.started_at <= now < entry.deadline_at
    )


def voting_open(entry, now):
    if live_performance(entry, now):
        return True

    return bool(
        entry.status == "completed"
        and entry.ended_at is not None
        and entry.ended_at <= now
        < entry.ended_at + VOTE_GRACE_SECONDS
    )


def vote(db, room, user, session_id, entry_id, score):
    if type(score) is not int or not 1 <= score <= 5:
        raise HTTPException(
            422, "stage_invalid_score"
        )

    entry = require_entry(
        db, room, user, session_id, entry_id
    )

    if entry.user_id == user.id:
        raise HTTPException(
            403, "stage_self_vote_denied"
        )

    now = int(time.time())

    if not voting_open(entry, now):
        raise HTTPException(
            409, "stage_voting_closed"
        )

    if (
        entry.status == "performing"
        and not eligible(db, room, entry)
    ):
        raise HTTPException(
            409, "stage_artist_unavailable"
        )

    existing = db.get(
        RoomStageVote, (entry.id, user.id)
    )

    if existing is not None:
        if existing.score != score:
            raise HTTPException(
                409, "stage_vote_already_cast"
            )

        return {"voted": True, "score": score}

    db.add(RoomStageVote(
        entry_id=entry.id,
        voter_id=user.id,
        score=score,
        created_at=now
    ))

    db.flush()

    return {"voted": True, "score": score}


def applaud(db, room, user, session_id, entry_id):
    entry = require_entry(
        db, room, user, session_id, entry_id
    )

    if entry.user_id == user.id:
        raise HTTPException(
            403, "stage_self_applause_denied"
        )

    now = int(time.time())

    if (
        not live_performance(entry, now)
        or not eligible(db, room, entry)
    ):
        raise HTTPException(
            409, "stage_applause_closed"
        )

    existing = db.get(
        RoomStageApplause,
        (entry.id, user.id)
    )

    if existing is None:
        db.add(RoomStageApplause(
            entry_id=entry.id,
            user_id=user.id,
            created_at=now
        ))

        db.flush()

    return {"applauded": True}


def reaction_view(db, room, user,
                  session_id, entry_id):

    entry = require_entry(
        db, room, user, session_id, entry_id
    )

    applause_count = db.scalar(
        select(func.count())
        .select_from(RoomStageApplause)
        .where(RoomStageApplause.entry_id == entry.id)
    ) or 0

    vote_count, total_score = db.execute(
        select(
            func.count(RoomStageVote.voter_id),
            func.coalesce(func.sum(RoomStageVote.score), 0)
        ).where(RoomStageVote.entry_id == entry.id)
    ).one()

    own_vote = db.get(
        RoomStageVote, (entry.id, user.id)
    )

    own_applause = db.get(
        RoomStageApplause, (entry.id, user.id)
    )

    now = int(time.time())

    open_now = voting_open(entry, now)

    if entry.status == "performing":
        open_now = (
            open_now and eligible(db, room, entry)
        )

    final = bool(
        entry.status == "completed"
        and entry.ended_at is not None
        and now >= entry.ended_at + VOTE_GRACE_SECONDS
    )

    return {
        "entry_id": entry.id,
        **gift_summary(db, entry, now),
        "applause_count": int(applause_count),
        "vote_count": int(vote_count),
        "my_vote": own_vote.score if own_vote else None,
        "applauded": own_applause is not None,
        "voting_open": open_now,
        "can_vote": bool(
            open_now
            and entry.user_id != user.id
            and own_vote is None
        ),
        "can_applaud": bool(
            live_performance(entry, now)
            and open_now
            and entry.user_id != user.id
            and own_applause is None
        ),
        "results_final": final,
        "total_score": int(total_score) if final else None,
        "average_score": (
            round(total_score / vote_count, 2)
            if final and vote_count else None
        )
    }
