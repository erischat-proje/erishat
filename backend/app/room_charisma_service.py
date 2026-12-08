"""Transactional active charisma state.

Caller owns commit and rollback.
Lock ordering: room first, then charisma state.
No wallet changes and no historical score records.
"""

from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import delete, select

from .models import User
from .room_models import Room, RoomModerator, RoomMember, RoomGiftEvent

from .room_charisma_models import (
    RoomCharismaState,
    RoomCharismaScore,
    RoomCharismaModeratorPermission,
    RoomCharismaGiftCredit,
)

from .room_charisma_policy import (
    CharismaError,
    is_active,
    remaining_seconds,
    round_window,
    utc,
    add_points,
)

rooms = Room.__table__
moderators = RoomModerator.__table__
members = RoomMember.__table__


def _now():
    return datetime.now(timezone.utc)


def _lock_room(db, room_id):
    row = db.execute(
        select(
            rooms.c.owner_id,
            rooms.c.is_active,
        )
        .where(rooms.c.id == room_id)
        .with_for_update()
    ).one_or_none()

    if row is None:
        raise CharismaError("room_not_found")

    return row


def _moderator_id(db, room_id, user_id):
    return db.scalar(
        select(moderators.c.id).where(
            moderators.c.room_id == room_id,
            moderators.c.user_id == user_id,
        )
    )


def _can_manage(db, room_id, actor_id, owner_id):
    if actor_id == owner_id:
        return True

    moderator_id = _moderator_id(
        db, room_id, actor_id
    )

    if moderator_id is None:
        return False

    permission = db.get(
        RoomCharismaModeratorPermission,
        moderator_id,
        populate_existing=True,
    )

    if permission is None:
        return False

    return db.scalar(
        select(members.c.user_id).where(
            members.c.room_id == room_id,
            members.c.user_id == actor_id,
            members.c.ghost.is_(False),
        )
    ) is not None


def can_manage(db, room_id, actor_id):
    room = _lock_room(db, room_id)

    return bool(
        room.is_active and _can_manage(
            db, room_id, actor_id, room.owner_id
        )
    )


def set_moderator_permission(
    db, room_id, actor_id, target_id, enabled
):
    if type(enabled) is not bool:
        raise CharismaError("invalid_permission")

    room = _lock_room(db, room_id)

    if not room.is_active or room.owner_id != actor_id:
        raise CharismaError("owner_required")

    moderator_id = _moderator_id(
        db, room_id, target_id
    )

    if moderator_id is None:
        raise CharismaError("moderator_required")

    row = db.get(
        RoomCharismaModeratorPermission,
        moderator_id,
        populate_existing=True,
    )

    if enabled and row is None:
        db.add(
            RoomCharismaModeratorPermission(
                moderator_id=moderator_id
            )
        )

    elif not enabled and row is not None:
        db.delete(row)

    db.flush()
    return enabled


def _clear(db, row):

    db.execute(
        delete(RoomCharismaGiftCredit).where(
            RoomCharismaGiftCredit.room_id == row.room_id
        )
    )
    db.execute(
        delete(RoomCharismaScore).where(
            RoomCharismaScore.room_id == row.room_id
        )
    )

    db.delete(row)
    db.flush()


def _active_state(db, room_id, now):
    row = db.get(
        RoomCharismaState,
        room_id,
        populate_existing=True,
        with_for_update=True,
    )

    if row is not None and not is_active(
        row.starts_at, row.ends_at, now
    ):
        _clear(db, row)
        return None

    return row


def start(db, room_id, actor_id, minutes):
    room = _lock_room(db, room_id)

    if not room.is_active or not _can_manage(
        db, room_id, actor_id, room.owner_id
    ):
        raise CharismaError("charisma_forbidden")

    now = _now()
    starts_at, ends_at = round_window(now, minutes)

    if _active_state(db, room_id, now) is not None:
        raise CharismaError("charisma_already_active")

    row = RoomCharismaState(
        room_id=room_id,
        round_id=uuid4().hex,
        duration_minutes=minutes,
        starts_at=starts_at,
        ends_at=ends_at,
    )

    db.add(row)
    db.flush()

    return row


