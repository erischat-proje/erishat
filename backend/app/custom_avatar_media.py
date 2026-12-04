"""Private pending and approved custom avatar storage."""

from datetime import datetime, timezone
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import (
    String, DateTime, ForeignKey,
    LargeBinary, select,
)
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import User
from . import staff_identity
from .custom_avatar import require_active
from .custom_avatar_image import (
    MAX_BYTES, normalize_image,
)


class CustomAvatarMedia(Base):
    __tablename__ = "custom_avatar_media_v1"

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )

    approved_id: Mapped[str | None] = mapped_column(
        String(36), unique=True, nullable=True
    )

    approved_image: Mapped[bytes | None] = mapped_column(
        LargeBinary, nullable=True, deferred=True
    )

    pending_id: Mapped[str | None] = mapped_column(
        String(36), unique=True, nullable=True
    )

    pending_image: Mapped[bytes | None] = mapped_column(
        LargeBinary, nullable=True, deferred=True
    )

    submitted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    reviewed_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    rejection_reason: Mapped[str | None] = mapped_column(
        String(500), nullable=True
    )


def lock_owner(db, user_id):
    from .dealer_routes import (
        require_role_cosmetics_unlocked
    )

    require_role_cosmetics_unlocked(db, user_id)

    user = db.scalar(
        select(User)
        .where(User.id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )

    if user is None or not user.is_active:
        raise HTTPException(
            404, "Kullanıcı bulunamadı."
        )

    staff_identity.require_editable(user)

    return user


def submit_image(db, user_id, data):
    """Activate validated image without charging or extending."""

    if len(data) > MAX_BYTES:
        raise HTTPException(
            413, "Görsel en fazla 5 MB olabilir."
        )

    try:
        normalized = normalize_image(data)
    except ValueError:
        raise HTTPException(
            422, "Geçerli JPG, PNG veya WebP seçin."
        )

    lock_owner(db, user_id)
    lease = require_active(db, user_id)

    row = db.get(
        CustomAvatarMedia,
        user_id,
        populate_existing=True,
        with_for_update=True,
    )

    if row is None:
        row = CustomAvatarMedia(user_id=user_id)
        db.add(row)

    row.approved_id = str(uuid4())
    row.approved_image = normalized
    row.pending_id = None
    row.pending_image = None
    row.submitted_at = datetime.now(timezone.utc)
    row.reviewed_at = None
    row.rejection_reason = None

    db.flush()

    return {
        "ok": True,
        "status": "active",
        "approved_id": row.approved_id,
        "expires_at": lease.expires_at.isoformat(),
        "spent": 0,
    }
