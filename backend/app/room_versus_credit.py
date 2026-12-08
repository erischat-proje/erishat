"""Canonical gift credit in the caller's transaction."""

from sqlalchemy import select

from .room_models import Room, RoomGiftEvent, RoomMember

from .room_versus_models import (
    RoomVersusBattle,
    RoomVersusReservation,
    RoomVersusCredit,
)

from .room_versus_policy import (
    eligible_event, add_points, utc,
)

from .room_versus_service import now


def lock_for_gift(db, room_id):
    # Never acquire the rival room lock from a gift.
    room = db.execute(
        select(Room.id, Room.is_active)
        .where(Room.id == room_id)
        .with_for_update()
    ).one_or_none()

    if room is None or not room.is_active:
        return None

    reservation = db.get(
        RoomVersusReservation,
        room_id,
        populate_existing=True,
    )

    if reservation is None:
        return None

    battle = db.get(
        RoomVersusBattle,
        reservation.battle_id,
        with_for_update=True,
        populate_existing=True,
    )

    if battle is None or battle.status != "running":
        return None

    expected = (
        battle.left_room_id
        if reservation.side == "left"
        else battle.right_room_id
    )

    if expected != room_id:
        return None

    return battle


def credit_room_gift(db, room_id, event_id):
    if type(event_id) is not int or event_id <= 0:
        return None

    battle = lock_for_gift(db, room_id)

    if battle is None:
        return None

    gift = db.execute(
        select(
            RoomGiftEvent.room_id,
            RoomGiftEvent.sender_id,
            RoomGiftEvent.recipient_id,
            RoomGiftEvent.total_price,
            RoomGiftEvent.created_at,
        ).where(RoomGiftEvent.id == event_id)
    ).one_or_none()

    if gift is None or gift.room_id != room_id:
        return None

    if gift.sender_id == gift.recipient_id:
        return None

    if gift.created_at is None:
        return None

    if utc(gift.created_at) > now():
        return None

    if not eligible_event(
        battle.starts_at,
        battle.ends_at,
        gift.created_at,
    ):
        return None

    member = db.scalar(
        select(RoomMember.user_id).where(
            RoomMember.room_id == room_id,
            RoomMember.user_id == gift.recipient_id,
            RoomMember.ghost.is_(False),
        ).limit(1)
    )

    if member is None:
        return None

    if db.get(RoomVersusCredit,event_id) is not None:
        return None

    side = (
        "left"
        if room_id == battle.left_room_id
        else "right"
    )

    field = side + "_score"

    points = gift.total_price

    updated = add_points(
        getattr(battle,field),points
    )

    setattr(battle,field,updated)

    db.add(RoomVersusCredit(
        event_id=event_id,
        battle_id=battle.id,
        side=side,
        points=points,
    ))

    db.flush()

    return {
        "battle_id":battle.id,
        "left_room_id":battle.left_room_id,
        "right_room_id":battle.right_room_id,
        "side":side,
        "points":str(points),
        "score":str(updated),
    }
