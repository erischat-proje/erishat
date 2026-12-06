"""Metadata-only social safety review queue."""

import hashlib
import json
from pydantic import BaseModel, Field
from typing import Literal
from datetime import datetime

from fastapi import (
    APIRouter, Depends, HTTPException,
    Query, Response
)

from sqlalchemy import (
    String, Integer, DateTime, ForeignKey,
    UniqueConstraint, select, func
)

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Mapped, mapped_column, Session

from .db import Base, get_db
from .models import User
from .admin_models import AdminRole, AdminAuditLog
from .social_safety import require_public_media


class SocialSafetyReview(Base):

    __tablename__ = "social_safety_reviews"

    __table_args__ = (
        UniqueConstraint(
            "user_id", "sha256", "surface",
            name="uq_social_safety_review"
        ),
    )

    id: Mapped[int] = mapped_column(
        Integer, primary_key=True
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True
    )

    sha256: Mapped[str] = mapped_column(String(64))

    surface: Mapped[str] = mapped_column(String(16))

    status: Mapped[str] = mapped_column(
        String(24), default="pending", index=True
    )

    appeal: Mapped[str | None] = mapped_column(
        String(500), nullable=True
    )

    decision_note: Mapped[str | None] = mapped_column(
        String(500), nullable=True
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now()
    )


def check_public_media(
    db, user_id, surface, data, mime, public=True
):

    try:
        require_public_media(data, mime, public)

    except HTTPException as error:

        if error.status_code != 422:
            raise

        digest = hashlib.sha256(data).hexdigest()

        # Discard pending post edits before recording rejection.
        db.rollback()

        try:

            owner = db.scalar(
                select(User)
                .where(User.id == user_id)
                .with_for_update()
            )

            if owner is None or not owner.is_active:
                raise HTTPException(403, "Hesap aktif degil.")

            row = db.scalar(
                select(SocialSafetyReview).where(
                    SocialSafetyReview.user_id == user_id,
                    SocialSafetyReview.sha256 == digest,
                    SocialSafetyReview.surface == surface
                )
            )

            if row is None:
                row = SocialSafetyReview(
                    user_id=user_id,
                    sha256=digest,
                    surface=surface
                )
                db.add(row)
                db.flush()

            review_id = row.id

            db.commit()

        except SQLAlchemyError:
            db.rollback()
            raise HTTPException(
                503, "Inceleme kaydi olusturulamadi."
            ) from None

        raise HTTPException(
            422,
            f"Medya yayinlanmadi. Inceleme no: {review_id}"
        ) from None


def serialize(row):
    return {
        "id": row.id,
        "user_id": row.user_id,
        "surface": row.surface,
        "status": row.status,
        "appeal": row.appeal,
        "decision_note": row.decision_note,
        "created_at": row.created_at
    }


class AppealInput(BaseModel):
    explanation: str = Field(
        min_length=3, max_length=500
    )


class DecisionInput(BaseModel):
    decision: Literal["dismissed", "closed"]
    reason: str = Field(
        min_length=3, max_length=500
    )


def register_auth(current_user):

    router = APIRouter(
        prefix="/v1/social-safety"
    )

    @router.get("/mine")
    def mine(
        response: Response,
        limit: int = Query(50, ge=1, le=100),
        before: int = Query(2147483647, ge=1),
        db: Session = Depends(get_db),
        actor: User = Depends(current_user)
    ):
        response.headers["Cache-Control"] = "private, no-store"

        rows = db.scalars(
            select(SocialSafetyReview)
            .where(
                SocialSafetyReview.user_id == actor.id,
                SocialSafetyReview.id < before
            )
            .order_by(SocialSafetyReview.id.desc())
            .limit(limit)
        )

        return [serialize(row) for row in rows]

    @router.get("/admin/queue")
    def queue(
        response: Response,
        limit: int = Query(50, ge=1, le=100),
        before: int = Query(2147483647, ge=1),
        db: Session = Depends(get_db),
        actor: User = Depends(current_user)
    ):

        role = db.get(
            AdminRole, actor.id,
            populate_existing=True
        )

        if (
            not actor.is_active or role is None
            or role.role not in {"FA", "DA"}
        ):
            raise HTTPException(403, "Yetki gerekli.")

        response.headers["Cache-Control"] = "private, no-store"

        rows = db.scalars(
            select(SocialSafetyReview)
            .where(
                SocialSafetyReview.status.in_(
                    ["pending", "appealed"]
                ),
                SocialSafetyReview.id < before
            )
            .order_by(SocialSafetyReview.id.desc())
            .limit(limit)
        )

        return [serialize(row) for row in rows]

    @router.post("/{review_id}/appeal")
    def appeal(
        review_id: int,
        payload: AppealInput,
        db: Session = Depends(get_db),
        actor: User = Depends(current_user)
    ):

        row = db.scalar(
            select(SocialSafetyReview)
            .where(
                SocialSafetyReview.id == review_id,
                SocialSafetyReview.user_id == actor.id
            )
            .with_for_update()
        )

        if row is None:
            raise HTTPException(404, "Kayit bulunamadi.")

        if row.status != "pending":
            raise HTTPException(409, "Itiraz kullanilamaz.")

        explanation = payload.explanation.strip()

        if len(explanation) < 3:
            raise HTTPException(422, "Aciklama gerekli.")

        row.appeal = explanation
        row.status = "appealed"

        db.commit()

        return serialize(row)

    @router.post("/admin/{review_id}/decision")
    def decide(
        review_id: int,
        payload: DecisionInput,
        db: Session = Depends(get_db),
        actor: User = Depends(current_user)
    ):

        role = db.scalar(
            select(AdminRole)
            .where(AdminRole.user_id == actor.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )

        if (
            not actor.is_active or role is None
            or role.role not in {"FA", "DA"}
        ):
            raise HTTPException(403, "Yetki gerekli.")

        row = db.scalar(
            select(SocialSafetyReview)
            .where(SocialSafetyReview.id == review_id)
            .with_for_update()
        )

        if row is None:
            raise HTTPException(404, "Kayit bulunamadi.")

        if row.user_id == actor.id:
            raise HTTPException(403, "Kendi kaydinizi inceleyemezsiniz.")

        if row.status not in {"pending", "appealed"}:
            raise HTTPException(409, "Karar zaten verildi.")

        reason = payload.reason.strip()

        if len(reason) < 3:
            raise HTTPException(422, "Karar nedeni gerekli.")

        row.status = payload.decision
        row.decision_note = reason

        db.add(AdminAuditLog(
            admin_id=actor.id,
            action="social_safety_decision",
            target_user_id=row.user_id,
            target_id=str(row.id),
            details=json.dumps({
                "decision": payload.decision,
                "role": role.role
            })
        ))

        db.commit()

        return serialize(row)

    return router
