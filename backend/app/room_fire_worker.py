import asyncio
import logging
import os

from datetime import datetime, timezone
from sqlalchemy import select, text, update, or_
from starlette.concurrency import run_in_threadpool

from .db import SessionLocal
from .models import User
from .room_models import (
    Room, RoomInvitation, RoomModerator, RoomMember,
)
from .admin_models import RoomAdminBan, UserBan
from .room_fire_models import (
    RoomFireCampaign, RoomFireDelivery,
)
from .room_fire_dispatch import (
    dispatch_batch, DISPATCH_INTERVAL,
)

logger = logging.getLogger(__name__)


def enabled():
    return all(
        os.getenv(key, "").lower() == "true"
        for key in (
            "ROOM_FIRE_ENABLED",
            "ROOM_FIRE_START_ENABLED",
            "ROOM_FIRE_DISPATCH_ENABLED",
        )
    )


def expire_deliveries(db, campaign, now):
    ids = select(RoomInvitation.id).where(
        RoomInvitation.expires_at <= now
    )

    db.execute(update(RoomFireDelivery).where(
        RoomFireDelivery.campaign_id == campaign.id,
        RoomFireDelivery.status.in_(
            ["sent", "accepted"]
        ),
        RoomFireDelivery.invitation_id.in_(ids),
    ).values(status="expired"))


def close_campaign(db, campaign, now):
    if campaign.status != "active":
        return False

    ids = select(RoomFireDelivery.invitation_id).where(
        RoomFireDelivery.campaign_id == campaign.id
    )

    db.execute(update(RoomInvitation).where(
        RoomInvitation.id.in_(ids),
        RoomInvitation.status == "pending",
    ).values(status="cancelled"))

    db.execute(update(RoomFireDelivery).where(
        RoomFireDelivery.campaign_id == campaign.id,
        RoomFireDelivery.status.in_(
            ["pending", "sent", "accepted"]
        ),
    ).values(status="cancelled"))

    campaign.close_reason = "eligibility_lost"
    campaign.status = "closed"
    campaign.completed_at = now
    campaign.next_dispatch_at = None
    return True


def dispatch_tick():
    if not enabled():
        return 0

    from .room_routes import room_is_locked

    with SessionLocal() as db:
        if db.get_bind().dialect.name != "postgresql":
            return 0

        acquired = db.scalar(text(
            "SELECT pg_try_advisory_xact_lock(74150031)"
        ))

        if not acquired:
            return 0

        now = datetime.now(timezone.utc)

        candidate = db.execute(
            select(
                RoomFireCampaign.id,
                RoomFireCampaign.room_id,
            ).where(
                RoomFireCampaign.status == "active",
                RoomFireCampaign.next_dispatch_at <= now,
            ).order_by(
                RoomFireCampaign.next_dispatch_at
            ).limit(1)
        ).first()

        if not candidate:
            return 0

        room = db.scalar(
            select(Room).where(
                Room.id == candidate.room_id
            ).with_for_update()
        )

        campaign = db.scalar(
            select(RoomFireCampaign).where(
                RoomFireCampaign.id == candidate.id
            ).with_for_update()
        )

        if not room or not campaign:
            return 0

        if campaign.status != "active":
            return 0

        expire_deliveries(db, campaign, now)

        actor = db.get(User, campaign.actor_id)
        owner = db.get(User, room.owner_id)

        staff = (
            campaign.actor_id == room.owner_id
            or db.scalar(select(RoomModerator.id).where(
                RoomModerator.room_id == room.id,
                RoomModerator.user_id ==
                    campaign.actor_id,
            ))
        )

        room_ban = db.scalar(select(RoomAdminBan.id).where(
            RoomAdminBan.room_id == room.id,
            RoomAdminBan.active.is_(True),
            or_(
                RoomAdminBan.expires_at.is_(None),
                RoomAdminBan.expires_at > now,
            ),
        ).limit(1))

        user_ban = db.scalar(select(UserBan.id).where(
            UserBan.user_id.in_(
                [campaign.actor_id, room.owner_id]
            ),
            UserBan.active.is_(True),
            or_(
                UserBan.expires_at.is_(None),
                UserBan.expires_at > now,
            ),
        ).limit(1))

        if (
            not actor or not actor.is_active
            or not owner or not owner.is_active
            or not staff or room_ban or user_ban
        ):
            close_campaign(db, campaign, now)
            db.commit()
            return 0

        actor_present = db.scalar(
            select(RoomMember.id).where(
                RoomMember.room_id == room.id,
                RoomMember.user_id == campaign.actor_id,
                RoomMember.ghost.is_(False),
            ).limit(1)
        )

        if not actor_present or not room.is_active:
            close_campaign(db, campaign, now)
            campaign.close_reason = (
                "actor_left"
                if not actor_present
                else "room_empty"
            )
            db.commit()
            return 0

        if room_is_locked(room):
            campaign.next_dispatch_at = (
                now + DISPATCH_INTERVAL
            )
            db.commit()
            return 0

        sent = dispatch_batch(
            db, campaign.id, room
        )

        if campaign.kind == "followers" and sent == 0:
            outstanding = db.scalar(
                select(RoomFireDelivery.user_id).where(
                    RoomFireDelivery.campaign_id ==
                        campaign.id,
                    RoomFireDelivery.status.in_(
                        ["sent", "accepted"]
                    ),
                ).limit(1)
            )

            if not outstanding:
                campaign.status = "completed"
                campaign.completed_at = now
                campaign.next_dispatch_at = None

        db.commit()
        return sent


async def worker_loop():
    while True:
        try:
            await run_in_threadpool(dispatch_tick)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Room fire dispatch failed")

        await asyncio.sleep(3)
