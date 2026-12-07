from datetime import datetime, timezone

from sqlalchemy import select, update
from fastapi import HTTPException
from .models import User
from .room_fire_answers import require_eligible_recipient

from .room_models import (
    Room, RoomMember, RoomInvitation,
    RoomLivePresence,
)
from .room_fire_models import (
    RoomFireCampaign,
    RoomFireDelivery,
)
from .room_fire_rules import count_arrival


def complete_campaign(db, campaign, now):
    invitation_ids = select(
        RoomFireDelivery.invitation_id
    ).where(
        RoomFireDelivery.campaign_id == campaign.id
    )

    db.flush()

    db.execute(update(RoomInvitation).where(
        RoomInvitation.id.in_(invitation_ids),
        RoomInvitation.status == "pending",
    ).values(status="cancelled"))

    db.execute(update(RoomFireDelivery).where(
        RoomFireDelivery.campaign_id == campaign.id,
        RoomFireDelivery.status.in_(
            ["pending", "sent", "accepted"]
        ),
    ).values(status="cancelled"))

    campaign.status = "completed"
    campaign.completed_at = now
    campaign.next_dispatch_at = None


def record_arrival(db, room_id, user_id):
    from .room_fire_worker import enabled

    if not enabled():
        return False

    if db.get_bind().dialect.name != "postgresql":
        return False

    now = datetime.now(timezone.utc)

    def eligible():
        return (
            select(RoomFireDelivery.campaign_id)
            .join(
                RoomFireCampaign,
                RoomFireCampaign.id ==
                    RoomFireDelivery.campaign_id,
            )
            .join(
                RoomInvitation,
                RoomInvitation.id ==
                    RoomFireDelivery.invitation_id,
            )
            .where(
                RoomFireCampaign.room_id == room_id,
                RoomFireCampaign.status == "active",
                RoomFireDelivery.user_id == user_id,
                RoomFireDelivery.status == "accepted",
                RoomInvitation.recipient_id == user_id,
                RoomInvitation.room_id == room_id,
                RoomInvitation.status == "accepted",
                RoomInvitation.expires_at > now,
            )
            .order_by(
                RoomFireDelivery.answered_at
            )
            .limit(1)
        )

    if not db.scalar(eligible()):
        return False

    room = db.scalar(select(Room).where(
        Room.id == room_id
    ).with_for_update())

    if not room or not room.is_active:
        return False

    from .room_routes import room_is_locked, is_member

    if room_is_locked(room):
        return False

    if not is_member(db, room_id, user_id):
        return False

    member = db.scalar(select(RoomMember).where(
        RoomMember.room_id == room_id,
        RoomMember.user_id == user_id,
        RoomMember.ghost.is_(False),
    ))

    if not member:
        return False

    campaign_id = db.scalar(eligible())

    if not campaign_id:
        return False

    campaign = db.scalar(select(RoomFireCampaign).where(
        RoomFireCampaign.id == campaign_id
    ).with_for_update().execution_options(
        populate_existing=True
    ))

    if not campaign or campaign.status != "active":
        return False

    delivery = db.get(
        RoomFireDelivery,
        (campaign_id, user_id),
        populate_existing=True,
        with_for_update=True,
    )

    if (
        not delivery
        or delivery.status != "accepted"
        or not delivery.answered_at
    ):
        return False

    presence = db.get(
        RoomLivePresence,
        (room_id, user_id),
        populate_existing=True,
    )

    if (
        not presence
        or presence.last_seen_at < delivery.answered_at
    ):
        return False

    invite = db.get(
        RoomInvitation,
        delivery.invitation_id,
        populate_existing=True,
        with_for_update=True,
    )

    now = datetime.now(timezone.utc)

    if (
        not invite
        or invite.status != "accepted"
        or invite.expires_at <= now
    ):
        return False

    user = db.get(
        User, user_id, populate_existing=True
    )

    if not user:
        return False

    try:
        require_eligible_recipient(
            db, room, campaign, user, now
        )
    except HTTPException:
        return False

    delivery.status = "arrived"
    delivery.arrived_at = now

    if campaign.kind in ("normal", "purple"):
        count, completed = count_arrival(
            campaign.kind,
            campaign.arrived,
            accepted=True,
            joined=True,
            duplicate=False,
        )

        campaign.arrived = count

        if completed:
            complete_campaign(db, campaign, now)

    db.commit()

    return True
