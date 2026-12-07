from datetime import datetime, timezone
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from .room_fire_models import (
    RoomFireState,
    RoomFireCampaign,
)
from .room_fire_rules import (
    TARGETS,
    COOLDOWNS,
    cooldown_remaining,
    consume_purple,
)


def lock_state(db, room_id):
    db.execute(
        insert(RoomFireState)
        .values(
            room_id=room_id,
            gift_progress=0,
            purple_rights=0,
        )
        .on_conflict_do_nothing(
            index_elements=["room_id"]
        )
    )

    return db.scalar(
        select(RoomFireState)
        .where(RoomFireState.room_id == room_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def start_campaign(db, room, actor, kind):
    if kind not in ("followers", "normal", "purple"):
        raise HTTPException(400, "Invalid fire type")

    state = lock_state(db, room.id)
    now = datetime.now(timezone.utc)

    active = db.scalar(
        select(RoomFireCampaign.id).where(
            RoomFireCampaign.room_id == room.id,
            RoomFireCampaign.status == "active",
            RoomFireCampaign.kind.in_(
                ["normal", "purple"]
            ),
        ).limit(1)
    )

    if active and kind != "followers":
        raise HTTPException(409, "fire_already_active")

    if kind in COOLDOWNS:
        field = (
            "last_followers_at"
            if kind == "followers"
            else "last_normal_at"
        )

        remaining = cooldown_remaining(
            kind, getattr(state, field), now
        )

        if remaining.total_seconds() > 0:
            raise HTTPException(
                429,
                detail={
                    "code": "fire_cooldown",
                    "remaining_seconds": int(
                        remaining.total_seconds()
                    ) + 1,
                },
            )

        setattr(state, field, now)

    if kind == "purple":
        if state.purple_rights <= 0:
            raise HTTPException(409, "no_purple_rights")

        state.purple_rights = consume_purple(
            state.purple_rights
        )

    campaign = RoomFireCampaign(
        id=uuid4().hex,
        room_id=room.id,
        actor_id=actor.id,
        kind=kind,
        status="active",
        target=TARGETS.get(kind, 0),
        arrived=0,
        next_dispatch_at=now,
    )

    db.add(campaign)
    db.flush()

    return {
        "campaign_id": campaign.id,
        "kind": kind,
        "target": campaign.target,
        "arrived": 0,
        "purple_rights": state.purple_rights,
        "gift_progress": state.gift_progress,
    }


def fire_status(db, room_id, can_manage):
    from math import ceil

    now = datetime.now(timezone.utc)

    active = db.scalar(
        select(RoomFireCampaign).where(
            RoomFireCampaign.room_id == room_id,
            RoomFireCampaign.status == "active",
            RoomFireCampaign.kind.in_(
                ["normal", "purple"]
            ),
        ).limit(1)
    )

    result = {
        "enabled": True,
        "room_id": room_id,
        "can_manage": bool(can_manage),
        "active_fire": None,
    }

    if active:
        result["active_fire"] = {
            "kind": active.kind,
            "arrived": active.arrived,
            "target": active.target,
        }

    if not can_manage:
        return result

    state = db.get(RoomFireState, room_id)

    followers_at = (
        state.last_followers_at if state else None
    )

    normal_at = (
        state.last_normal_at if state else None
    )

    followers_remaining = ceil(
        cooldown_remaining(
            "followers", followers_at, now
        ).total_seconds()
    )

    normal_remaining = ceil(
        cooldown_remaining(
            "normal", normal_at, now
        ).total_seconds()
    )

    rights = state.purple_rights if state else 0
    progress = state.gift_progress if state else 0

    from .room_fire_worker import enabled

    available = enabled()

    result.update({
        "start_enabled": available,
        "gift_progress": progress,
        "gift_threshold": 1500,
        "purple_rights": rights,
        "followers_remaining": followers_remaining,
        "normal_remaining": normal_remaining,
        "can_start_followers": bool(
            available and followers_remaining == 0
        ),
        "can_start_normal": bool(
            available and not active
            and normal_remaining == 0
        ),
        "can_start_purple": bool(
            available and not active and rights > 0
        ),
        "server_time": now.isoformat(),
    })

    return result
