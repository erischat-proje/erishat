"""Resolve approved personal avatars without overwriting cosmetics."""

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import object_session

from .custom_avatar import CustomAvatarLease
from .custom_avatar_media import CustomAvatarMedia

API_ORIGIN = (
    "https://erischat-api-production.up.railway.app/v1"
)


def effective_avatar(user, fallback):
    from .custom_avatar_routes import enabled, eligible
    from .moderation import active_ban

    if not enabled() or not user.is_active:
        return fallback

    db = object_session(user)

    if db is None:
        return fallback

    now = datetime.now(timezone.utc)

    with db.no_autoflush:
        asset_id = db.scalar(
            select(CustomAvatarMedia.approved_id)
            .join(
                CustomAvatarLease,
                CustomAvatarLease.user_id
                == CustomAvatarMedia.user_id,
            )
            .where(
                CustomAvatarMedia.user_id == user.id,
                CustomAvatarMedia.approved_id.is_not(None),
                CustomAvatarMedia.approved_image.is_not(None),
                CustomAvatarLease.expires_at > now,
            )
        )

        if not asset_id:
            return fallback

        if not eligible(db, user):
            return fallback

        if active_ban(db, user.id):
            return fallback

    return API_ORIGIN + "/custom-avatar/image/" + asset_id


def sql_avatar(cls):
    """Resolve approved avatars in SQL rankings."""
    from sqlalchemy import (
        case, func, or_, literal,
    )
    from sqlalchemy.orm import aliased
    from . import staff_identity
    from .custom_avatar_routes import enabled
    from .dealer_routes import (
        DealerInventory, DealerDesignation,
    )
    from .admin_models import UserBan
    from .ban_workflow_models import UserBrowserDevice

    normal = staff_identity.expression(
        cls, '_avatar_asset',
        staff_identity.AVATAR, 'avatar_asset'
    )

    if not enabled():
        return normal

    staff = select(staff_identity.STAFF.c.user_id).where(
        staff_identity.STAFF.c.user_id == cls.id,
        staff_identity.STAFF.c.role.in_(
            staff_identity.ROLES
        ),
    ).correlate(cls).exists()

    dealer = select(DealerInventory.user_id).outerjoin(
        DealerDesignation,
        DealerDesignation.user_id == DealerInventory.user_id,
    ).where(
        DealerInventory.user_id == cls.id,
        DealerInventory.active.is_(True),
        func.coalesce(
            DealerDesignation.kind, "dealer"
        ).in_(("dealer", "support")),
    ).correlate(cls).exists()

    own_device = aliased(UserBrowserDevice)
    other_device = aliased(UserBrowserDevice)

    device_match = select(own_device.user_id).join(
        other_device,
        own_device.device_hash == other_device.device_hash,
    ).where(
        own_device.user_id == cls.id,
        other_device.user_id == UserBan.user_id,
    ).correlate(cls, UserBan).exists()

    banned = select(UserBan.id).where(
        UserBan.active.is_(True),
        or_(
            UserBan.expires_at.is_(None),
            UserBan.expires_at > func.now(),
        ),
        or_(
            UserBan.user_id == cls.id,
            (UserBan.ban_type == "device") & device_match,
        ),
    ).correlate(cls).exists()

    custom = select(
        literal(API_ORIGIN + "/custom-avatar/image/")
        + CustomAvatarMedia.approved_id
    ).join(
        CustomAvatarLease,
        CustomAvatarLease.user_id == CustomAvatarMedia.user_id,
    ).where(
        CustomAvatarMedia.user_id == cls.id,
        CustomAvatarMedia.approved_id.is_not(None),
        CustomAvatarMedia.approved_image.is_not(None),
        CustomAvatarLease.expires_at > func.now(),
    ).correlate(cls).scalar_subquery()

    return case(
        (cls.is_active.is_(True)
         & ~staff & ~dealer & ~banned,
         func.coalesce(custom, normal)),
        else_=normal,
    ).label("avatar_asset")
