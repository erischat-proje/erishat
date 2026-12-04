"""Private moderation queue for paid personal avatars."""

import json

from datetime import datetime, timezone
from uuid import UUID

from fastapi import (
    APIRouter, Depends, Header,
    HTTPException, Query, Response,
)
from pydantic import BaseModel, Field, StrictBool
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import User
from .admin_models import AdminRole, AdminAuditLog
from .security_center import access_grant
from .custom_avatar import (
    CustomAvatarLease, require_active,
)
from .custom_avatar_media import (
    CustomAvatarMedia, lock_owner,
)


class ReviewRequest(BaseModel):
    pending_id: UUID
    approve: StrictBool
    reason: str = Field(default="", max_length=500)


def require_da(db, actor, authorization):
    access_grant(db, actor, authorization)

    role = db.get(
        AdminRole,
        actor.id,
        populate_existing=True,
    )

    if role is None or role.role != "DA":
        raise HTTPException(403, "DA yetkisi gerekli.")


def review(db, user_id, pending_id, approve, reason):
    """A stale review cannot approve a replacement image."""

    lock_owner(db, user_id)

    row = db.get(
        CustomAvatarMedia,
        user_id,
        populate_existing=True,
        with_for_update=True,
    )

    if row is None or row.pending_id != str(pending_id):
        raise HTTPException(
            409,
            "Görsel değişti. Listeyi yenileyin.",
        )

    if row.pending_image is None:
        raise HTTPException(
            409, "Bekleyen görsel bulunamadı."
        )

    reason = reason.strip()

    if approve:
        require_active(db, user_id)

        row.approved_id = row.pending_id
        row.approved_image = row.pending_image
        row.rejection_reason = None
    else:
        if not reason:
            raise HTTPException(
                422, "Ret nedeni gerekli."
            )

        row.rejection_reason = reason

    row.pending_id = None
    row.pending_image = None
    row.reviewed_at = datetime.now(timezone.utc)

    db.flush()

    return {
        "ok": True,
        "status": "approved" if approve else "rejected",
        "approved_id": row.approved_id,
        "spent": 0,
    }


