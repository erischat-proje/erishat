from datetime import datetime, timedelta, timezone

from sqlalchemy import select, or_, func, text

from .models import User
from .platform_models import UserBlock
from .admin_models import UserBan
from .room_ban_models import RoomUserBan
from .room_models import (
    RoomBan, RoomFollow, RoomMember,
    RoomInvitation,
)
from .room_fire_models import (
    RoomPermanentMembership,
    RoomFireCampaign,
    RoomFireDelivery,
)

BATCH_SIZE = 5
DISPATCH_INTERVAL = timedelta(seconds=15)
INVITE_TTL = timedelta(minutes=15)
RECIPIENT_COOLDOWN = timedelta(hours=1)


def audience_query(campaign, room, now):
    member = select(
        RoomPermanentMembership.user_id
    ).where(
        RoomPermanentMembership.room_id == room.id,
        RoomPermanentMembership.user_id == User.id,
    ).exists()

    follower = select(RoomFollow.id).where(
        RoomFollow.room_id == room.id,
        RoomFollow.user_id == User.id,
    ).exists()

    q = select(User.id, member.label("is_member")).where(
        User.is_active.is_(True),
        User.notifications_enabled.is_(True),
        User.id != room.owner_id,
        User.id != campaign.actor_id,

        ~select(RoomMember.id).where(
            RoomMember.room_id == room.id,
            RoomMember.user_id == User.id,
        ).exists(),

        ~select(RoomFireDelivery.user_id).where(
            RoomFireDelivery.campaign_id == campaign.id,
            RoomFireDelivery.user_id == User.id,
        ).exists(),

        ~select(RoomFireDelivery.user_id).where(
            RoomFireDelivery.user_id == User.id,
            RoomFireDelivery.sent_at >
                now - RECIPIENT_COOLDOWN,
        ).exists(),

        ~select(RoomInvitation.id).where(
            RoomInvitation.recipient_id == User.id,
            RoomInvitation.status == "pending",
            RoomInvitation.expires_at > now,
        ).exists(),

        ~select(RoomBan.id).where(
            RoomBan.room_id == room.id,
            RoomBan.user_id == User.id,
        ).exists(),

        ~select(RoomUserBan.id).where(
            RoomUserBan.room_id == room.id,
            RoomUserBan.user_id == User.id,
            RoomUserBan.active.is_(True),
            or_(
                RoomUserBan.expires_at.is_(None),
                RoomUserBan.expires_at > now,
            ),
        ).exists(),

        ~select(UserBan.id).where(
            UserBan.user_id == User.id,
            UserBan.active.is_(True),
            or_(
                UserBan.expires_at.is_(None),
                UserBan.expires_at > now,
            ),
        ).exists(),
    )

    for uid in {room.owner_id, campaign.actor_id}:
        q = q.where(
            ~select(UserBlock.id).where(
                or_(
                    (UserBlock.blocker_id == uid)
                    & (UserBlock.blocked_id == User.id),
                    (UserBlock.blocker_id == User.id)
                    & (UserBlock.blocked_id == uid),
                )
            ).exists()
        )

    if campaign.kind == "followers":
        q = q.where(or_(member, follower))
        return q.order_by(member.desc(), User.id)

    return q.order_by(User.id)


def dispatch_batch(db, campaign_id, room):
    # Serialize batches across workers.
    db.execute(text(
        "SELECT pg_advisory_xact_lock(74150031)"
    ))

    campaign = db.scalar(
        select(RoomFireCampaign).where(
            RoomFireCampaign.id == campaign_id
        ).with_for_update().execution_options(
            populate_existing=True
        )
    )

    now = datetime.now(timezone.utc)

    if (
        not campaign
        or campaign.room_id != room.id
        or campaign.status != "active"
        or not room.is_active
    ):
        return 0

    if (
        campaign.next_dispatch_at
        and campaign.next_dispatch_at > now
    ):
        return 0

    limit = BATCH_SIZE

    if campaign.kind != "followers":
        outstanding = db.scalar(
            select(func.count())
            .select_from(RoomFireDelivery)
            .join(
                RoomInvitation,
                RoomInvitation.id ==
                    RoomFireDelivery.invitation_id,
            )
            .where(
                RoomFireDelivery.campaign_id ==
                    campaign.id,
                RoomFireDelivery.status.in_(
                    ["sent", "accepted"]
                ),
                RoomInvitation.expires_at > now,
            )
        ) or 0

        limit = min(
            limit,
            max(
                0,
                campaign.target
                - campaign.arrived
                - outstanding,
            ),
        )

    campaign.next_dispatch_at = (
        now + DISPATCH_INTERVAL
    )

    if limit <= 0:
        return 0

    candidates = db.execute(
        audience_query(campaign, room, now)
        .limit(limit)
    ).all()

    for uid, permanent in candidates:
        audience = "general"

        if campaign.kind == "followers":
            audience = (
                "member" if permanent else "follower"
            )

        invite = RoomInvitation(
            room_id=room.id,
            sender_id=room.owner_id,
            recipient_id=uid,
            status="pending",
            expires_at=now + INVITE_TTL,
        )

        db.add(invite)
        db.flush()

        db.add(RoomFireDelivery(
            campaign_id=campaign.id,
            user_id=uid,
            invitation_id=invite.id,
            audience=audience,
            status="sent",
            sent_at=now,
        ))

    db.flush()

    return len(candidates)
