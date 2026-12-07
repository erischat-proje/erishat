"""One-time first-party promotional rewards."""
import os
from typing import Literal
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import (
    String, Integer, ForeignKey, DateTime,
    CheckConstraint, select, func
)
from sqlalchemy.orm import Session, Mapped, mapped_column
from sqlalchemy.exc import IntegrityError, OperationalError

from .db import Base, get_db
from .models import User

router = APIRouter(
    prefix="/v1/social-rewards",
    tags=["social-rewards"]
)

CHANNELS = ("tiktok", "instagram", "telegram")
AMOUNT = 100

Channel = Literal["tiktok", "instagram", "telegram"]


class SocialRewardClaim(Base):
    __tablename__ = "social_reward_claims_v22"

    user_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True
    )

    channel: Mapped[str] = mapped_column(
        String(16),
        primary_key=True
    )

    amount: Mapped[int] = mapped_column(
        Integer, nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False
    )

    __table_args__ = (
        CheckConstraint(
            "channel IN ('tiktok','instagram','telegram')",
            name="ck_social_reward_channel_v22"
        ),
        CheckConstraint(
            "amount = 100",
            name="ck_social_reward_amount_v22"
        ),
    )



class SocialRewardVisit(Base):
    __tablename__ = "social_reward_visits_v25"

    user_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True
    )

    channel: Mapped[str] = mapped_column(
        String(16),
        primary_key=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False
    )

    __table_args__ = (
        CheckConstraint(
            "channel IN ('tiktok','instagram','telegram')",
            name="ck_social_reward_visit_channel_v25"
        ),
    )


def enabled():
    return os.getenv(
        "LIDYACHAT_SOCIAL_REWARDS_ENABLED",
        "false"
    ).lower() == "true"


def status_for(db, user_id):
    claimed = set(db.scalars(
        select(SocialRewardClaim.channel).where(
            SocialRewardClaim.user_id == user_id
        )
    ))

    opened = set(db.scalars(
        select(SocialRewardVisit.channel).where(
            SocialRewardVisit.user_id == user_id
        )
    ))

    return {
        "enabled": enabled(),
        "channels": {
            channel: {
                "claimed": channel in claimed,
                "opened": channel in opened or channel in claimed,
                "amount": AMOUNT
            }
            for channel in CHANNELS
        },
        "earned": len(claimed) * AMOUNT,
        "maximum": 300
    }



def open_for(db, user_id, channel):
    if channel not in CHANNELS:
        raise HTTPException(422, "Invalid channel")

    if not enabled():
        raise HTTPException(403, "Rewards disabled")

    try:
        user = db.scalar(
            select(User)
            .where(User.id == user_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )

        if not user or not user.is_active:
            raise HTTPException(403, "Inactive account")

        key = (user_id, channel)

        if not db.get(SocialRewardVisit, key):
            db.add(SocialRewardVisit(
                user_id=user_id,
                channel=channel
            ))

        db.commit()

        return {
            "opened": True,
            "channel": channel
        }

    except IntegrityError:
        db.rollback()

        if db.get(SocialRewardVisit, (user_id, channel)):
            return {
                "opened": True,
                "channel": channel
            }

        raise HTTPException(409, "Visit conflict")

    except OperationalError:
        db.rollback()
        raise HTTPException(503, "Retry visit request")

    except Exception:
        db.rollback()
        raise


def claim_for(db, user_id, channel):
    if channel not in CHANNELS:
        raise HTTPException(422, "Invalid channel")

    if not enabled():
        raise HTTPException(403, "Rewards disabled")

    try:
        user = db.scalar(
            select(User)
            .where(User.id == user_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )

        if not user or not user.is_active:
            raise HTTPException(403, "Inactive account")

        existing = db.get(
            SocialRewardClaim,
            (user_id, channel)
        )

        if existing:
            return {
                "credited": False,
                "claimed": True,
                "amount": 0
            }

        if not db.get(
            SocialRewardVisit,
            (user_id, channel)
        ):
            raise HTTPException(
                403, "Open social channel first"
            )

        if int(user.lidya or 0) > 9223372036854775807 - AMOUNT:
            raise HTTPException(409, "Balance limit")

        db.add(SocialRewardClaim(
            user_id=user_id,
            channel=channel,
            amount=AMOUNT
        ))

        db.flush()

        db.info.update(
            lidya_operation="social_promotion_reward",
            lidya_reference_id=channel,
            lidya_details="first_party_promotion"
        )

        user.lidya = int(user.lidya or 0) + AMOUNT

        db.commit()

        return {
            "credited": True,
            "claimed": True,
            "amount": AMOUNT
        }

    except IntegrityError:
        db.rollback()

        if db.get(
            SocialRewardClaim,
            (user_id, channel)
        ):
            return {
                "credited": False,
                "claimed": True,
                "amount": 0
            }

        raise HTTPException(409, "Reward conflict")

    except OperationalError:
        db.rollback()
        raise HTTPException(503, "Retry reward request")

    except Exception:
        db.rollback()
        raise


def register_auth(current_user):

    @router.get("/status")
    def status(
        response: Response,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        response.headers["Cache-Control"] = "private, no-store"
        return status_for(db, user.id)

    @router.post("/open/{channel}")
    def open_channel(
        channel: Channel,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        return open_for(db, user.id, channel)

    @router.post("/claim/{channel}")
    def claim(
        channel: Channel,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        return claim_for(db, user.id, channel)

    return router