def register_auth(current_user):
    router = APIRouter(
        prefix="/v1/admin/custom-avatar",
        tags=["custom-avatar-moderation"],
    )

    @router.get("/pending")
    def pending(
        limit: int = Query(30, ge=1, le=50),
        offset: int = Query(0, ge=0, le=10000),
        db: Session = Depends(get_db),
        actor: User = Depends(current_user),
        authorization: str | None = Header(default=None),
    ):
        require_da(db, actor, authorization)

        now = datetime.now(timezone.utc)

        rows = db.execute(
            select(
                CustomAvatarMedia.user_id,
                CustomAvatarMedia.pending_id,
                CustomAvatarMedia.submitted_at,
                User.public_id,
                User.nickname,
                CustomAvatarLease.expires_at,
            )
            .join(
                User,
                User.id == CustomAvatarMedia.user_id,
            )
            .join(
                CustomAvatarLease,
                CustomAvatarLease.user_id == User.id,
            )
            .where(
                CustomAvatarMedia.pending_id.is_not(None),
                User.is_active.is_(True),
                CustomAvatarLease.expires_at > now,
            )
            .order_by(
                CustomAvatarMedia.submitted_at,
                CustomAvatarMedia.user_id,
            )
            .offset(offset)
            .limit(limit + 1)
        ).all()

        return {
            "items": [
                dict(row._mapping)
                for row in rows[:limit]
            ],
            "has_more": len(rows) > limit,
        }

    @router.get("/pending/{pending_id}/image")
    def pending_image(
        pending_id: UUID,
        db: Session = Depends(get_db),
        actor: User = Depends(current_user),
        authorization: str | None = Header(default=None),
    ):
        require_da(db, actor, authorization)

        image = db.scalar(
            select(CustomAvatarMedia.pending_image)
            .where(
                CustomAvatarMedia.pending_id
                == str(pending_id)
            )
        )

        if image is None:
            raise HTTPException(
                404, "Görsel bulunamadı."
            )

        return Response(
            content=image,
            media_type="image/webp",
            headers={
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )

    @router.post("/{user_id}/review")
    def review_image(
        user_id: str,
        payload: ReviewRequest,
        db: Session = Depends(get_db),
        actor: User = Depends(current_user),
        authorization: str | None = Header(default=None),
    ):
        try:
            require_da(db, actor, authorization)

            result = review(
                db,
                user_id,
                payload.pending_id,
                payload.approve,
                payload.reason,
            )

            require_da(db, actor, authorization)

            db.add(AdminAuditLog(
                admin_id=actor.id,
                action=(
                    "custom_avatar_approve"
                    if payload.approve
                    else "custom_avatar_reject"
                ),
                target_user_id=user_id,
                target_id=str(payload.pending_id),
                details=json.dumps({
                    "status": result["status"],
                    "reason": payload.reason,
                }, ensure_ascii=False),
            ))

            db.commit()

            return result

        except Exception:
            db.rollback()
            raise


    @router.get("/approved")
    def approved_lookup(
        public_id: str = Query(pattern=r"^[0-9]{10,12}$"),
        db: Session = Depends(get_db),
        actor: User = Depends(current_user),
        authorization: str | None = Header(default=None),
    ):
        require_da(db, actor, authorization)

        row = db.execute(
            select(
                User.id,
                User.public_id,
                User.nickname,
                CustomAvatarMedia.approved_id,
            )
            .join(
                CustomAvatarMedia,
                CustomAvatarMedia.user_id == User.id,
            )
            .where(
                User.public_id == public_id,
                CustomAvatarMedia.approved_id.is_not(None),
            )
        ).one_or_none()

        if row is None:
            raise HTTPException(404, "Onaylı avatar bulunamadı.")

        return dict(row._mapping)

    @router.get("/approved/{asset_id}/image")
    def approved_image(
        asset_id: UUID,
        db: Session = Depends(get_db),
        actor: User = Depends(current_user),
        authorization: str | None = Header(default=None),
    ):
        require_da(db, actor, authorization)

        image = db.scalar(
            select(CustomAvatarMedia.approved_image)
            .where(
                CustomAvatarMedia.approved_id == str(asset_id)
            )
        )

        if image is None:
            raise HTTPException(404, "Görsel bulunamadı.")

        return Response(
            content=image,
            media_type="image/webp",
            headers={
                "Cache-Control": "private, no-store",
                "X-Content-Type-Options": "nosniff",
            },
        )

    @router.post("/{user_id}/revoke")
    def revoke_image(
        user_id: str,
        payload: ReviewRequest,
        db: Session = Depends(get_db),
        actor: User = Depends(current_user),
        authorization: str | None = Header(default=None),
    ):
        try:
            require_da(db, actor, authorization)

            reason = payload.reason.strip()

            if payload.approve or not reason:
                raise HTTPException(422, "Kaldırma nedeni gerekli.")

            target = db.scalar(
                select(User)
                .where(User.id == user_id)
                .with_for_update()
            )

            if target is None:
                raise HTTPException(404, "Kullanıcı bulunamadı.")

            row = db.get(
                CustomAvatarMedia,
                user_id,
                populate_existing=True,
                with_for_update=True,
            )

            if (
                row is None
                or row.approved_id != str(payload.pending_id)
            ):
                raise HTTPException(
                    409, "Avatar değişti. Yeniden sorgulayın."
                )

            row.approved_id = None
            row.approved_image = None
            row.rejection_reason = reason
            row.reviewed_at = datetime.now(timezone.utc)

            require_da(db, actor, authorization)

            db.add(AdminAuditLog(
                admin_id=actor.id,
                action="custom_avatar_revoke",
                target_user_id=user_id,
                target_id=str(payload.pending_id),
                details=json.dumps({
                    "reason": reason
                }, ensure_ascii=False),
            ))

            db.commit()

            return {"ok": True, "status": "revoked"}

        except Exception:
            db.rollback()
            raise

    return router
