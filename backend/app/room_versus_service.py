"""Transactional room versus lifecycle.

Caller owns commit and rollback.
Lock order: sorted rooms, then battle.
"""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import delete, select

from .models import User
from .room_models import (
    RoomMember, RoomModerator, RoomLivePresence,
)
from .room_versus_models import (
    RoomVersusBattle,
    RoomVersusReservation,
    RoomVersusModeratorPermission,
)
from .room_versus_locks import (
    lock_rooms, require_available,
)
from .room_versus_policy import (
    VersusError, validate_duration,
    invite_deadline, battle_window, utc,
)


def now():
    return datetime.now(timezone.utc)


def can_manage(db, room, actor_id):
    if not actor_id:
        return False

    live = db.scalar(
        select(RoomMember.user_id)
        .join(
            RoomLivePresence,
            (RoomLivePresence.room_id == RoomMember.room_id)
            & (RoomLivePresence.user_id == RoomMember.user_id),
        )
        .join(User, User.id == RoomMember.user_id)
        .where(
            RoomMember.room_id == room.id,
            RoomMember.user_id == actor_id,
            RoomMember.ghost.is_(False),
            User.is_active.is_(True),
            RoomLivePresence.last_seen_at >=
            now() - timedelta(seconds=48),
        )
        .limit(1)
    )

    if live is None:
        return False

    if room.owner_id == actor_id:
        return True

    permission = db.scalar(
        select(RoomVersusModeratorPermission.moderator_id)
        .join(
            RoomModerator,
            RoomModerator.id ==
            RoomVersusModeratorPermission.moderator_id,
        )
        .where(
            RoomModerator.room_id == room.id,
            RoomModerator.user_id == actor_id,
        )
    )

    return permission is not None


def require_manager(db, room, actor_id):
    if not can_manage(db, room, actor_id):
        raise VersusError("versus_forbidden")


def invite(db, left, right, actor_id, duration):
    validate_duration(duration)

    rooms = lock_rooms(db, left, right)

    require_manager(db, rooms[left], actor_id)
    require_available(db, (left, right))

    at = now()

    battle = RoomVersusBattle(
        id=uuid4().hex,
        left_room_id=left,
        right_room_id=right,
        invited_by=actor_id,
        duration_seconds=duration,
        status="pending",
        created_at=at,
        invite_expires_at=invite_deadline(at),
        left_score=0,
        right_score=0,
    )

    db.add(battle)
    db.flush()

    db.add_all([
        RoomVersusReservation(
            room_id=left,
            battle_id=battle.id,
            side="left",
        ),
        RoomVersusReservation(
            room_id=right,
            battle_id=battle.id,
            side="right",
        ),
    ])

    db.flush()
    return battle


def locked_battle(db, battle_id, *, require_active=True, skip_locked=False):
    pair = db.execute(
        select(
            RoomVersusBattle.left_room_id,
            RoomVersusBattle.right_room_id,
        ).where(RoomVersusBattle.id == battle_id)
    ).one_or_none()

    if pair is None:
        raise VersusError("battle_not_found")

    rooms = lock_rooms(
        db, pair[0], pair[1],
        require_active=require_active,
        skip_locked=skip_locked,
    )

    battle = db.get(
        RoomVersusBattle,
        battle_id,
        with_for_update={"skip_locked": skip_locked},
        populate_existing=True,
    )

    if battle is None:
        raise VersusError("battle_not_found")

    return battle, rooms


def release_reservations(db, battle):
    db.execute(
        delete(RoomVersusReservation).where(
            RoomVersusReservation.battle_id == battle.id
        )
    )
    db.flush()


def require_pending(battle):
    if battle.status != "pending":
        raise VersusError("invitation_not_pending")


def finish_pending(db, battle, status):
    require_pending(battle)

    if status not in (
        "declined", "expired", "cancelled"
    ):
        raise VersusError("invalid_transition")

    battle.status = status

    release_reservations(db, battle)
    db.flush()

    return battle


def verify_reservations(db, battle):
    for rid, side in (
        (battle.left_room_id, "left"),
        (battle.right_room_id, "right"),
    ):
        reservation = db.get(
            RoomVersusReservation,
            rid,
            populate_existing=True,
        )

        if (
            reservation is None
            or reservation.battle_id != battle.id
            or reservation.side != side
        ):
            raise VersusError("invalid_reservation")