def stop(db, room_id, actor_id, round_id):
    room = _lock_room(db, room_id)

    if not _can_manage(
        db, room_id, actor_id, room.owner_id
    ):
        raise CharismaError("charisma_forbidden")

    row = _active_state(db, room_id, _now())

    if row is None:
        return False

    if row.round_id != round_id:
        raise CharismaError("charisma_round_conflict")

    _clear(db, row)
    return True


def snapshot(db, room_id):
    """Internal only. API authorization belongs to route layer."""

    room = _lock_room(db, room_id)
    now = _now()

    row = _active_state(db, room_id, now)

    if row is not None and not room.is_active:
        _clear(db, row)
        row = None

    if row is None:
        return {
            "active": False,
            "round_id": None,
            "remaining_seconds": 0,
            "scores": {},
        }

    scores = db.execute(
        select(
            RoomCharismaScore.user_id,
            RoomCharismaScore.points,
        ).where(
            RoomCharismaScore.room_id == room_id
        )
    ).all()

    return {
        "active": True,
        "round_id": row.round_id,
        "duration_minutes": row.duration_minutes,
        "starts_at": utc(row.starts_at).isoformat(),
        "ends_at": (
            utc(row.ends_at).isoformat()
            if row.ends_at is not None else None
        ),
        "remaining_seconds": remaining_seconds(
            row.ends_at, now
        ),
        "scores": {
            uid: str(points)
            for uid, points in scores
        },
    }


def clear_user(db, room_id, user_id):
    """For final room departure only, never seat changes."""

    _lock_room(db, room_id)

    db.execute(
        delete(RoomCharismaScore).where(
            RoomCharismaScore.room_id == room_id,
            RoomCharismaScore.user_id == user_id,
        )
    )

    db.flush()


def credit_room_gift(
    db, room_id, event_id, *, transaction_at=None
):
    """Credit a successful canonical gift.

    Internal only. Caller owns the transaction and
    must lock the room before wallet or user locks.

    No wallet mutation, no profile charisma mutation,
    no historical ranking and no client-supplied value.
    """

    if type(event_id) is not int or event_id <= 0:
        raise CharismaError("invalid_gift_event")

    room = _lock_room(db, room_id)

    now = (
        _now() if transaction_at is None
        else utc(transaction_at)
    )

    row = _active_state(db, room_id, now)

    if row is None:
        return None

    if not room.is_active:
        _clear(db, row)
        return None

    gifts = RoomGiftEvent.__table__

    gift = db.execute(
        select(
            gifts.c.sender_id,
            gifts.c.recipient_id,
            gifts.c.total_price,
            gifts.c.created_at,
        ).where(
            gifts.c.id == event_id,
            gifts.c.room_id == room_id,
        )
    ).one_or_none()

    if gift is None or gift.created_at is None:
        return None

    occurred_at = utc(gift.created_at)

    if occurred_at > now:
        return None

    if not is_active(
        row.starts_at,
        row.ends_at,
        occurred_at,
    ):
        return None

    if gift.sender_id == gift.recipient_id:
        return None

    member = db.scalar(
        select(members.c.user_id).where(
            members.c.room_id == room_id,
            members.c.user_id == gift.recipient_id,
            members.c.ghost.is_(False),
        )
    )

    if member is None:
        return None

    existing = db.get(
        RoomCharismaGiftCredit,
        event_id,
        populate_existing=True,
    )

    if existing is not None:
        return None

    score = db.get(
        RoomCharismaScore,
        (room_id, gift.recipient_id),
        populate_existing=True,
        with_for_update=True,
    )

    total = add_points(
        score.points if score is not None else 0,
        gift.total_price,
    )

    if score is None:
        score = RoomCharismaScore(
            room_id=room_id,
            user_id=gift.recipient_id,
            points=total,
        )
        db.add(score)

    else:
        score.points = total

    db.add(
        RoomCharismaGiftCredit(
            event_id=event_id,
            room_id=room_id,
        )
    )

    db.flush()

    return {
        "round_id": row.round_id,
        "user_id": gift.recipient_id,
        "points": str(total),
    }


def on_departure(
    db, room_id, user_id, *, room_empty=False
):
    """Caller retains the original room transaction."""

    _lock_room(db, room_id)

    row = _active_state(
        db, room_id, _now()
    )

    if row is None:
        return

    if room_empty:
        _clear(db, row)
        return

    clear_user(db, room_id, user_id)
