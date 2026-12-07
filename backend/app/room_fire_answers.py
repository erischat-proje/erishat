from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import select, or_

from .models import User
from .platform_models import UserBlock
from .admin_models import UserBan, RoomAdminBan
from .room_models import (
    Room, RoomInvitation, RoomBan,
    RoomMember, RoomModerator,
)
from .room_fire_models import (
    RoomFireCampaign, RoomFireDelivery,
)


def answer_invitation(db, invite_id, user, accept):
    key = db.execute(
        select(
            RoomFireDelivery.campaign_id,
            RoomFireCampaign.room_id,
        ).join(
            RoomFireCampaign,
            RoomFireCampaign.id ==
                RoomFireDelivery.campaign_id,
        ).where(
            RoomFireDelivery.invitation_id == invite_id,
            RoomFireDelivery.user_id == user.id,
        )
    ).first()

    if key is None:
        return None

    room = db.scalar(
        select(Room).where(
            Room.id == key.room_id
        ).with_for_update()
    )

    campaign = db.scalar(
        select(RoomFireCampaign).where(
            RoomFireCampaign.id == key.campaign_id
        ).with_for_update().execution_options(
            populate_existing=True
        )
    )

    delivery = db.get(
        RoomFireDelivery,
        (key.campaign_id, user.id),
        populate_existing=True,
        with_for_update=True,
    )

    invite = db.get(
        RoomInvitation,
        invite_id,
        populate_existing=True,
        with_for_update=True,
    )

    if (
        not room or not campaign
        or not invite or not delivery
        or invite.recipient_id != user.id
        or invite.room_id != room.id
        or delivery.invitation_id != invite.id
    ):
        raise HTTPException(404, "invite_not_found")

    now = datetime.now(timezone.utc)

    if not accept and delivery.status == "rejected":
        return {"rejected": True}

    if (
        campaign.status != "active"
        or invite.expires_at <= now
    ):
        raise HTTPException(409, "invite_expired")

    if not accept:
        if (
            delivery.status != "sent"
            or invite.status != "pending"
        ):
            raise HTTPException(409, "invite_answered")

        invite.status = "rejected"
        delivery.status = "rejected"
        delivery.answered_at = now

        db.commit()

        return {"rejected": True}

    require_eligible_recipient(
        db, room, campaign, user, now
    )

    if (
        delivery.status == "accepted"
        and invite.status == "accepted"
    ):
        return {"room_id": room.id}

    if (
        delivery.status != "sent"
        or invite.status != "pending"
    ):
        raise HTTPException(409, "invite_answered")

    if db.scalar(select(RoomMember.id).where(
        RoomMember.room_id == room.id,
        RoomMember.user_id == user.id,
    )):
        raise HTTPException(409, "already_in_room")

    invite.status = "accepted"
    delivery.status = "accepted"
    delivery.answered_at = now

    db.commit()

    return {"room_id": room.id}

def require_eligible_recipient(
    db, room, campaign, user, now
):
    from .room_fire_worker import enabled
    from .room_routes import (
        room_is_locked, reject_ghost,
    )
    from .room_ban_rules import require_room_access

    if not enabled():
        raise HTTPException(503, "fire_disabled")

    reject_ghost(db, user)
    require_room_access(db, room.id, user.id)

    if (
        not user.is_active
        or not user.notifications_enabled
        or not room.is_active
        or room_is_locked(room)
    ):
        raise HTTPException(409, "invite_unavailable")

    for uid in {room.owner_id, campaign.actor_id}:
        actor = db.get(User, uid)

        if not actor or not actor.is_active:
            raise HTTPException(409, "invite_unavailable")

        if db.scalar(select(UserBlock.id).where(
            or_(
                (UserBlock.blocker_id == uid)
                & (UserBlock.blocked_id == user.id),
                (UserBlock.blocker_id == user.id)
                & (UserBlock.blocked_id == uid),
            )
        ).limit(1)):
            raise HTTPException(403, "invite_blocked")

    if campaign.actor_id != room.owner_id:
        if not db.scalar(select(RoomModerator.id).where(
            RoomModerator.room_id == room.id,
            RoomModerator.user_id == campaign.actor_id,
        )):
            raise HTTPException(409, "invite_unavailable")

    if db.scalar(select(RoomBan.id).where(
        RoomBan.room_id == room.id,
        RoomBan.user_id == user.id,
    )):
        raise HTTPException(403, "room_banned")

    if db.scalar(select(UserBan.id).where(
        UserBan.user_id.in_([
            user.id, room.owner_id, campaign.actor_id
        ]),
        UserBan.active.is_(True),
        or_(
            UserBan.expires_at.is_(None),
            UserBan.expires_at > now,
        ),
    ).limit(1)):
        raise HTTPException(403, "user_banned")

    if db.scalar(select(RoomAdminBan.id).where(
        RoomAdminBan.room_id == room.id,
        RoomAdminBan.active.is_(True),
        or_(
            RoomAdminBan.expires_at.is_(None),
            RoomAdminBan.expires_at > now,
        ),
    ).limit(1)):
        raise HTTPException(403, "room_banned")
