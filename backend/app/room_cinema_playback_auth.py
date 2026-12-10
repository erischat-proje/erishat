"""Transaction-scoped playback authorization."""

from fastapi import HTTPException

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from .room_models import (
    RoomMember,
    RoomLivePresence,
)

from .room_cinema_models import (
    RoomCinemaDJ,
    RoomCinemaRevocation,
)

from .room_cinema_dj import (
    require_controller,
    shared_mode_enabled,
    moderator_membership,
    current_member,
    utc_time,
)

from .room_cinema_revocation import (
    revision_keys,
    revision_snapshot,
)


def lock_revision_rows(db, room_id, user_id):
    if db.get_bind().dialect.name != "postgresql":
        return

    account_key, room_key, member_key = revision_keys(
        room_id, user_id
    )

    scopes = (
        (account_key, None, user_id),
        (room_key, room_id, None),
        (member_key, room_id, user_id),
    )

    model = RoomCinemaRevocation

    # Materialize missing revision rows without
    # changing the current authorization revision.
    for key, rid, uid in sorted(scopes):
        stmt = insert(model).values(
            key=key,
            room_id=rid,
            user_id=uid,
            revision=0,
        ).on_conflict_do_nothing(
            index_elements=[model.key]
        )

        db.execute(stmt)

        db.execute(
            select(model.key)
            .where(model.key == key)
            .with_for_update()
        ).scalar_one()


def lock_membership(db, room_id, user_id):
    if db.get_bind().dialect.name != "postgresql":
        return

    member = db.scalar(
        select(RoomMember.id)
        .where(
            RoomMember.room_id == room_id,
            RoomMember.user_id == user_id,
        )
        .with_for_update()
    )

    presence = db.scalar(
        select(RoomLivePresence.user_id)
        .where(
            RoomLivePresence.room_id == room_id,
            RoomLivePresence.user_id == user_id,
        )
        .with_for_update()
    )

    if member is None or presence is None:
        raise HTTPException(
            403, "cinema_live_member_required"
        )


def authorize_playback(db, identifier, user):
    room = require_controller(
        db, identifier, user
    )

    rid = str(room.id)
    uid = str(user.id)

    lock_membership(db, rid, uid)
    lock_revision_rows(db, rid, uid)

    # Refresh cached ORM authorization data
    # after waiting for concurrent transactions.
    db.expire_all()

    room = require_controller(
        db, rid, user
    )

    member = current_member(db, rid, uid)

    if member is None:
        raise HTTPException(
            403, "cinema_live_member_required"
        )

    grant_stamp = None

    if room.owner_id != uid and shared_mode_enabled():
        moderator = moderator_membership(
            db, rid, uid
        )

        if moderator is None:
            raise HTTPException(
                403, "cinema_controller_required"
            )

        grant_stamp = (
            "moderator",
            moderator.id,
            utc_time(moderator.created_at),
        )

    elif room.owner_id != uid:
        grant = db.get(
            RoomCinemaDJ,
            rid,
            populate_existing=True,
        )

        if grant is None or grant.user_id != uid:
            raise HTTPException(
                403, "cinema_controller_required"
            )

        grant_stamp = (
            grant.granted_by,
            utc_time(grant.granted_at),
            grant.activation_epoch,
        )

    stamp = (
        rid,
        uid,
        room.owner_id,
        member.id,
        utc_time(member.joined_at),
        tuple(revision_snapshot(db, rid, uid)),
        grant_stamp,
    )

    return room, stamp
