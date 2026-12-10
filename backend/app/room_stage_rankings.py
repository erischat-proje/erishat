"""Stage rankings based on finalized free audience votes."""

import time

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import select, func

from .models import User
from .room_stage_models import (
    RoomStageEntry,
    RoomStageVote
)
from .room_stage_access import require_live_member
from .room_stage_reactions import VOTE_GRACE_SECONDS

TZ = ZoneInfo("Europe/Istanbul")
MIN_VOTES = 3
MAX_RANKINGS = 50


def period_bounds(period, now):

    current = datetime.fromtimestamp(now, TZ)

    start = current.replace(
        hour=0,
        minute=0,
        second=0,
        microsecond=0
    )

    if period == "daily":
        end = start + timedelta(days=1)

    elif period == "weekly":
        start -= timedelta(days=start.weekday())
        end = start + timedelta(days=7)

    elif period == "monthly":
        start = start.replace(day=1)

        if start.month == 12:
            end = start.replace(
                year=start.year+1, month=1
            )
        else:
            end = start.replace(
                month=start.month+1
            )

    else:
        raise HTTPException(
            422, "stage_invalid_period"
        )

    return (
        int(start.timestamp()),
        int(end.timestamp())
    )


def rankings(db, room, user, period, now=None):

    require_live_member(db, room, user)

    now = int(time.time()) if now is None else now

    start, end = period_bounds(period, now)

    E = RoomStageEntry
    V = RoomStageVote

    count = func.count(V.voter_id)
    average = func.avg(V.score)

    scores = (
        select(
            E.id.label("entry_id"),
            E.user_id.label("user_id"),
            E.ended_at.label("ended_at"),
            count.label("vote_count"),
            average.label("average_score")
        )
        .join(V, V.entry_id == E.id)
        .join(User, User.id == E.user_id)
        .where(
            E.room_id == room.id,
            E.status == "completed",
            E.ended_at >= start,
            E.ended_at < end,
            E.ended_at <= now - VOTE_GRACE_SECONDS,
            User.is_active.is_(True)
        )
        .group_by(
            E.id,
            E.user_id,
            E.ended_at
        )
        .having(count >= MIN_VOTES)
        .subquery()
    )

    best = select(
        scores,
        func.row_number().over(
            partition_by=scores.c.user_id,
            order_by=(
                scores.c.average_score.desc(),
                scores.c.vote_count.desc(),
                scores.c.ended_at.asc(),
                scores.c.entry_id.asc()
            )
        ).label("artist_position")
    ).subquery()

    rows = db.execute(
        select(
            best.c.entry_id,
            best.c.user_id,
            User.nickname,
            best.c.vote_count,
            best.c.average_score,
            best.c.ended_at
        )
        .join(User, User.id == best.c.user_id)
        .where(best.c.artist_position == 1)
        .order_by(
            best.c.average_score.desc(),
            best.c.vote_count.desc(),
            best.c.ended_at.asc(),
            best.c.entry_id.asc()
        )
        .limit(MAX_RANKINGS)
    ).all()

    return {
        "period": period,
        "timezone": "Europe/Istanbul",
        "period_start": start,
        "period_end": end,
        "minimum_votes": MIN_VOTES,
        "server_time": now,
        "rankings": [
            {
                "rank": i,
                "entry_id": row.entry_id,
                "user_id": row.user_id,
                "nickname": row.nickname,
                "vote_count": int(row.vote_count),
                "average_score": round(
                    float(row.average_score), 2
                ),
                "ended_at": row.ended_at
            }
            for i, row in enumerate(rows, 1)
        ]
    }