def decide(db, battle_id, room_id, actor_id, accept):
    if type(accept) is not bool:
        raise VersusError("invalid_decision")

    battle, rooms = locked_battle(db, battle_id)

    if room_id != battle.right_room_id:
        raise VersusError("versus_forbidden")

    require_manager(db, rooms[room_id], actor_id)
    require_pending(battle)

    at = now()

    if at >= utc(battle.invite_expires_at):
        return finish_pending(db, battle, "expired")

    if not accept:
        return finish_pending(db, battle, "declined")

    if not can_manage(
        db,
        rooms[battle.left_room_id],
        battle.invited_by,
    ):
        return finish_pending(db, battle, "cancelled")

    if actor_id == battle.invited_by:
        raise VersusError("independent_approval_required")

    verify_reservations(db, battle)

    start, end = battle_window(
        at, battle.duration_seconds
    )

    battle.accepted_by = actor_id
    battle.starts_at = start
    battle.ends_at = end
    battle.status = "running"

    db.flush()

    return battle


def cancel(db, battle_id, room_id, actor_id):
    battle, rooms = locked_battle(db, battle_id)

    if room_id != battle.left_room_id:
        raise VersusError("versus_forbidden")

    require_manager(db, rooms[room_id], actor_id)
    require_pending(battle)

    status = (
        "expired"
        if now() >= utc(battle.invite_expires_at)
        else "cancelled"
    )

    return finish_pending(db, battle, status)


def settle(db, battle_id, *, skip_locked=False):
    from .room_versus_policy import outcome

    battle, rooms = locked_battle(
        db,battle_id,require_active=False,
        skip_locked=skip_locked
    )

    at = now()

    inactive = any(
        not room.is_active
        for room in rooms.values()
    )

    if battle.status == "pending":
        if at >= utc(battle.invite_expires_at):
            return finish_pending(
                db,battle,"expired"
            )

        if inactive:
            return finish_pending(
                db,battle,"cancelled"
            )

    elif battle.status == "running":
        if at >= utc(battle.ends_at):
            battle.result = outcome(
                battle.left_score,
                battle.right_score,
            )
            battle.status = "finished"

        elif inactive:
            battle.status = "cancelled"

        else:
            return battle

        release_reservations(db,battle)
        db.flush()

    return battle


def lock_permission_owner(db, room_id, actor_id):
    from .room_models import Room

    room = db.execute(
        select(Room.id,Room.owner_id,Room.is_active)
        .where(Room.id == room_id)
        .with_for_update()
    ).one_or_none()

    if room is None or not room.is_active:
        raise VersusError("room_not_found")

    if room.owner_id != actor_id:
        raise VersusError("owner_required")

    require_manager(db,room,actor_id)

    return room


def permissions(db, room_id, actor_id):
    lock_permission_owner(db,room_id,actor_id)

    rows = db.execute(
        select(
            RoomModerator.user_id,
            RoomVersusModeratorPermission.moderator_id,
        )
        .outerjoin(
            RoomVersusModeratorPermission,
            RoomVersusModeratorPermission.moderator_id
            == RoomModerator.id,
        )
        .where(RoomModerator.room_id == room_id)
    ).all()

    return {
        uid: permission is not None
        for uid,permission in rows
    }


def set_permission(db,room_id,actor_id,target_id,enabled):
    if type(enabled) is not bool:
        raise VersusError("invalid_permission")

    lock_permission_owner(db,room_id,actor_id)

    mid = db.scalar(
        select(RoomModerator.id).where(
            RoomModerator.room_id == room_id,
            RoomModerator.user_id == target_id,
        )
    )

    if mid is None:
        raise VersusError("moderator_not_found")

    row = db.get(
        RoomVersusModeratorPermission,mid,
        populate_existing=True
    )

    if enabled and row is None:
        db.add(RoomVersusModeratorPermission(
            moderator_id=mid
        ))

    elif not enabled and row is not None:
        db.delete(row)

    db.flush()

    return enabled
