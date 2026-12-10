from __future__ import annotations

from .runtime_tasks import database_task

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from uuid import uuid4
from pathlib import Path
import json
import os
from collections import defaultdict, deque
from typing import Literal
import time
import hashlib
from . import couple_gifts, relationship_rewards
from .relationship_models import Couple, CoupleRoom

from fastapi import APIRouter, Depends, HTTPException, Header, File, Form, UploadFile, Body
from fastapi.responses import Response
from pydantic import BaseModel, Field, StrictBool
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .db import get_db
from .models import User
from .room_models import RoomChatMessage, Room, RoomBan, RoomChatMute, RoomFollow, RoomGiftEvent, RoomMember, RoomModerator, RoomMusic, RoomMusicAccess, RoomSeat, RoomPassword, RoomWallpaper, RoomWallpaperState, RoomInvitation, RoomLivePresence
from . import seat_workflow
from . import room_fire_models
from .platform_models import Notification, UserBlock, UserFollow, VipStatus
from .platform_routes import vip_level_from_spend
from .admin_models import AdminRole, RoomAdminBan, UserBan
from .room_ban_rules import active_room_user_ban, require_room_access
from .moderation import require_feature
from .system_data import RoomIdRegistry
from .system_logs import record
from .support_models import SupportTicket
from .support_routes import SupportCreate
from .wallpapers import default_wallpaper, catalog as wallpaper_catalog, find as find_wallpaper

router = APIRouter(prefix="/v1/rooms", tags=["rooms"])

def _room_auth_unconfigured():
    raise HTTPException(status_code=500, detail="Room auth dependency is not configured")

_room_auth_impl = _room_auth_unconfigured
_room_disconnect_user = None
_room_live_control = None

def _room_auth_dependency(
    db: Session = Depends(get_db),
    authorization: str | None = Header(default=None),
):
    return _room_auth_impl(db, authorization)

current_user_dependency = _room_auth_dependency


LEVELS = {1: {"capacity": 35, "moderators": 2, "seats": 12, "required_spend": 0}, 2: {"capacity": 45, "moderators": 3, "seats": 12, "required_spend": 220_000}, 3: {"capacity": 55, "moderators": 4, "seats": 12, "required_spend": 410_000}, 4: {"capacity": 65, "moderators": 5, "seats": 12, "required_spend": 630_000}, 5: {"capacity": 75, "moderators": 6, "seats": 16, "required_spend": 840_000}, 6: {"capacity": 85, "moderators": 8, "seats": 16, "required_spend": 1_000_000}, 7: {"capacity": 95, "moderators": 10, "seats": 16, "required_spend": 1_240_000}, 8: {"capacity": 105, "moderators": 12, "seats": 16, "required_spend": 1_560_000}}
GIFT_RECIPIENT_PERCENT = 70
GIFT_ITEMS = json.loads(Path(__file__).with_name("gift_catalog.json").read_text(encoding="utf-8"))
GIFT_META = {gift["name"]: gift for gift in GIFT_ITEMS}
# Satış kataloğu 90 seçilmiş hediyeden oluşur.
# GIFT_META tüm eski hediyeleri geçmiş kayıtları için korur.
ACTIVE_GIFT_IDS = set(json.loads(
    Path(__file__).with_name("gift_active_ids.json").read_text(
        encoding="utf-8"
    )
))
if len(ACTIVE_GIFT_IDS) != 90 or not ACTIVE_GIFT_IDS <= {
    gift["id"] for gift in GIFT_ITEMS
}:
    raise RuntimeError("Aktif hediye kataloğu geçersiz")

GIFT_CATALOG = {
    gift["name"]: gift["price"]
    for gift in GIFT_ITEMS
    if gift["id"] in ACTIVE_GIFT_IDS
}

# LidyaChat yüzükleri: oda ve DM için ortak hediye kataloğu.
# İlişki/evlilik satın alma işlemlerinden bağımsızdır.
RING_GIFT_PRICES = {
    "copper": 1200,
    "silver": 2100,
    "gold": 2800,
}
RING_GIFT_NAMES = {
    "copper": "Bakır",
    "silver": "Gümüş",
    "gold": "Altın",
}

for _metal, _price in RING_GIFT_PRICES.items():
    for _number in range(1, 21):
        _ring_key = f"{_metal}-{_number}"
        if _ring_key in GIFT_CATALOG:
            raise RuntimeError(
                f"Yüzük hediye anahtarı çakışıyor: {_ring_key}"
            )
        GIFT_CATALOG[_ring_key] = _price
        GIFT_META[_ring_key] = {
            "id": _ring_key,
            "gift_key": _ring_key,
            "name": f"{RING_GIFT_NAMES[_metal]} Yüzük {_number}",
            "price": _price,
            "image_url": f"/relationship-assets/{_ring_key}.png",
            "tier": 1,
            "sound": "",
            "animation": "LidyaChat yüzük gönderim animasyonu",
        }


def gift_visual(key: str) -> dict:
    gift = GIFT_META.get(key, {})
    return {"id": gift.get("id"), "gift_id": gift.get("id"), "name": gift.get("name", key), "image_url": gift.get("image_url"),
            "tier": gift.get("tier"), "sound": gift.get("sound"),
            "animation_description": gift.get("animation")}

from .room_unicode import validate_room_name

class SFUMicrophoneRequest(BaseModel):
    enabled: StrictBool
    model_config = {"extra": "forbid"}


class RoomCreate(BaseModel): name: str = Field(min_length=1, max_length=256)
class RoomPasswordUpdate(BaseModel):
    password: str = Field(min_length=4, max_length=4, pattern=r"^\d{4}$")
    current_password: str | None = Field(default=None, min_length=4, max_length=4, pattern=r"^\d{4}$")
class RoomWallpaperUpdate(BaseModel): asset_key: str = Field(min_length=1, max_length=255); days: Literal[1, 7, 30]
class RoomJoinPayload(BaseModel): password: str | None = Field(default=None, max_length=4)
class RoomChatUpdate(BaseModel): enabled: bool
class RoomNameUpdate(BaseModel): name: str = Field(min_length=1, max_length=256)
class RoomThemeUpdate(BaseModel): theme: str = Field(min_length=1, max_length=32)
class RoomSeatCountUpdate(BaseModel): seat_count: int
class ModeratorUpdate(BaseModel): user_id: str = Field(min_length=1, max_length=64)
class BanUpdate(BaseModel): user_id: str = Field(min_length=1, max_length=64)
class RoomReportInput(BaseModel):
    reason: str = Field(min_length=1, max_length=200)
    attachments: list[str] = Field(default_factory=list, max_length=3)
class MusicPlaybackUpdate(BaseModel):
    playback_action: str = Field(alias="action")
    position_seconds: int = Field(default=0, ge=0, le=86400)
    model_config = {"populate_by_name": True}
class RoomMembershipPrice(BaseModel):
    price_lidya: int = Field(
        strict=True, ge=0, le=1000000000
    )


class RoomMembershipJoin(BaseModel):
    expected_price: int = Field(
        strict=True, ge=0, le=1000000000
    )


class RoomInvite(BaseModel): user_id: str = Field(min_length=1, max_length=64)
class GiftSend(BaseModel):
    recipient_id: str | None = Field(default=None, max_length=64)
    target: Literal["user", "mic", "room"] = "user"
    gift_key: str = Field(min_length=1, max_length=64)
    quantity: int = Field(ge=1, le=99)
    bag_request_id: str | None = Field(default=None, min_length=1, max_length=128)
    pk_battle_id: str | None = Field(default=None, min_length=1, max_length=64)
    pk_request_id: str | None = Field(default=None, min_length=1, max_length=128)
class MusicCreate(BaseModel):
    title: str = Field(min_length=1, max_length=128); source_url: str = Field(min_length=1, max_length=2000)
class RTCSignal(BaseModel):
    target_id: str = Field(min_length=1, max_length=64)
    type: Literal["offer", "answer", "ice-candidate", "leave"]
    payload: dict = Field(default_factory=dict)
_RTC_SIGNAL_TTL = 60.0
_RTC_SIGNAL_LIMIT = 100
_rtc_signals: dict[str, deque] = defaultdict(deque)

def _prune_rtc_signals(room_id: str) -> deque:
    queue = _rtc_signals[room_id]
    cutoff = time.monotonic() - _RTC_SIGNAL_TTL
    while queue and queue[0]["ts"] < cutoff:
        queue.popleft()
    while len(queue) > _RTC_SIGNAL_LIMIT:
        queue.popleft()
    return queue

def level_for_spend(spend: int) -> int:
    current = 1
    for level, rule in LEVELS.items():
        if spend >= rule["required_spend"]: current = level
    return current

def gift_level_for_price(price: int) -> int:
    if price <= 29: return 1
    if price <= 99: return 2
    if price <= 499: return 3
    if price <= 999: return 4
    if price <= 9_999: return 5
    if price <= 19_999: return 6
    if price <= 49_999: return 7
    if price <= 89_999: return 8
    return 9

GIFT_ANIMATION_PROFILES = {
    1: {"name": "none", "intensity": 0, "duration_ms": 0},
    2: {"name": "soft", "intensity": 1, "duration_ms": 900},
    3: {"name": "spark", "intensity": 2, "duration_ms": 1100},
    4: {"name": "flare", "intensity": 3, "duration_ms": 1300},
    5: {"name": "royal", "intensity": 4, "duration_ms": 1500},
    6: {"name": "treasure", "intensity": 5, "duration_ms": 1700},
    7: {"name": "grand", "intensity": 6, "duration_ms": 2100},
    8: {"name": "mythic", "intensity": 7, "duration_ms": 2500},
    9: {"name": "kroisos", "intensity": 8, "duration_ms": 3000},
}

def gift_presentation(price: int) -> dict:
    level = gift_level_for_price(int(price))
    profile = GIFT_ANIMATION_PROFILES[level]
    return {"level": level, "animation": level > 1, "animation_profile": profile["name"], "animation_intensity": profile["intensity"], "animation_duration_ms": profile["duration_ms"], "global_announcement": level >= 7}


def refresh_level(db: Session, room: Room) -> int:
    spend = db.scalar(select(func.coalesce(func.sum(RoomGiftEvent.total_price), 0)).where(RoomGiftEvent.room_id == room.id)) or 0
    new_level = level_for_spend(int(spend))
    if room.level != new_level:
        previous = room.level
        room.level = new_level
        db.add(Notification(user_id=room.owner_id, kind="room_level", title="Oda seviyesi yükseldi", body=f"{room.name} odası seviye {new_level} oldu."))
        db.commit()
    return new_level

def generate_room_public_id(db: Session) -> str:
    while True:
        candidate = f"{uuid4().int % 1_000_000_000_000:012d}"
        if not db.scalar(select(Room.id).where(Room.public_id == candidate)) and not db.scalar(select(RoomIdRegistry.room_id).where(RoomIdRegistry.public_id == candidate)):
            return candidate


def lookup_room_or_404(db: Session, room_id: str) -> Room:
    room = db.get(Room, room_id) or db.scalar(select(Room).where(Room.public_id == room_id))
    if not room: raise HTTPException(status_code=404, detail="Oda bulunamadı")
    house=couple_gifts.room_house(db,room.id)
    if house and not house.active:raise HTTPException(410,'Çift odası kapatıldı.')
    return room


def get_room_or_404(db: Session, room_id: str) -> Room:
    room = lookup_room_or_404(db, room_id)
    refresh_level(db, room)
    ensure_seats(db, room)
    return room

def require_owner(db: Session, room: Room, user: User) -> None:
    house=couple_gifts.room_house(db,room.id)
    if room.owner_id != user.id and not (house and house.active and user.id in (house.male_id,house.female_id)):raise HTTPException(403,'Sadece oda sahibi yapabilir')

def require_staff(db: Session, room: Room, user: User) -> None:
    if room.owner_id == user.id: return
    moderator = db.scalar(select(RoomModerator.id).where(RoomModerator.room_id == room.id, RoomModerator.user_id == user.id))
    if not moderator or not is_member(db, room.id, user.id): raise HTTPException(status_code=403, detail="Oda sahibi veya aktif moderatör olmalısınız")

def require_manageable_guest(db: Session, room: Room, actor: User, target_id: str) -> None:
    if target_id == room.owner_id:
        raise HTTPException(status_code=403, detail="Oda sahibi yönetilemez")
    if actor.id != room.owner_id and db.scalar(select(RoomModerator.id).where(
        RoomModerator.room_id == room.id, RoomModerator.user_id == target_id)):
        raise HTTPException(status_code=403, detail="Moderatörü yalnızca oda sahibi yönetebilir")


def ghost_active(db: Session, user_id: str) -> bool:
    admin = db.get(AdminRole, user_id)
    return bool(admin and admin.role == "DA" and admin.ghost_mode)


def reject_ghost(db: Session, user: User, action: str = "Bu işlemi yapmak") -> None:
    if ghost_active(db, user.id):
        raise HTTPException(status_code=403, detail=f"{action} için önce Ghost Mode’u kapatın.")


def is_member(db: Session, room_id: str, user_id: str) -> bool:
    if active_room_user_ban(db,room_id,user_id):return False
    member = db.scalar(select(RoomMember.id).where(RoomMember.room_id == room_id, RoomMember.user_id == user_id))
    if not member: return False
    room = db.get(Room, room_id)
    if room and room.owner_id != user_id and db.scalar(select(UserBlock.id).where(
        UserBlock.blocker_id == room.owner_id, UserBlock.blocked_id == user_id
    )): return False
    return True

def ensure_seats(db: Session, room: Room) -> list[RoomSeat] | None:
    # Lock before converting so concurrent room reads cannot move users twice.
    room = seat_workflow.lock_room(db, room)
    allowed = LEVELS[room.level]["seats"]
    current = int(room.seat_count or 0)
    layout_version = int(room.seat_layout_version or 0)
    migrating = layout_version < 3
    # Old oversized layouts become the highest permitted layout once. Explicit
    # 12-seat selections remain 12 after an upgrade; 16 unlocks at level five.
    target = current if current in (12, 16) and current <= allowed else allowed
    rows = list(db.scalars(select(RoomSeat).where(RoomSeat.room_id == room.id).order_by(RoomSeat.seat_number)))
    by_number = {row.seat_number: row for row in rows}
    if not migrating and target == current and all(n in by_number for n in range(1, target + 1)) and not any(n > target for n in by_number):
        # ROOM TURBO V1.6:
        # Reuse rows already loaded under the room lock.
        return rows
    for number in range(1, target + 1):
        if number not in by_number:
            row = RoomSeat(room_id=room.id, seat_number=number, locked=False, muted=False)
            db.add(row)
            by_number[number] = row
    # Clear the unique (room,user) slot before relocating overflow participants.
    # Membership is retained: anyone without a free seat stays as a listener.
    free = [by_number[n] for n in range(1, target + 1) if not by_number[n].user_id and not by_number[n].locked]
    overflow = [row for row in rows if row.seat_number > target]
    occupants = [(row.user_id, row.muted) for row in overflow if row.user_id]
    for row in overflow:
        row.user_id = None
    db.flush()
    for destination, (user_id, muted) in zip(free, occupants):
        destination.user_id, destination.muted = user_id, muted
    for row in overflow:
        db.delete(row)
    room.seat_count = target
    room.seat_layout_version = 3
    db.commit()


def room_is_locked(room):
    expiry=room.lock_expires_at
    if expiry and not expiry.tzinfo:expiry=expiry.replace(tzinfo=timezone.utc)
    return bool(room.locked and (not expiry or expiry>datetime.now(timezone.utc)))


def room_live_count_v2(db: Session, room_id: str) -> int:
    # Counts distinct live users, including listeners without a seat.
    # The heartbeat grace is intentionally longer than the 12s client ping.
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=48)
    return int(db.scalar(select(func.count(RoomLivePresence.user_id)).where(
        RoomLivePresence.room_id == room_id, RoomLivePresence.last_seen_at >= cutoff
    )) or 0)


def room_view_users(db, owner_id, seats):
    # Request-local batch lookup. No cross-request cache.
    user_ids = {
        seat.user_id
        for seat in seats
        if seat.user_id
    }

    if owner_id:
        user_ids.add(owner_id)

    if not user_ids:
        return {}

    return {
        row.id: row
        for row in db.scalars(
            select(User).where(
                User.id.in_(sorted(user_ids))
            )
        )
    }


def room_view(db: Session, room: Room, user: User | None = None) -> dict:
    from .vip_privileges import room_style
    from .nobility_appearance import public_appearance
    nobility_at = datetime.now(timezone.utc)

    validated_seats = ensure_seats(db, room)
    spend = db.scalar(select(func.coalesce(func.sum(RoomGiftEvent.total_price), 0)).where(RoomGiftEvent.room_id == room.id)) or 0
    members = room_live_count_v2(db, room.id)
    moderators = list(db.scalars(select(RoomModerator.user_id).where(RoomModerator.room_id == room.id)))
    if validated_seats is not None:
        seats = validated_seats
    else:
        # A layout migration may have moved or removed occupants.
        # Reload the authoritative committed seat layout.
        seats = list(db.scalars(
            select(RoomSeat)
            .where(
                RoomSeat.room_id == room.id,
                RoomSeat.seat_number <= room.seat_count,
            )
            .order_by(RoomSeat.seat_number)
        ))

    users_by_id = room_view_users(
        db, room.owner_id, seats
    )

    owner_user = users_by_id.get(room.owner_id)
    current_id = str(user.id) if user else ""
    couple_house=couple_gifts.room_house(db,room.id)
    is_owner = bool(user and (str(room.owner_id) == current_id or (couple_house and couple_house.active and current_id in (couple_house.male_id,couple_house.female_id))))
    is_moderator = bool(
        user
        and any(str(x) == current_id for x in moderators)
        and is_member(db,room.id,user.id)
    )
    current_seat = next((s.seat_number for s in seats if user and str(s.user_id or "") == current_id), None)
    can_manage = bool(is_owner or is_moderator)
    public_seats = []
    for s in seats:
        seat_user = users_by_id.get(s.user_id) if s.user_id else None
        public_seats.append({
            "nobility": public_appearance(
                db, seat_user.id if seat_user else None,
                nobility_at,
            ),
            "seat_number": s.seat_number, "user_id": s.user_id, "user_name": (getattr(seat_user, "nickname", None) or getattr(seat_user, "username", None) or str(s.user_id)) if seat_user else None, "avatar": getattr(seat_user, "avatar", None) if seat_user else None, "avatar_asset": getattr(seat_user, "avatar_asset", None) if seat_user else None, "frame_asset": _welcome_key(db, seat_user, "frame"), "locked": bool(s.locked), **({"muted": bool(s.muted)} if can_manage else {})})
    wallpaper = db.get(RoomWallpaper, room.id)
    wallpaper_expiry = wallpaper.paid_until if wallpaper and wallpaper.paid_until.tzinfo else (wallpaper.paid_until.replace(tzinfo=timezone.utc) if wallpaper else None)
    if wallpaper:
        from .appearance_refresh import refresh_room
        refresh_room(db, room, wallpaper)
    wallpaper_choice = find_wallpaper(wallpaper.asset_key) if wallpaper else None
    owner_vip = db.get(VipStatus, room.owner_id) if wallpaper_choice and wallpaper_choice["tier"] == "vip" else None
    vip_unlocked = bool(wallpaper_choice and wallpaper_choice.get("free")) or bool(owner_vip and int(owner_vip.level or 0) >= int(wallpaper_choice["vip_level"]))
    reward_unlocked=bool(wallpaper_choice and wallpaper_choice['tier']=='relationship' and relationship_rewards.owns_wallpaper(db,room.owner_id,wallpaper_choice['asset']))
    wallpaper_active = bool(reward_unlocked or vip_unlocked or (wallpaper_expiry and wallpaper_expiry > datetime.now(timezone.utc)))
    if wallpaper_choice and wallpaper_choice['tier']=='relationship':wallpaper_active=reward_unlocked
    if wallpaper_choice and wallpaper_choice['tier']=='vip':wallpaper_active=vip_unlocked
    wallpaper_state = db.get(RoomWallpaperState, room.id)
    wallpaper_applied = bool(wallpaper_state.applied) if wallpaper_state else wallpaper_active
    wallpaper_item = wallpaper_choice if wallpaper_active else None
    is_following = bool(user and db.scalar(select(RoomFollow.id).where(RoomFollow.room_id == room.id, RoomFollow.user_id == user.id)))
    return {
        "owner_nobility": public_appearance(
            db, room.owner_id, nobility_at,
        ),
        "vip_benefits": room_style(db,room), "room_type": "couple" if (
            couple_house is not None or
            room.id.startswith("couple_")
        ) else "personal", "couple_id":couple_house.id if couple_house and couple_house.active else None, "id": room.id, "public_id": room.public_id, "name": room.name, "owner_id": room.owner_id, "owner_name": (getattr(owner_user, "nickname", None) or getattr(owner_user, "username", None) or str(room.owner_id)), "owner_avatar_asset": getattr(owner_user, "avatar_asset", None), "owner_frame_asset": _welcome_key(db, owner_user, "frame"), "owner_avatar": getattr(owner_user, "avatar", None), "level": room.level,
        "seat_count": int(room.seat_count or LEVELS[room.level]["seats"]), "seat_permission":seat_workflow.enabled(db,room.id),
        "theme": room.theme, "is_active": room.is_active, "is_following": is_following, "capacity": LEVELS[room.level]["capacity"], "chat_enabled": room.chat_enabled, "locked": room_is_locked(room), "password_set": db.get(RoomPassword, room.id) is not None, "member_count": members, "spent_lidya": int(spend), "wallpaper_asset": wallpaper.asset_key if wallpaper_active and wallpaper_applied else None, "wallpaper_asset_path": wallpaper_item["asset"] if wallpaper_active and wallpaper_applied and wallpaper_item else default_wallpaper(owner_user), "wallpaper_owned_asset": wallpaper.asset_key if wallpaper_active else None, "wallpaper_owned_asset_path": wallpaper_item["asset"] if wallpaper_active and wallpaper_item else None, "wallpaper_applied": bool(wallpaper_active and wallpaper_applied), "wallpaper_expires_at": wallpaper.paid_until if wallpaper_active and not vip_unlocked else None, "moderators": moderators if can_manage else [], "seats": public_seats, "current_user_id": current_id or None, "current_user_seat": current_seat, "is_owner": is_owner, "is_moderator": is_moderator, "can_manage": can_manage, "management": {"rename": can_manage and is_owner, "lock_room": can_manage, "password": can_manage, "moderators": is_owner, "seat_controls": can_manage, "chat_settings": can_manage}}

@router.post("", status_code=201)
def create_room_placeholder(payload: RoomCreate, db: Session = Depends(get_db), user: User = Depends(lambda: None)):
    raise HTTPException(status_code=500, detail="room auth dependency not configured")

def personal_room_filter():
    """Exclude active and historical couple rooms."""
    return (
        ~Room.id.in_(select(CoupleRoom.room_id)),
        ~Room.id.startswith("couple_", autoescape=True),
    )


def require_legacy_voice(room_id):

    from .room_sfu_mode import (
        legacy_signaling_allowed
    )

    if not legacy_signaling_allowed(room_id):
        raise HTTPException(
            409, detail="Voice transport mismatch"
        )


def require_sfu_reconciliation(db, room_id):

    from .room_sfu_reconcile import (
        reconciliation_configured
    )
    from .room_sfu_mode import (
        voice_provider, SFU
    )

    if (
        voice_provider(room_id) != SFU
        or not reconciliation_configured(room_id)
        or db.get_bind().dialect.name != "postgresql"
    ):

        raise HTTPException(
            503,
            detail="Voice service unavailable"
        )


def sfu_member_states(db, room, user_ids):

    from sqlalchemy import and_, or_
    from sqlalchemy.orm import aliased
    from .ban_workflow_models import BanPresence, UserBrowserDevice
    from .support_models import SupportAgent
    from .room_ban_models import RoomUserBan

    ids = tuple(dict.fromkeys(user_ids))

    if not room or not ids:
        return {}

    if len(ids) > 128:
        raise ValueError("Voice batch too large")

    now = datetime.now(timezone.utc)
    rid = room.id
    owner = room.owner_id

    def active(m):
        return and_(
            m.active.is_(True),
            or_(m.expires_at.is_(None), m.expires_at > now)
        )

    def deny(m, *conditions):
        return ~select(1).select_from(m).where(
            *conditions
        ).correlate(User).exists()

    device = aliased(UserBrowserDevice)
    peer = aliased(UserBrowserDevice)

    device_ban = select(1).select_from(device).join(
        peer, peer.device_hash == device.device_hash
    ).join(
        UserBan, UserBan.user_id == peer.user_id
    ).where(
        device.user_id == User.id,
        UserBan.ban_type == "device",
        active(UserBan)
    ).correlate(User).exists()

    fa = select(1).select_from(BanPresence).join(
        AdminRole, AdminRole.user_id == BanPresence.user_id
    ).where(
        BanPresence.user_id == User.id,
        AdminRole.role == "FA",
        BanPresence.restricted_until > now
    ).correlate(User).exists()

    support = select(1).select_from(SupportAgent).join(
        AdminRole, AdminRole.user_id == SupportAgent.user_id
    ).where(
        SupportAgent.user_id == User.id,
        AdminRole.role != "DA",
        SupportAgent.restricted_until > now
    ).correlate(User).exists()

    query = select(
        User.id, RoomSeat.id,
        RoomSeat.locked, RoomSeat.muted
    ).select_from(User).join(
        RoomMember,
        and_(RoomMember.user_id == User.id,
             RoomMember.room_id == rid)
    ).outerjoin(
        RoomSeat,
        and_(RoomSeat.user_id == User.id,
             RoomSeat.room_id == rid)
    ).where(
        User.id.in_(ids),
        User.is_active.is_(True),
        RoomMember.ghost.is_(False),
        deny(UserBan, UserBan.user_id == User.id,
             active(UserBan)),
        ~device_ban, ~fa, ~support,
        deny(AdminRole, AdminRole.user_id == User.id,
             AdminRole.role == "DA",
             AdminRole.ghost_mode.is_(True)),
        deny(RoomUserBan, RoomUserBan.room_id == rid,
             RoomUserBan.user_id == User.id,
             active(RoomUserBan)),
        deny(RoomBan, RoomBan.room_id == rid,
             RoomBan.user_id == User.id),
        deny(RoomAdminBan, RoomAdminBan.room_id == rid,
             active(RoomAdminBan)),
        or_(User.id == owner,
            deny(UserBlock, UserBlock.blocker_id == owner,
                 UserBlock.blocked_id == User.id))
    )

    return {
        uid: (bool(sid is not None and not locked),
              bool(sid is None or muted))
        for uid, sid, locked, muted in db.execute(query)
    }


def require_sfu_member(db, room, user):

    from .room_sfu import cohort_enabled

    if cohort_enabled() and room and user and user.is_active:

        if user.id in sfu_member_states(db, room, [user.id]):
            return

        _require_sfu_member_legacy(db, room, user)

        raise HTTPException(403, detail="Connection denied")

    return _require_sfu_member_legacy(db, room, user)


def _require_sfu_member_legacy(db, room, user):
    from .moderation import active_ban
    from . import ban_workflow, support_workflow

    if not room or not user or not user.is_active:
        raise HTTPException(403, detail="Connection denied")

    if (
        active_ban(db, user.id)
        or ban_workflow.restriction(db, user.id)
        or support_workflow.remaining_restriction(db, user.id)
    ):
        raise HTTPException(403, detail="Connection denied")

    require_room_access(db, room.id, user.id)
    reject_ghost(db, user)

    if not is_member(db, room.id, user.id):
        raise HTTPException(403, detail="Connection denied")

    if db.scalar(select(RoomMember.id).where(
        RoomMember.room_id == room.id,
        RoomMember.user_id == user.id,
        RoomMember.ghost.is_(True)
    )):
        raise HTTPException(
            403, detail="Connection denied"
        )

    if db.scalar(select(RoomBan.id).where(
        RoomBan.room_id == room.id,
        RoomBan.user_id == user.id
    )):
        raise HTTPException(403, detail="Connection denied")

    if db.scalar(select(RoomAdminBan).where(
        RoomAdminBan.room_id == room.id,
        RoomAdminBan.active.is_(True),
        (
            RoomAdminBan.expires_at.is_(None)
            | (RoomAdminBan.expires_at > datetime.now(timezone.utc))
        )
    )):
        raise HTTPException(403, detail="Connection denied")


def enforce_sfu_seat_revocation(
    room_id, user_id, *, db=None, room=None
):
    from .room_sfu_policy import revoke_for_room
    from .room_sfu_control import SFUControlError

    try:
        if db is not None and room is not None:
            from .room_camera_reconcile import (
                camera_entitled, reconcile_media
            )
            from .room_sfu_policy import lifecycle_enabled

            if (
                lifecycle_enabled(room_id)
                and camera_entitled(db, room, user_id)
            ):
                from .room_sfu import load_cluster, route_room

                node = route_room(
                    room_id, load_cluster()
                )

                return reconcile_media(
                    db, room, node, user_id,
                    seated=False,
                    muted=True,
                    mic_enabled=False
                )

        return revoke_for_room(
            str(room_id), str(user_id)
        )
    except (
        SFUControlError,
        ValueError, KeyError, TypeError
    ):
        raise HTTPException(
            503,
            detail="Voice permission update unavailable"
        ) from None


def cleanup_sfu_departure(room_id, user_id):
    """Recheck current membership after the committed departure."""

    import logging

    from .db import SessionLocal
    from .room_sfu_policy import (
        lifecycle_enabled, disconnect_for_room
    )

    if not lifecycle_enabled(room_id):
        return "legacy"

    try:

        with SessionLocal() as session:

            room = session.scalar(
                select(Room).where(
                    Room.id == room_id
                ).with_for_update()
            )

            user = session.get(User, user_id)

            try:
                require_sfu_member(
                    session, room, user
                )
            except HTTPException as exc:

                if exc.status_code not in (403, 404, 410):
                    raise

            else:
                # A valid new membership must not be removed.
                return "membership_preserved"

            result = disconnect_for_room(
                room_id, user_id
            )

            # ROOM_CAMERA_V14F3_DEPARTURE
            from .room_camera_lifecycle import cleanup_departure

            cleanup_departure(
                session, room, user_id
            )

            session.commit()

            return result

    except Exception:

        logging.warning(
            "VOICE_SFU_DEPARTURE_PENDING"
        )

        return "pending"


def register_room_auth(current_user_dependency, join_announcement=None, disconnect_user=None, live_control=None):
    global _room_auth_impl, _room_disconnect_user, _room_live_control
    _room_auth_impl = current_user_dependency
    _room_disconnect_user = disconnect_user
    _room_live_control = live_control
    router.dependencies.clear()
    for route in list(router.routes):
        if getattr(route, "path", None) == "/v1/rooms" and getattr(route, "methods", set()) == {"POST"}: router.routes.remove(route)
    @router.post("", status_code=201)
    def create_room(payload: RoomCreate, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        name = validate_room_name(payload.name)
        # One personal room per user; couple rooms are independent.
        db.scalar(select(User.id).where(
            User.id == user.id
        ).with_for_update())
        existing_owned_room = db.scalar(
            select(Room.id).where(
                Room.owner_id == user.id,
                *personal_room_filter(),
            ).limit(1)
        )
        if existing_owned_room:
            raise HTTPException(status_code=409, detail="Zaten bir odanız var. Her kullanıcı yalnızca 1 oda oluşturabilir.")
        room = Room(id="room_" + uuid4().hex, public_id=generate_room_public_id(db), owner_id=user.id, name=name, is_active=False)
        db.add(room); db.flush()
        db.add(RoomIdRegistry(room_id=room.id, public_id=room.public_id))
        db.add(RoomMember(room_id=room.id, user_id=user.id))
        ensure_seats(db, room); db.commit(); db.refresh(room)
        record("room_id", "room_public_id_created", room_id=room.id, public_id=room.public_id, owner_id=user.id, owner_nickname=user.nickname)
        return room_view(db, room, user)
    @router.get("")
    def list_rooms(db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        # Keşfette aynı kullanıcının eski/test kaynaklı mükerrer sahiplik kayıtlarını tekrar göstermiyoruz.
        # Başka kullanıcıların odaları normal şekilde görünür; moderatörlük sahiplik sayısına dahil değildir.
        rooms = list(db.scalars(select(Room).where(Room.is_active.is_(True)).order_by(Room.created_at.desc())))
        seen_owner: set[str] = set()
        couple_ids = set(db.scalars(
            select(CoupleRoom.room_id)
        ))
        visible = []
        for room in rooms:
            owner_id = str(room.owner_id)
            if (
                owner_id == str(user.id)
                and room.id not in couple_ids
                and not room.id.startswith("couple_")
            ):
                if owner_id in seen_owner:
                    continue
                seen_owner.add(owner_id)
            visible.append(room)
        views = [room_view(db, room, user) for room in visible]
        return [view for view in views if view["member_count"] > 0]
    @router.get("/me/rooms")
    def list_my_rooms(db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        # Eski test/veri kayıtlarında aynı kullanıcıya ait birden fazla sahiplik kalmış olabilir.
        # Kullanıcı arayüzünde yalnızca tek sahip olunan oda gösterilir; moderatör olunan odalar ayrıca listelenir.
        owned_room = db.scalar(select(Room).where(Room.owner_id == user.id, *personal_room_filter()).order_by(Room.created_at.desc()).limit(1))
        moderated_rooms = list(db.scalars(
            select(Room)
            .where(Room.id.in_(select(RoomModerator.room_id).where(RoomModerator.user_id == user.id)), Room.owner_id != user.id)
            .order_by(Room.created_at.desc())
        ))
        shared_rooms=list(db.scalars(select(Room).join(CoupleRoom,CoupleRoom.room_id==Room.id).join(Couple,Couple.id==CoupleRoom.couple_id).where(Couple.active.is_(True),(Couple.male_id==user.id)|(Couple.female_id==user.id))))
        shared_ids={r.id for r in shared_rooms}
        rooms = ([owned_room] if owned_room else []) + shared_rooms + [r for r in moderated_rooms if r.id not in shared_ids]
        result = []
        for room in rooms:
            view = room_view(db, room, user)
            view["role"] = "owner" if view["is_owner"] else "moderator"
            result.append(view)
        return result
    @router.get("/following")
    def list_followed_rooms(db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        rooms = list(db.scalars(select(Room).join(RoomFollow, RoomFollow.room_id == Room.id)
            .where(RoomFollow.user_id == user.id).order_by(RoomFollow.created_at.desc())))
        result = []
        for room in rooms:
            view = room_view(db, room, user)
            view["is_following"] = True
            result.append(view)
        return result
    # ROOM_FIRE_MEMBERSHIP_V121

    @router.get("/{room_id}/membership/status")
    def membership_status(
        room_id: str,
        db: Session = Depends(get_db),
        user: User = Depends(current_user_dependency),
    ):
        if os.getenv("ROOM_FIRE_ENABLED", "").lower() != "true":
            return {"enabled": False}

        room = lookup_room_or_404(db, room_id)
        require_room_access(db, room.id, user.id)

        price = db.get(
            room_fire_models.RoomMembershipSettings,
            room.id,
        )

        member = db.get(
            room_fire_models.RoomPermanentMembership,
            (room.id, user.id),
        )

        following = db.scalar(
            select(RoomFollow.id).where(
                RoomFollow.room_id == room.id,
                RoomFollow.user_id == user.id,
            )
        )

        moderator = db.scalar(
            select(RoomModerator.id).where(
                RoomModerator.room_id == room.id,
                RoomModerator.user_id == user.id,
            )
        )

        owner = room.owner_id == user.id

        return {
            "enabled": True,
            "room_id": room.id,
            "price_lidya": price.price_lidya if price else 0,
            "paid_membership_enabled": (
                os.getenv(
                    "ROOM_MEMBERSHIP_PAID_ENABLED","false"
                ).lower() == "true"
            ),
            "is_permanent_member": bool(member),
            "can_leave": bool(member),
            "is_following": bool(following),
            "can_set_price": owner,
            "can_manage_fire": bool(
                owner or (
                    moderator and is_member(db, room.id, user.id)
                )
            ),
            "can_subscribe": bool(
                following and not member
                and not owner and not moderator
            ),
        }

    @router.get("/{room_id}/membership/members")
    def list_permanent_membership(
        room_id: str, offset: int = 0, limit: int = 50,
        db: Session = Depends(get_db),
        user: User = Depends(current_user_dependency),
    ):
        if os.getenv("ROOM_FIRE_ENABLED", "").lower() != "true":
            raise HTTPException(503, "Uyelik sistemi kapali")
        if offset < 0 or not 1 <= limit <= 100:
            raise HTTPException(422, "Invalid pagination")
        room = lookup_room_or_404(db, room_id)
        require_room_access(db, room.id, user.id)
        reject_ghost(db, user)
        moderator_ids = set(db.scalars(select(RoomModerator.user_id).where(
            RoomModerator.room_id == room.id)))
        if (user.id != room.owner_id and user.id not in moderator_ids
                and not is_member(db, room.id, user.id)):
            raise HTTPException(403, "Once odaya katilmalisiniz")
        if db.scalar(select(RoomBan.id).where(RoomBan.room_id == room.id,
                RoomBan.user_id == user.id).limit(1)):
            raise HTTPException(403, "Oda yasagi mevcut")
        Membership = room_fire_models.RoomPermanentMembership
        blocked_by_me = select(UserBlock.blocked_id).where(UserBlock.blocker_id == user.id)
        blocked_me = select(UserBlock.blocker_id).where(UserBlock.blocked_id == user.id)
        ghosts = select(AdminRole.user_id).where(AdminRole.role == "DA", AdminRole.ghost_mode.is_(True))
        visible = (User.is_active.is_(True), ~User.id.in_(blocked_by_me),
                   ~User.id.in_(blocked_me), ~User.id.in_(ghosts))
        def public_member(person):
            return {"user_id": person.id, "nickname": person.nickname,
                    "avatar": person.avatar, "avatar_asset": person.avatar_asset,
                    "role": "owner" if person.id == room.owner_id else (
                        "moderator" if person.id in moderator_ids else "member")}
        rows = list(db.scalars(select(User).join(Membership, Membership.user_id == User.id)
            .where(Membership.room_id == room.id, *visible)
            .order_by(Membership.joined_at, Membership.user_id)
            .offset(offset).limit(limit + 1)))
        staff = []
        if offset == 0:
            staff = [public_member(p) for p in db.scalars(select(User).where(
                User.id.in_({room.owner_id, *moderator_ids}), *visible).order_by(User.id))]
            staff.sort(key=lambda p: p["role"] != "owner")
        return {"members": [public_member(p) for p in rows[:limit]], "staff": staff,
                "next_offset": offset + limit if len(rows) > limit else None}

    @router.post("/{room_id}/membership/leave")
    def leave_permanent_membership(
        room_id: str, db: Session = Depends(get_db),
        user: User = Depends(current_user_dependency),
    ):
        # Own membership only; allow departure even if banned or sales disabled.
        # Serialize with the existing join/price lock. No balance changes or refund.
        if db.get_bind().dialect.name != "postgresql":
            raise HTTPException(503, "Veritabani hazir degil")
        room = lookup_room_or_404(db, room_id)
        locked = db.scalar(select(Room).where(Room.id == room.id).with_for_update())
        if locked is None:
            raise HTTPException(404, "Oda bulunamadi")
        result = db.execute(delete(room_fire_models.RoomPermanentMembership).where(
            room_fire_models.RoomPermanentMembership.room_id == locked.id,
            room_fire_models.RoomPermanentMembership.user_id == user.id))
        db.commit()
        return {"left": True, "already_left": result.rowcount == 0}

    @router.put("/{room_id}/membership/price")
    def set_membership_price(
        room_id: str,
        payload: RoomMembershipPrice,
        db: Session = Depends(get_db),
        user: User = Depends(current_user_dependency),
    ):
        if os.getenv("ROOM_FIRE_ENABLED", "").lower() != "true":
            raise HTTPException(503, "Oda uyelik sistemi kapali")

        if db.get_bind().dialect.name != "postgresql":
            raise HTTPException(503, "Veritabani hazir degil")

        room = lookup_room_or_404(db, room_id)

        room = db.scalar(
            select(Room).where(
                Room.id == room.id
            ).with_for_update().execution_options(
                populate_existing=True
            )
        )

        if room.owner_id != user.id:
            raise HTTPException(
                403, "Sadece oda sahibi fiyat belirleyebilir"
            )

        reject_ghost(db, user)
        require_room_access(db, room.id, user.id)

        row = db.get(
            room_fire_models.RoomMembershipSettings,
            room.id,
        )

        if row is None:
            row = room_fire_models.RoomMembershipSettings(
                room_id=room.id,
                price_lidya=payload.price_lidya,
            )
            db.add(row)
        else:
            row.price_lidya = payload.price_lidya

        db.commit()

        return {
            "room_id": room.id,
            "price_lidya": row.price_lidya,
        }

    @router.post("/{room_id}/membership/join")
    def join_permanent_membership(
        room_id: str,
        payload: RoomMembershipJoin,
        db: Session = Depends(get_db),
        user: User = Depends(current_user_dependency),
    ):
        if os.getenv("ROOM_FIRE_ENABLED", "").lower() != "true":
            raise HTTPException(503, "Uyelik sistemi kapali")

        if db.get_bind().dialect.name != "postgresql":
            raise HTTPException(503, "Veritabani hazir degil")

        room = lookup_room_or_404(db, room_id)
        room = db.scalar(
            select(Room).where(
                Room.id == room.id
            ).with_for_update().execution_options(
                populate_existing=True
            )
        )

        reject_ghost(db, user)
        require_room_access(db, room.id, user.id)

        if room.owner_id == user.id:
            raise HTTPException(400, "Kendi odaniz")

        if db.scalar(select(RoomModerator.id).where(
            RoomModerator.room_id == room.id,
            RoomModerator.user_id == user.id,
        )):
            raise HTTPException(400, "Oda yoneticisisiniz")

        blocked = db.scalar(select(UserBlock.id).where(
            (
                (UserBlock.blocker_id == room.owner_id)
                & (UserBlock.blocked_id == user.id)
            ) | (
                (UserBlock.blocker_id == user.id)
                & (UserBlock.blocked_id == room.owner_id)
            )
        ).limit(1))

        if blocked:
            raise HTTPException(403, "Uyelik engellendi")

        if db.scalar(select(RoomBan.id).where(
            RoomBan.room_id == room.id,
            RoomBan.user_id == user.id,
        )):
            raise HTTPException(403, "Oda yasagi mevcut")

        now = datetime.now(timezone.utc)

        if db.scalar(select(RoomAdminBan.id).where(
            RoomAdminBan.room_id == room.id,
            RoomAdminBan.active.is_(True),
            (RoomAdminBan.expires_at.is_(None))
            | (RoomAdminBan.expires_at > now),
        ).limit(1)):
            raise HTTPException(403, "Oda yasakli")

        if db.scalar(select(UserBan.id).where(
            UserBan.user_id == user.id,
            UserBan.active.is_(True),
            (UserBan.expires_at.is_(None))
            | (UserBan.expires_at > now),
        ).limit(1)):
            raise HTTPException(403, "Hesap yasakli")

        member = db.get(
            room_fire_models.RoomPermanentMembership,
            (room.id, user.id),
        )

        if member:
            return {
                "joined": True,
                "already_member": True,
                "paid_lidya": member.paid_lidya,
            }

        following = db.scalar(
            select(RoomFollow.id).where(
                RoomFollow.room_id == room.id,
                RoomFollow.user_id == user.id,
            ).with_for_update()
        )

        if not following:
            raise HTTPException(
                403, "Once odayi takip etmelisiniz"
            )

        settings = db.get(
            room_fire_models.RoomMembershipSettings,
            room.id,
        )

        price = settings.price_lidya if settings else 0

        if payload.expected_price != price:
            raise HTTPException(409, "Uyelik fiyati degisti")

        owner_share = price // 2
        system_share = price - owner_share

        if price > 0:
            if os.getenv(
                "ROOM_MEMBERSHIP_PAID_ENABLED","false"
            ).lower() != "true":
                raise HTTPException(
                    503, "Ücretli üyelik henüz aktif değil"
                )

            accounts = {
                account.id: account
                for account in db.scalars(
                    select(User).where(
                        User.id.in_(
                            [user.id, room.owner_id]
                        )
                    ).order_by(User.id)
                    .with_for_update()
                    .execution_options(
                        populate_existing=True
                    )
                )
            }

            buyer = accounts.get(user.id)
            owner_account = accounts.get(room.owner_id)

            if (
                not buyer or not buyer.is_active
                or not owner_account
                or not owner_account.is_active
            ):
                raise HTTPException(403, "Hesap aktif değil")

            if int(buyer.lidya or 0) < price:
                raise HTTPException(402, "Yeterli Lidya yok")

            if (
                int(owner_account.lidya or 0)
                > 9223372036854775807 - owner_share
            ):
                raise HTTPException(409, "Bakiye sınırı")

            db.info.update({
                "lidya_operation": "room_membership_purchase",
                "lidya_actor_id": buyer.id,
                "lidya_reference_id": uuid4().hex,
                "lidya_details": json.dumps({
                    "room_id": room.id,
                    "buyer_id": buyer.id,
                    "owner_id": owner_account.id,
                    "price": price,
                    "owner_share": owner_share,
                    "system_share": system_share,
                }),
            })

            buyer.lidya -= price
            owner_account.lidya += owner_share

        db.add(
            room_fire_models.RoomPermanentMembership(
                room_id=room.id,
                user_id=user.id,
                paid_lidya=price,
            )
        )

        db.commit()

        return {
            "joined": True,
            "already_member": False,
            "paid_lidya": price,
            "owner_share": owner_share,
            "system_share": system_share,
        }

    @router.get("/{room_id}/fire/status")
    def room_fire_status(
        room_id: str,
        db: Session = Depends(get_db),
        user: User = Depends(current_user_dependency),
    ):
        if os.getenv("ROOM_FIRE_ENABLED", "").lower() != "true":
            return {"enabled": False}

        if db.get_bind().dialect.name != "postgresql":
            return {"enabled": False}

        room = lookup_room_or_404(db, room_id)

        require_room_access(db, room.id, user.id)

        if not is_member(db, room.id, user.id):
            raise HTTPException(
                403, "room_presence_required"
            )

        moderator = db.scalar(
            select(RoomModerator.id).where(
                RoomModerator.room_id == room.id,
                RoomModerator.user_id == user.id,
            )
        )

        can_manage = bool(
            room.owner_id == user.id or moderator
        ) and not ghost_active(db, user.id)

        from .room_fire_service import fire_status

        result = fire_status(
            db, room.id, can_manage
        )

        if room_is_locked(room):
            for key in (
                "can_start_followers",
                "can_start_normal",
                "can_start_purple",
            ):
                if key in result:
                    result[key] = False

        return result

    @router.post("/{room_id}/fire/start/{kind}")
    def start_room_fire(
        room_id: str,
        kind: Literal["followers", "normal", "purple"],
        db: Session = Depends(get_db),
        user: User = Depends(current_user_dependency),
    ):
        if os.getenv("ROOM_FIRE_ENABLED", "").lower() != "true":
            raise HTTPException(503, "fire_disabled")

        # Separate activation gate until dispatch is ready.
        from .room_fire_worker import enabled

        if not enabled():
            raise HTTPException(503, "fire_start_disabled")

        if db.get_bind().dialect.name != "postgresql":
            raise HTTPException(503, "database_not_ready")

        room = lookup_room_or_404(db, room_id)

        room = db.scalar(
            select(Room).where(
                Room.id == room.id
            ).with_for_update().execution_options(
                populate_existing=True
            )
        )

        reject_ghost(db, user)
        require_room_access(db, room.id, user.id)
        require_staff(db, room, user)

        if not is_member(db, room.id, user.id):
            raise HTTPException(403, "room_presence_required")

        if room_is_locked(room):
            raise HTTPException(409, "room_locked")

        now = datetime.now(timezone.utc)

        if db.scalar(select(RoomAdminBan.id).where(
            RoomAdminBan.room_id == room.id,
            RoomAdminBan.active.is_(True),
            (RoomAdminBan.expires_at.is_(None))
            | (RoomAdminBan.expires_at > now),
        ).limit(1)):
            raise HTTPException(403, "room_banned")

        if db.scalar(select(UserBan.id).where(
            UserBan.user_id == user.id,
            UserBan.active.is_(True),
            (UserBan.expires_at.is_(None))
            | (UserBan.expires_at > now),
        ).limit(1)):
            raise HTTPException(403, "user_banned")

        from .room_fire_service import start_campaign

        result = start_campaign(db, room, user, kind)
        db.commit()

        return result

    @router.post("/{room_id}/follow", status_code=201)
    def follow_room(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        if room.owner_id == user.id:
            raise HTTPException(status_code=400, detail="Kendi odanızı takip edemezsiniz")
        existing = db.scalar(select(RoomFollow.id).where(RoomFollow.room_id == room.id, RoomFollow.user_id == user.id))
        if existing:
            return {"following": True, "room_id": room.id, "is_following": True}
        db.add(RoomFollow(room_id=room.id, user_id=user.id))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            if not db.scalar(select(RoomFollow.id).where(RoomFollow.room_id == room.id, RoomFollow.user_id == user.id)):
                raise
        return {"following": True, "room_id": room.id, "is_following": True}
    @router.delete("/{room_id}/follow")
    def unfollow_room(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        db.execute(delete(RoomFollow).where(RoomFollow.room_id == room.id, RoomFollow.user_id == user.id))
        db.commit()
        return {"following": False, "room_id": room.id, "is_following": False}
    @router.get("/{room_id}")
    def get_room(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)): return room_view(db, get_room_or_404(db, room_id), user)
    @router.patch("/{room_id}/name")
    def rename_room(room_id: str, payload: RoomNameUpdate, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        require_owner(db, room, user)
        name = validate_room_name(payload.name)
        old_name = room.name
        room.name = name
        db.commit()
        record("room", "room_name_changed", room_id=room.id, public_id=room.public_id, actor_id=user.id, old_name=old_name, new_name=name)
        return room_view(db, room, user)
    @router.post("/{room_id}/join")
    @database_task
    async def join_room(room_id: str, payload: RoomJoinPayload | None = None, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = seat_workflow.lock_room(db,get_room_or_404(db, room_id))
        require_room_access(db,room.id,user.id)
        if room.owner_id != user.id and db.scalar(select(UserBlock.id).where(
            UserBlock.blocker_id == room.owner_id, UserBlock.blocked_id == user.id
        )):
            raise HTTPException(status_code=403, detail="Bu kişi tarafından engellendiniz; odasına katılamazsınız.")
        admin = db.get(AdminRole, user.id)
        admin_mode = bool(admin and admin.role in {"SA", "UA", "FA", "DA"})
        ghost = ghost_active(db, user.id)
        stored = db.get(RoomPassword, room.id) if room_is_locked(room) else None
        if stored and room.owner_id != user.id and not ghost:
            supplied = (payload.password if payload else None) or ""
            if not supplied or hashlib.sha256(supplied.encode()).hexdigest() != stored.password_hash:
                raise HTTPException(status_code=403, detail="Oda kilitli. 4 haneli şifre gerekli.")
        if db.scalar(select(RoomBan.id).where(RoomBan.room_id == room.id, RoomBan.user_id == user.id)): raise HTTPException(status_code=403, detail="Bu odadan atıldınız")
        active_admin_ban = db.scalar(select(RoomAdminBan).where(RoomAdminBan.room_id == room.id, RoomAdminBan.active.is_(True), (RoomAdminBan.expires_at.is_(None)) | (RoomAdminBan.expires_at > datetime.now(timezone.utc))))
        if active_admin_ban and not admin_mode: raise HTTPException(status_code=403, detail="Oda yönetim tarafından yasaklandı")
        active_user_ban = db.scalar(select(UserBan).where(UserBan.user_id == user.id, UserBan.active.is_(True), (UserBan.expires_at.is_(None)) | (UserBan.expires_at > datetime.now(timezone.utc))))
        if active_user_ban and not admin_mode: raise HTTPException(status_code=403, detail="Hesabınız yasaklı")
        if room_is_locked(room) and not stored and room.owner_id != user.id and not ghost: raise HTTPException(status_code=403, detail="Oda kilitli")
        from .room_radio_lifecycle import before_member_join

        before_member_join(
            db, room.id, user.id,
            datetime.now(timezone.utc)
        )

        existing_member = db.scalar(select(RoomMember).where(RoomMember.room_id==room.id,RoomMember.user_id==user.id))
        if not existing_member:
            count = db.scalar(select(func.count(RoomMember.id)).where(RoomMember.room_id == room.id, RoomMember.ghost.is_(False))) or 0
            if count >= LEVELS[room.level]["capacity"] and not ghost: raise HTTPException(status_code=409, detail="Oda dolu")
            db.add(RoomMember(room_id=room.id, user_id=user.id, ghost=ghost))
        else:
            existing_member.ghost=ghost
        couple_house=couple_gifts.room_house(db,room.id)
        if couple_house and not couple_house.active:raise HTTPException(410,'Çift odası kapatıldı.')
        room.is_active = True
        from .shop_expansion import record_event
        record_event(db,user.id,'rooms',room.id)
        if not existing_member and not ghost:
            entry=RoomChatMessage(room_id=room.id,user_id=user.id,text=user.nickname+' adlı kullanıcı odaya katıldı.')
            db.add(entry);db.flush();db.add(seat_workflow.RoomSystemEntry(message_id=entry.id))
            entry_payload={'type':'room_chat','system':True,'id':entry.id,'room_id':room.id,'user_id':user.id,'nickname':'LidyaChat','text':entry.text,'created_at':datetime.now(timezone.utc).isoformat()}
        else:entry_payload=None
        db.commit()
        if entry_payload and join_announcement:await join_announcement(room.id,entry_payload)
        return room_view(db, room, user)
    @router.post("/{room_id}/call-followers")
    def call_followers(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        if not is_member(db, room.id, user.id):
            raise HTTPException(status_code=403, detail="Takipçilerini çağırmak için odada olmalısın")
        now = datetime.now(timezone.utc)
        recent = db.scalar(select(RoomInvitation.id).where(
            RoomInvitation.room_id == room.id,
            RoomInvitation.sender_id == user.id,
            RoomInvitation.created_at > now - timedelta(hours=6),
        ).limit(1))
        if recent:
            raise HTTPException(status_code=429, detail="Takipçilerini yeniden çağırmak için 6 saat bekle")
        follower_ids = db.scalars(select(UserFollow.follower_id).where(
            UserFollow.following_id == user.id
        ).limit(200)).all()
        sent = 0
        for follower_id in follower_ids:
            if follower_id == user.id or is_member(db, room.id, follower_id):
                continue
            blocked = db.scalar(select(UserBlock.id).where(
                ((UserBlock.blocker_id == user.id) & (UserBlock.blocked_id == follower_id)) |
                ((UserBlock.blocker_id == follower_id) & (UserBlock.blocked_id == user.id))
            ).limit(1))
            if blocked:
                continue
            follower = db.get(User, follower_id)
            if not follower or not follower.is_active:
                continue
            db.add(RoomInvitation(
                room_id=room.id, sender_id=user.id, recipient_id=follower_id,
                status="pending", expires_at=now + timedelta(minutes=15)
            ))
            sent += 1
        db.commit()
        return {"sent": sent, "room_id": room.id}

    @router.get("/invites/pending")
    def pending_room_invitations(db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        now = datetime.now(timezone.utc)
        rows = db.scalars(select(RoomInvitation).where(
            RoomInvitation.recipient_id == user.id,
            RoomInvitation.status == "pending",
            RoomInvitation.expires_at > now
        ).order_by(RoomInvitation.created_at.desc()).limit(10)).all()
        result = []
        for invite in rows:
            room = db.get(Room, invite.room_id)
            sender = db.get(User, invite.sender_id)
            fire = db.scalar(
                select(room_fire_models.RoomFireDelivery).where(
                    room_fire_models.RoomFireDelivery.invitation_id
                    == invite.id
                )
            )

            fire_data = {}

            if fire:
                from .room_fire_worker import enabled

                if not enabled():
                    continue

                campaign = db.get(
                    room_fire_models.RoomFireCampaign,
                    fire.campaign_id,
                )

                if (
                    not campaign
                    or campaign.status != "active"
                    or fire.status != "sent"
                    or not user.notifications_enabled
                    or not room
                    or room_is_locked(room)
                ):
                    continue

                fire_data = {
                    "fire_kind": campaign.kind,
                    "fire_audience": fire.audience,
                    "campaign_id": campaign.id,
                }

            if room and sender and sender.is_active:
                result.append({
                    **fire_data,
                    "id": invite.id, "room_id": room.id, "room_name": room.name,
                    "sender_name": sender.nickname, "expires_at": invite.expires_at
                })
        return result

    @router.post("/invites/{invite_id}/accept")
    def accept_room_invitation(invite_id: int, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        from .room_fire_answers import answer_invitation

        fire_result = answer_invitation(
            db, invite_id, user, accept=True
        )

        if fire_result is not None:
            return fire_result

        invite = db.get(RoomInvitation, invite_id)
        if not invite or invite.recipient_id != user.id:
            raise HTTPException(status_code=404, detail="Davet bulunamadı")
        if invite.status != "pending" or invite.expires_at <= datetime.now(timezone.utc):
            raise HTTPException(status_code=409, detail="Davet artık geçerli değil")
        invite.status = "accepted"
        db.commit()
        return {"room_id": invite.room_id}

    @router.post("/invites/{invite_id}/reject")
    def reject_room_invitation(invite_id: int, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        from .room_fire_answers import answer_invitation

        fire_result = answer_invitation(
            db, invite_id, user, accept=False
        )

        if fire_result is not None:
            return fire_result

        invite = db.get(RoomInvitation, invite_id)
        if not invite or invite.recipient_id != user.id:
            raise HTTPException(status_code=404, detail="Davet bulunamadı")
        if invite.status != "pending":
            raise HTTPException(status_code=409, detail="Davet zaten yanıtlandı")
        invite.status = "rejected"
        db.commit()
        return {"rejected": True}

    @router.post("/{room_id}/invite", status_code=201)
    def invite_to_room(room_id: str, payload: RoomInvite, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        require_staff(db, room, user)
        target = db.get(User, payload.user_id)
        if not target: raise HTTPException(status_code=404, detail="Davet edilecek kullanıcı bulunamadı")
        if target.id == user.id: raise HTTPException(status_code=400, detail="Kendinize davet gönderemezsiniz")
        if is_member(db, room.id, target.id): raise HTTPException(status_code=409, detail="Kullanıcı zaten odada")
        db.add(Notification(user_id=target.id, kind="room_invite", title="Oda daveti", body=f"{room.name} odasına davet edildiniz."))
        db.commit()
        return {"invited": True, "room_id": room.id, "user_id": target.id}

    @router.post("/{room_id}/leave")
    def leave_room(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = seat_workflow.lock_room(db,get_room_or_404(db, room_id))
        db.execute(delete(RoomLivePresence).where(RoomLivePresence.room_id == room.id, RoomLivePresence.user_id == user.id)); db.execute(delete(RoomMember).where(RoomMember.room_id == room.id, RoomMember.user_id == user.id)); db.execute(update(RoomSeat).where(RoomSeat.room_id == room.id, RoomSeat.user_id == user.id).values(user_id=None,muted=False))
        remaining = int(db.scalar(select(func.count(RoomMember.id)).where(RoomMember.room_id == room.id, RoomMember.ghost.is_(False))) or 0)
        room.is_active = remaining > 0

        # CINEMA V1L: close shared mode only when empty.
        from .room_cinema_mode import close_empty_room_mode

        close_empty_room_mode(
            db, room.id, remaining
        )

        # STAGE V1: empty room cleanup.
        from .room_stage_mode import (
            close_empty_room_mode as close_stage_mode
        )

        close_stage_mode(db, room.id, remaining)

        # ROOM_RADIO_V1: empty room cleanup.
        from .room_radio_lifecycle import on_departure as radio_departure

        radio_departure(db, room.id, user.id, remaining)

        # ROOM_CHARISMA_V106_EXPLICIT_LEAVE
        from . import room_charisma_flags
        from . import room_charisma_service

        if room_charisma_flags.enabled(db):
            room_charisma_service.on_departure(
                db,
                room.id,
                user.id,
                room_empty=remaining == 0,
            )


        # ROOM_FIRE_V120: transactional departure cleanup.
        if (
            os.getenv("ROOM_FIRE_ENABLED", "").lower() == "true"
            and db.get_bind().dialect.name == "postgresql"
        ):
            from .room_fire_worker import close_campaign

            Campaign = room_fire_models.RoomFireCampaign

            query = select(Campaign).where(
                Campaign.room_id == room.id,
                Campaign.status == "active",
            )

            if remaining > 0:
                query = query.where(
                    Campaign.actor_id == user.id
                )

            campaigns = db.scalars(
                query.order_by(Campaign.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            ).all()

            now = datetime.now(timezone.utc)

            for campaign in campaigns:
                if close_campaign(db, campaign, now):
                    campaign.close_reason = (
                        "actor_left"
                        if campaign.actor_id == user.id
                        else "room_empty"
                    )

        canonical_room_id = str(room.id)
        departing_user_id = str(user.id)

        db.commit()

        result = {
            "left": True,
            "is_active": room.is_active
        }

        cleanup = cleanup_sfu_departure(
            canonical_room_id,
            departing_user_id
        )

        if cleanup != "legacy":
            result["sfu_cleanup"] = cleanup

        return result
    @router.post("/{room_id}/seats/{seat_number}/join")
    def join_seat(room_id: str, seat_number: int, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        return seat_workflow.sit(db,room,user,seat_number)
    @router.delete("/{room_id}/seats/leave")
    def leave_seat(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = seat_workflow.lock_room(db,get_room_or_404(db, room_id))
        enforce_sfu_seat_revocation(
            room.id, user.id,
            db=db, room=room
        )
        db.query(RoomSeat).filter(RoomSeat.room_id == room.id, RoomSeat.user_id == user.id).update({"user_id": None, "muted": False}, synchronize_session=False)
        for track in db.scalars(select(RoomMusic).where(RoomMusic.room_id == room.id, RoomMusic.user_id == user.id, RoomMusic.is_playing.is_(True))):
            if track.started_at:
                track.position_seconds += max(0, int((datetime.now(timezone.utc) - track.started_at).total_seconds()))
            track.is_playing = False
            track.started_at = None
        db.commit()
        return {"left_seat": True}
    @router.patch("/{room_id}/theme")
    def set_theme(room_id: str, payload: RoomThemeUpdate, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        require_owner(db, room, user)
        theme = payload.theme.strip().lower()
        if theme not in {"normal", "vip"}:
            raise HTTPException(status_code=422, detail="Geçersiz oda teması")
        room.theme = theme
        db.commit()
        return {"theme": room.theme}

    @router.patch("/{room_id}/seats")
    def set_seat_count(room_id: str, payload: RoomSeatCountUpdate, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = seat_workflow.lock_room(db,get_room_or_404(db, room_id))
        require_staff(db, room, user)
        target = int(payload.seat_count)
        allowed = LEVELS[room.level]["seats"]
        if target not in (12, 16) or target > allowed:
            raise HTTPException(status_code=422, detail=f"Seviye {room.level} için en fazla {allowed} koltuk kullanılır")
        occupied = db.scalar(
            select(func.count(RoomSeat.id)).where(
                RoomSeat.room_id == room.id,
                RoomSeat.seat_number > target,
                RoomSeat.user_id.is_not(None)
            )
        ) or 0
        if occupied:
            raise HTTPException(status_code=409, detail="Kullanılan koltukları kapatamazsınız")
        db.query(RoomSeat).filter(
            RoomSeat.room_id == room.id,
            RoomSeat.seat_number > target
        ).delete(synchronize_session=False)
        for number in range(1, target + 1):
            if not db.scalar(select(RoomSeat.id).where(RoomSeat.room_id == room.id, RoomSeat.seat_number == number)):
                db.add(RoomSeat(room_id=room.id, seat_number=number))
        room.seat_count = target
        room.seat_layout_version = 3
        db.commit()
        return {"seat_count": target}

    @router.patch("/{room_id}/chat")
    def set_chat(room_id: str, payload: RoomChatUpdate, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id); require_staff(db, room, user); room.chat_enabled = payload.enabled; db.commit(); return {"chat_enabled": room.chat_enabled}
    @router.get("/{room_id}/password/current")
    def get_current_room_password(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        require_staff(db, room, user)
        row = db.get(RoomPassword, room.id)
        if not row:
            return {"password": None}

        # Oda PIN'i tam olarak 4 rakamdır (0000-9999).
        # Veritabanında yalnız SHA-256 özeti tutulmaya devam eder.
        for number in range(10000):
            candidate = f"{number:04d}"
            if hashlib.sha256(candidate.encode()).hexdigest() == row.password_hash:
                return {"password": candidate}

        raise HTTPException(status_code=409, detail="Kayıtlı oda şifresi okunamadı")

    @router.put("/{room_id}/password")
    def set_room_password(room_id: str, payload: RoomPasswordUpdate, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id); require_staff(db, room, user)
        row = db.get(RoomPassword, room.id)
        hashed = hashlib.sha256(payload.password.encode()).hexdigest()
        if row:
            row.password_hash = hashed
        else:
            db.add(RoomPassword(room_id=room.id, password_hash=hashed))
        room.locked = True; room.lock_expires_at = datetime.now(timezone.utc) + timedelta(days=3650)
        db.commit()
        return {"locked": True, "password_set": True}

    @router.delete("/{room_id}/password")
    def clear_room_password(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id); require_staff(db, room, user)
        db.query(RoomPassword).filter(RoomPassword.room_id == room.id).delete(synchronize_session=False)
        room.locked = False; room.lock_expires_at = None; db.commit()
        return {"locked": False, "password_set": False}

    @router.get("/{room_id}/wallpaper")
    def get_room_wallpaper(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        if not is_member(db, room.id, user.id) and room.owner_id != user.id:
            raise HTTPException(status_code=403, detail="Odaya katılmalısınız")
        view = room_view(db, room, user)
        from .shop_expansion import RoomAppearanceLease
        return {"asset_key": view["wallpaper_owned_asset"], "asset_path": view["wallpaper_owned_asset_path"], "applied": view["wallpaper_applied"], "paid_until": view["wallpaper_expires_at"], "is_owner": room.owner_id == user.id,
                "rentals": {row.asset_key:row.paid_until for row in db.scalars(select(RoomAppearanceLease).where(RoomAppearanceLease.room_id==room.id))}, "default_asset": default_wallpaper(db.get(User, room.owner_id)), "prices": {1: 1, 7: 5, 30: 18}, "owner_vip_level": int(getattr(db.get(VipStatus, room.owner_id), "level", 0) or 0), "items": [{**item,"unlocked":relationship_rewards.owns_wallpaper(db,user.id,item["asset"])} if item["tier"]=="relationship" else item for item in wallpaper_catalog("male" if user.gender == "male" else "female")]}

    @router.post("/{room_id}/wallpaper")
    def buy_room_wallpaper(room_id: str, payload: RoomWallpaperUpdate, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        require_owner(db, room, user)
        item = find_wallpaper(payload.asset_key)
        if item and item.get("gender") not in (None, "male" if user.gender == "male" else "female"):
            raise HTTPException(403, "Bu duvar kağıdı profilinin cinsiyetine uygun değil.")
        if not item:
            raise HTTPException(status_code=404, detail="Duvar kağıdı bulunamadı")
        if item["tier"] == "vip":
            vip = db.get(VipStatus, user.id)
            if int(vip.level if vip else 0) < int(item["vip_level"]):
                raise HTTPException(status_code=403, detail=f"Oda duvar kağıdı için VIP {item['vip_level']} gerekli")
        relationship_reward=item['tier']=='relationship'
        if relationship_reward and not relationship_rewards.owns_wallpaper(db,user.id,item['asset']):
            raise HTTPException(403,'Önce ilişki duvar kağıdını koleksiyonunuzdan uygulayın.')
        vip_reward = item['tier'] in ('vip','relationship') or item.get('free',False)
        price = 0 if vip_reward else int(item["price"]) * {1: 1, 7: 5, 30: 18}[payload.days]
        locked_user = db.scalar(select(User).where(User.id == user.id).with_for_update().execution_options(populate_existing=True))
        if not locked_user or int(locked_user.lidya or 0) < price:
            raise HTTPException(status_code=400, detail=f"Bu süre için {price:,} Lidya gerekli")
        now = datetime.now(timezone.utc)
        from .shop_expansion import RoomAppearanceLease,utc
        row = db.get(RoomWallpaper, room.id)
        lease=db.get(RoomAppearanceLease,(room.id,payload.asset_key))
        locked_user.lidya -= price
        row_expiry = row.paid_until if row and row.paid_until.tzinfo else (row.paid_until.replace(tzinfo=timezone.utc) if row else None)
        expires_from = row_expiry if row and row.asset_key == payload.asset_key and row_expiry and row_expiry > now else now
        if lease and utc(lease.paid_until)>now:expires_from=utc(lease.paid_until)
        paid_until = now + timedelta(days=36500) if vip_reward else expires_from + timedelta(days=payload.days)
        if item.get('room_only'):
            if lease:lease.paid_until=paid_until
            else:db.add(RoomAppearanceLease(room_id=room.id,asset_key=payload.asset_key,paid_until=paid_until))
        if row:
            row.asset_key = payload.asset_key
            row.paid_until = paid_until
        else:
            db.add(RoomWallpaper(room_id=room.id, asset_key=payload.asset_key, paid_until=paid_until))
        state = db.get(RoomWallpaperState, room.id)
        if state:
            state.applied = True
        else:
            db.add(RoomWallpaperState(room_id=room.id, applied=True))
        db.commit()
        return {"ok": True, "asset_key": payload.asset_key, "asset_path": item["asset"], "paid_until": None if vip_reward else paid_until, "spent": price, "days": 0 if vip_reward else payload.days}

    @router.post("/{room_id}/wallpaper/apply")
    def apply_room_wallpaper(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency), payload: dict | None = Body(default=None)):
        room = get_room_or_404(db, room_id)
        require_owner(db, room, user)
        row = db.get(RoomWallpaper, room.id)
        if isinstance(payload,dict) and payload.get('asset_key'):
            from .shop_expansion import RoomAppearanceLease,utc
            key=payload['asset_key']
            if not isinstance(key,str) or len(key)>255:raise HTTPException(422,'Geçersiz duvar kâğıdı.')
            lease=db.get(RoomAppearanceLease,(room.id,key));item=find_wallpaper(key)
            if not lease or not item or not item.get('room_only') or utc(lease.paid_until)<=datetime.now(timezone.utc):raise HTTPException(403,'Bu odada aktif kiralamanız bulunmuyor.')
            if row:row.asset_key=key;row.paid_until=lease.paid_until
            else:row=RoomWallpaper(room_id=room.id,asset_key=key,paid_until=lease.paid_until);db.add(row)
        expiry = row.paid_until if row and row.paid_until.tzinfo else (row.paid_until.replace(tzinfo=timezone.utc) if row else None)
        item = find_wallpaper(row.asset_key) if row else None
        vip = db.get(VipStatus, user.id) if item and item["tier"] == "vip" else None
        vip_available = bool(item and item.get('free')) or bool(vip and int(vip.level or 0) >= int(item['vip_level'])) or bool(item and item['tier']=='relationship' and relationship_rewards.owns_wallpaper(db,user.id,item['asset']))
        if item and item['tier']=='relationship' and not vip_available:raise HTTPException(403,'Aktif ilişki ödülü gerekli.')
        if not row or not item or (not vip_available and (not expiry or expiry <= datetime.now(timezone.utc))):
            raise HTTPException(status_code=400, detail="Uygulanabilir süreli oda duvar kâğıdı yok")
        state = db.get(RoomWallpaperState, room.id)
        if state:
            state.applied = True
        else:
            db.add(RoomWallpaperState(room_id=room.id, applied=True))
        db.commit()
        return {"applied": True, "asset_key": row.asset_key, "asset_path": item["asset"], "paid_until": None if vip_available else row.paid_until}

    @router.delete("/{room_id}/wallpaper")
    def reset_room_wallpaper(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        require_owner(db, room, user)
        state = db.get(RoomWallpaperState, room.id)
        if not state:
            state = RoomWallpaperState(room_id=room.id, applied=False)
            db.add(state)
        else:
            state.applied = False
        db.commit()
        return {"applied": False, "asset_key": None}

    @router.post("/{room_id}/reports", status_code=201)
    def report_room(room_id: str, payload: RoomReportInput,
        db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        if not is_member(db, room.id, user.id):
            raise HTTPException(status_code=403, detail="Odaya katılmalısınız")
        reason = payload.reason.strip()
        if not reason:
            raise HTTPException(status_code=400, detail="Şikâyet nedenini yazın")
        attachments = SupportCreate._attachments(payload.attachments)
        ticket = SupportTicket(
            user_id=user.id, category="room",
            subject=f"Oda şikâyeti: {room.name} (ID: {room.public_id})"[:120],
            message=reason, attachments_json=json.dumps(attachments),
        )
        db.add(ticket); db.commit(); db.refresh(ticket)
        record("support", "room_report_created", ticket_id=ticket.id,
               room_id=room.id, room_public_id=room.public_id, reporter_id=user.id)
        return {"id": ticket.id, "status": ticket.status}

    @router.get("/{room_id}/moderators")
    def list_moderators(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        require_staff(db, room, user)
        owner = db.get(User, room.owner_id)
        rows = [{"user_id": room.owner_id, "nickname": owner.nickname if owner else room.owner_id, "role": "owner"}]
        for moderator_id in db.scalars(select(RoomModerator.user_id).where(RoomModerator.room_id == room.id).order_by(RoomModerator.user_id)):
            moderator = db.get(User, moderator_id)
            rows.append({"user_id": moderator_id, "nickname": moderator.nickname if moderator else moderator_id, "role": "moderator"})
        return rows

    @router.get("/{room_id}/members")
    def list_members(room_id: str, online_only: bool = False, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        if not is_member(db, room.id, user.id):
            raise HTTPException(status_code=403, detail="Önce odaya katılmalısınız")
        moderator_ids = set(db.scalars(select(RoomModerator.user_id).where(RoomModerator.room_id == room.id)))
        seats = {seat.user_id: seat.seat_number for seat in db.scalars(
            select(RoomSeat).where(RoomSeat.room_id == room.id)) if seat.user_id}
        from .nobility_room_priority import (
            members_nobility, order_room_members,
        )

        now = datetime.now(timezone.utc)
        result = []

        query = select(RoomMember).where(
            RoomMember.room_id == room.id,
            RoomMember.ghost.is_(False),
        )

        if online_only:
            cutoff = now - timedelta(seconds=48)

            live_ids = select(RoomLivePresence.user_id).where(
                RoomLivePresence.room_id == room.id,
                RoomLivePresence.last_seen_at >= cutoff,
            )

            blocked_by_me = select(UserBlock.blocked_id).where(
                UserBlock.blocker_id == user.id,
            )

            blocked_me = select(UserBlock.blocker_id).where(
                UserBlock.blocked_id == user.id,
            )

            query = query.where(
                RoomMember.user_id.in_(live_ids),
                ~RoomMember.user_id.in_(blocked_by_me),
                ~RoomMember.user_id.in_(blocked_me),
            )

        for member in db.scalars(query.order_by(
            RoomMember.joined_at, RoomMember.user_id
        )):
            person = db.get(User, member.user_id)

            if online_only:
                if not person or not person.is_active:
                    continue
                if ghost_active(db, member.user_id):
                    continue
                if not is_member(db, room.id, member.user_id):
                    continue
                if db.scalar(select(RoomBan.id).where(
                    RoomBan.room_id == room.id,
                    RoomBan.user_id == member.user_id,
                )):
                    continue

            if person:
                result.append({
                    "user_id": member.user_id,
                    "nickname": person.nickname,
                    "avatar": person.avatar,
                    "avatar_asset": person.avatar_asset,
                    "role": "owner" if member.user_id == room.owner_id else (
                        "moderator" if member.user_id in moderator_ids else "user"),
                    "seat_number": seats.get(member.user_id),
                    **{},
                })

        if not online_only:
            return result

        appearances = members_nobility(
            db,
            [row["user_id"] for row in result],
            now,
        )

        for row in result:
            row["nobility"] = appearances.get(
                row["user_id"],
                {"rank": 0, "privileges": []},
            )

        return order_room_members(result)
    @router.post("/{room_id}/moderators")
    def add_moderator(room_id: str, payload: ModeratorUpdate, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id); require_owner(db, room, user)
        if payload.user_id == room.owner_id: raise HTTPException(status_code=400, detail="Oda sahibi moderatör olarak eklenemez")
        if not db.get(User, payload.user_id): raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")
        if db.scalar(select(RoomBan.id).where(RoomBan.room_id == room.id, RoomBan.user_id == payload.user_id)): raise HTTPException(status_code=409, detail="Atılmış kullanıcı moderatör olamaz")
        current = db.scalar(select(func.count(RoomModerator.id)).where(RoomModerator.room_id == room.id)) or 0
        if current >= LEVELS[room.level]["moderators"]: raise HTTPException(status_code=409, detail="Bu oda seviyesindeki moderatör sınırına ulaşıldı")
        if not db.scalar(select(RoomModerator.id).where(RoomModerator.room_id == room.id, RoomModerator.user_id == payload.user_id)): db.add(RoomModerator(room_id=room.id, user_id=payload.user_id)); db.commit()
        return room_view(db, room, user)
    @router.delete("/{room_id}/moderators/{moderator_id}")
    def remove_moderator(room_id: str, moderator_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = seat_workflow.lock_room(db, get_room_or_404(db, room_id)); require_owner(db, room, user); db.execute(delete(RoomModerator).where(RoomModerator.room_id == room.id, RoomModerator.user_id == moderator_id)); db.commit(); return {"removed": True}
    @router.post("/{room_id}/bans")
    async def add_ban(room_id: str, payload: BanUpdate, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = seat_workflow.lock_room(db, get_room_or_404(db, room_id)); require_staff(db, room, user)
        require_manageable_guest(db, room, user, payload.user_id)

        from .nobility_policy import has_privilege

        if (
            user.id != room.owner_id
            and has_privilege(
                db,
                payload.user_id,
                "kick_protection",
            )
        ):
            raise HTTPException(
                status_code=403,
                detail="Bu kullanıcı Asalet atılma korumasına sahip."
            )

        if not db.get(User, payload.user_id): raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")
        if not db.scalar(select(RoomBan.id).where(RoomBan.room_id == room.id, RoomBan.user_id == payload.user_id)):
            db.add(RoomBan(room_id=room.id, user_id=payload.user_id, banned_by=user.id)); db.execute(delete(RoomMember).where(RoomMember.room_id == room.id, RoomMember.user_id == payload.user_id)); db.execute(delete(RoomSeat).where(RoomSeat.room_id == room.id, RoomSeat.user_id == payload.user_id)); db.execute(delete(RoomModerator).where(RoomModerator.room_id == room.id, RoomModerator.user_id == payload.user_id)); db.execute(delete(RoomChatMute).where(RoomChatMute.room_id == room.id, RoomChatMute.user_id == payload.user_id))

            from .room_radio_lifecycle import after_member_removal
            after_member_removal(
                db, room.id, payload.user_id
            )

            from . import room_charisma_flags
            from . import room_charisma_service

            if room_charisma_flags.enabled(db):
                room_charisma_service.on_departure(
                    db, room.id, payload.user_id
                )

            db.commit()
        import asyncio

        canonical_room_id = str(room.id)
        target_id = str(payload.user_id)

        # Release the transaction before independent cleanup.
        db.commit()

        cleanup = await asyncio.to_thread(
            cleanup_sfu_departure,
            canonical_room_id,
            target_id
        )

        if _room_disconnect_user:
            await _room_disconnect_user(str(payload.user_id), str(room.id))
        result = {"banned": True}

        if cleanup != "legacy":
            result["sfu_cleanup"] = cleanup

        return result
    @router.get("/{room_id}/super-kick/status")
    def nobility_super_kick_status(
        room_id: str,
        db: Session = Depends(get_db),
        user: User = Depends(current_user_dependency),
    ):
        from .nobility_policy import has_privilege
        from .nobility_super_kick import (
            DAILY_LIMIT,
            LOCAL_TIMEZONE,
        )
        from .nobility_super_kick_models import (
            NobilitySuperKickQuota,
        )

        room = get_room_or_404(db, room_id)

        if not is_member(db, room.id, user.id):
            raise HTTPException(403, "Önce odaya katılmalısınız.")

        at = datetime.now(timezone.utc)
        day = at.astimezone(LOCAL_TIMEZONE).date()

        allowed = (
            db.get_bind().dialect.name == "postgresql"
            and not ghost_active(db, user.id)
            and has_privilege(db, user.id, "super_kick", at)
        )

        remaining = 0

        if allowed:
            quota = db.get(
                NobilitySuperKickQuota,
                (user.id, day),
                populate_existing=True,
            )

            remaining = max(
                0,
                DAILY_LIMIT - (quota.used if quota else 0)
            )

        return {
            "ok": True,
            "allowed": allowed,
            "remaining": remaining,
            "daily_limit": DAILY_LIMIT,
            "day": day.isoformat(),
        }

    @router.post("/{room_id}/super-kick")
    @database_task
    async def nobility_super_kick(
        room_id: str,
        payload: dict = Body(...),
        db: Session = Depends(get_db),
        user: User = Depends(current_user_dependency),
    ):
        from uuid import UUID
        from .nobility_policy import has_privilege
        from .nobility_super_kick import (
            reserve_super_kick,
            LOCAL_TIMEZONE,
        )
        from .nobility_super_kick_models import (
            NobilitySuperKickEvent,
        )

        if db.get_bind().dialect.name != "postgresql":
            raise HTTPException(503, "İşlem kullanılamıyor.")

        if set(payload) != {"user_id", "request_id"}:
            raise HTTPException(422, "Geçersiz istek.")

        target_id = payload["user_id"]
        request_id = payload["request_id"]

        if (
            type(target_id) is not str
            or not target_id
            or len(target_id) > 64
            or type(request_id) is not str
        ):
            raise HTTPException(422, "Geçersiz istek.")

        try:
            parsed = UUID(request_id)
            if parsed.version != 4 or str(parsed) != request_id:
                raise ValueError()
        except (ValueError, TypeError):
            raise HTTPException(422, "Geçersiz işlem kimliği.")

        room = get_room_or_404(db, room_id)

        try:
            room = seat_workflow.lock_room(db, room)

            actor = db.scalar(
                select(User)
                .where(User.id == user.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )

            if not actor or not actor.is_active:
                raise HTTPException(403, "Hesap kullanılamıyor.")

            previous = db.get(
                NobilitySuperKickEvent,
                (actor.id, request_id),
            )

            if previous:
                if (
                    previous.room_id != room.id
                    or previous.target_id != target_id
                ):
                    raise HTTPException(409, "İşlem kimliği çakışması.")

                result = {
                    "ok": True,
                    "duplicate": True,
                    "remaining": previous.remaining,
                    "day": previous.day.isoformat(),
                }
                db.commit()
                return result

            reject_ghost(db, actor, "Süper atma")

            if not is_member(db, room.id, actor.id):
                raise HTTPException(403, "Önce odaya katılmalısınız.")

            at = datetime.now(timezone.utc)

            if not has_privilege(db, actor.id, "super_kick", at):
                raise HTTPException(403, "Kral Asaleti gerekli.")

            if target_id in (actor.id, room.owner_id):
                raise HTTPException(403, "Bu kullanıcı atılamaz.")

            house = couple_gifts.room_house(db, room.id)

            if house and house.active and target_id in (
                house.male_id, house.female_id
            ):
                raise HTTPException(403, "Oda sahibi atılamaz.")

            if db.get(AdminRole, target_id):
                raise HTTPException(403, "Yetkili kullanıcı atılamaz.")

            if db.scalar(
                select(RoomModerator.id).where(
                    RoomModerator.room_id == room.id,
                    RoomModerator.user_id == target_id,
                )
            ):
                raise HTTPException(403, "Moderatör atılamaz.")

            member = db.scalar(
                select(RoomMember).where(
                    RoomMember.room_id == room.id,
                    RoomMember.user_id == target_id,
                    RoomMember.ghost.is_(False),
                ).with_for_update()
            )

            if not member or not is_member(db, room.id, target_id):
                raise HTTPException(409, "Kullanıcı odada değil.")

            remaining = reserve_super_kick(db, actor.id, at)

            if remaining is None:
                raise HTTPException(409, "Günlük süper atma hakkınız doldu.")

            db.execute(
                delete(RoomLivePresence).where(
                    RoomLivePresence.room_id == room.id,
                    RoomLivePresence.user_id == target_id,
                )
            )

            db.delete(member)

            db.execute(
                update(RoomSeat).where(
                    RoomSeat.room_id == room.id,
                    RoomSeat.user_id == target_id,
                ).values(user_id=None, muted=False)
            )

            day = at.astimezone(LOCAL_TIMEZONE).date()

            db.add(NobilitySuperKickEvent(
                user_id=actor.id,
                request_id=request_id,
                room_id=room.id,
                target_id=target_id,
                day=day,
                remaining=remaining,
            ))

            from .room_radio_lifecycle import after_member_removal
            after_member_removal(
                db, room.id, target_id
            )

            from . import room_charisma_flags
            from . import room_charisma_service

            charisma_enabled = room_charisma_flags.enabled(db)

            if charisma_enabled:
                room_charisma_service.on_departure(
                    db, room.id, target_id
                )

            canonical_room_id = str(room.id)

            db.commit()

        except Exception:
            db.rollback()
            raise

        if charisma_enabled:
            from .room_charisma_events import notify
            await notify(canonical_room_id)

        import asyncio

        cleanup = await asyncio.to_thread(
            cleanup_sfu_departure,
            canonical_room_id,
            target_id
        )

        try:
            if _room_disconnect_user is None:
                raise RuntimeError("Room disconnect unavailable")

            await _room_disconnect_user(
                target_id,
                canonical_room_id,
                super_kick=True,
            )
        except Exception:
            import logging
            logging.exception("Super kick socket delivery failed")

        return {
            "ok": True,
            "duplicate": False,
            **(
                {"sfu_cleanup": cleanup}
                if cleanup != "legacy"
                else {}
            ),
            "remaining": remaining,
            "day": day.isoformat(),
        }

    @router.get("/{room_id}/bans")
    def list_bans(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id); require_staff(db, room, user)
        rows = list(db.scalars(select(RoomBan).where(RoomBan.room_id == room.id).order_by(RoomBan.id.desc())))
        result = []
        for ban in rows:
            banned_user = db.get(User, ban.user_id)
            result.append({"user_id": ban.user_id, "display_name": getattr(banned_user, "nickname", None) or ban.user_id, "banned_by": ban.banned_by})
        return result
    @router.delete("/{room_id}/bans/{banned_user_id}")
    def remove_ban(room_id: str, banned_user_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id); require_staff(db, room, user); db.execute(delete(RoomBan).where(RoomBan.room_id == room.id, RoomBan.user_id == banned_user_id)); db.commit(); return {"removed": True}
    @router.get("/{room_id}/chat-mutes")
    def list_chat_mutes(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id); require_staff(db, room, user)
        result = []
        for row in db.scalars(select(RoomChatMute).where(
            RoomChatMute.room_id == room.id).order_by(RoomChatMute.created_at.desc())):
            target = db.get(User, row.user_id)
            result.append({"user_id": row.user_id, "nickname": target.nickname if target else row.user_id})
        return result

    @router.post("/{room_id}/chat-mutes/{target_id}")
    def mute_room_chat(room_id: str, target_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id); require_staff(db, room, user)
        require_manageable_guest(db, room, user, target_id)
        if not is_member(db, room.id, target_id):
            raise HTTPException(status_code=404, detail="Kullanıcı odada değil")
        if not db.scalar(select(RoomChatMute.id).where(
            RoomChatMute.room_id == room.id, RoomChatMute.user_id == target_id)):
            db.add(RoomChatMute(room_id=room.id, user_id=target_id, muted_by=user.id))
            db.commit()
        return {"muted": True}

    @router.delete("/{room_id}/chat-mutes/{target_id}")
    def unmute_room_chat(room_id: str, target_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id); require_staff(db, room, user)
        require_manageable_guest(db, room, user, target_id)
        db.execute(delete(RoomChatMute).where(
            RoomChatMute.room_id == room.id, RoomChatMute.user_id == target_id))
        db.commit()
        return {"muted": False}

    @router.post("/{room_id}/seats/{seat_number}/lock")
    def lock_seat(room_id: str, seat_number: int, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = seat_workflow.lock_room(db,get_room_or_404(db, room_id)); require_staff(db, room, user)
        if seat_number < 1 or seat_number > room.seat_count: raise HTTPException(status_code=400, detail="Geçersiz koltuk")
        seat = db.scalar(select(RoomSeat).where(RoomSeat.room_id == room.id, RoomSeat.seat_number == seat_number))
        if not seat: raise HTTPException(status_code=404, detail="Koltuk bulunamadı")
        if seat.user_id: raise HTTPException(status_code=409, detail="Yalnızca boş koltuk kilitlenebilir")
        seat.locked = True; seat.muted = False; db.commit(); return {"locked": True}
    @router.delete("/{room_id}/seats/{seat_number}/lock")
    def unlock_seat(room_id: str, seat_number: int, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = seat_workflow.lock_room(db,get_room_or_404(db, room_id)); require_staff(db, room, user); seat = db.scalar(select(RoomSeat).where(RoomSeat.room_id == room.id, RoomSeat.seat_number == seat_number))
        if not seat: raise HTTPException(status_code=404, detail="Koltuk bulunamadı")
        seat.locked = False; db.commit(); return {"locked": False}
    @router.post("/{room_id}/seats/{seat_number}/mute")
    async def mute_seat(room_id: str, seat_number: int, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = seat_workflow.lock_room(db, get_room_or_404(db, room_id)); require_staff(db, room, user); seat = db.scalar(select(RoomSeat).where(RoomSeat.room_id == room.id, RoomSeat.seat_number == seat_number))
        if not seat: raise HTTPException(status_code=404, detail="Koltuk bulunamadı")
        if not seat.user_id: raise HTTPException(status_code=409, detail="Koltukta kullanıcı yok")
        require_manageable_guest(db, room, user, seat.user_id)
        import asyncio

        from .room_camera_reconcile import (
            camera_entitled, reconcile_permissions
        )
        from .room_sfu_policy import lifecycle_enabled

        if (
            lifecycle_enabled(room.id)
            and camera_entitled(db, room, seat.user_id)
        ):
            from .room_sfu import load_cluster, route_room

            await asyncio.to_thread(
                reconcile_permissions,
                route_room(room.id, load_cluster()),
                str(room.id), str(seat.user_id),
                microphone_allowed=False,
                camera_allowed=True
            )
        else:
            await asyncio.to_thread(
                enforce_sfu_seat_revocation,
                str(room.id), str(seat.user_id)
            )

        playing = list(db.scalars(select(RoomMusic).where(RoomMusic.room_id == room.id, RoomMusic.user_id == seat.user_id, RoomMusic.is_playing.is_(True))))
        for track in playing:
            if track.started_at:
                track.position_seconds += max(0, int((datetime.now(timezone.utc) - track.started_at).total_seconds()))
            track.is_playing = False
            track.started_at = None
        target_user_id = str(seat.user_id)
        seat.muted = True
        db.commit()
        if _room_live_control:
            await _room_live_control(str(room.id), target_user_id, {
                "type": "room_seat_muted",
                "room_id": str(room.id),
                "seat_number": seat_number,
                "muted": True,
            })
        return {"muted": True}
    @router.delete("/{room_id}/seats/{seat_number}/mute")
    async def unmute_seat(room_id: str, seat_number: int, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = seat_workflow.lock_room(db, get_room_or_404(db, room_id)); require_staff(db, room, user); seat = db.scalar(select(RoomSeat).where(RoomSeat.room_id == room.id, RoomSeat.seat_number == seat_number))
        if not seat: raise HTTPException(status_code=404, detail="Koltuk bulunamadı")
        if seat.user_id: require_manageable_guest(db, room, user, seat.user_id)
        target_user_id = str(seat.user_id) if seat.user_id else None
        seat.muted = False
        db.commit()
        if target_user_id and _room_live_control:
            await _room_live_control(str(room.id), target_user_id, {
                "type": "room_seat_muted",
                "room_id": str(room.id),
                "seat_number": seat_number,
                "muted": False,
            })
        return {"muted": False}
    @router.post("/{room_id}/lock")
    def lock_room(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room=get_room_or_404(db,room_id);require_staff(db,room,user)
        raise HTTPException(422,'Odayı kilitlemek için yeni 4 haneli şifre belirleyin.')
    @router.delete("/{room_id}/lock")
    def unlock_room(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room=get_room_or_404(db,room_id);require_staff(db,room,user)
        db.query(RoomPassword).filter(RoomPassword.room_id==room.id).delete(synchronize_session=False)
        room.locked=False;room.lock_expires_at=None;db.commit();return {'locked':False,'password_set':False}
    @router.post("/sfu-ingress-check")
    def sfu_ingress_check(
        payload: dict = Body(...),
        guard: str | None = Header(
            default=None,
            alias="X-Lidya-Voice-Guard"
        ),
        db: Session = Depends(get_db)
    ):
        from .room_sfu_ingress import (
            guard_authorized,
            validate_listener_ingress,
            IngressDenied
        )
        from .moderation import active_ban
        from . import ban_workflow, support_workflow

        if not guard_authorized(guard):
            raise HTTPException(404, detail="Unavailable")

        try:
            room_id, user_id = validate_listener_ingress(
                payload.get("shard"),
                payload.get("token")
            )
        except IngressDenied:
            raise HTTPException(
                403, detail="Connection denied"
            ) from None

        require_sfu_reconciliation(
            db, room_id
        )

        room = db.get(Room, room_id)
        user = db.get(User, user_id)

        require_sfu_member(db, room, user)

        return Response(
            status_code=204,
            headers={"Cache-Control": "no-store, private"}
        )

    @router.post("/{room_id}/sfu-admission")
    def sfu_admission(
        room_id: str,
        db: Session = Depends(get_db),
        user: User = Depends(current_user_dependency)
    ):
        from .room_sfu import (
            pilot_allowed, load_cluster,
            route_room, listener_token,
            TOKEN_TTL
        )

        if os.getenv("LIDYA_VOICE_PILOT_ENABLED") != "true":
            raise HTTPException(404, detail="Unavailable")

        room = lookup_room_or_404(db, room_id)

        if not pilot_allowed(room.id, user.id):
            raise HTTPException(404, detail="Unavailable")

        require_sfu_reconciliation(
            db, room.id
        )

        require_sfu_member(db, room, user)

        try:
            node = route_room(room.id, load_cluster())

            payload = {
                "provider": "livekit",
                "url": node.url,
                "token": listener_token(
                    node, room.id, user.id
                ),
                "expires_in": TOKEN_TTL,
                "can_publish": False
            }

        except (ValueError, KeyError, TypeError):
            raise HTTPException(
                503, detail="Voice service unavailable"
            ) from None

        return Response(
            content=json.dumps(payload),
            media_type="application/json",
            headers={
                "Cache-Control": "no-store, private",
                "Pragma": "no-cache"
            }
        )

    @router.post("/{room_id}/sfu-microphone")
    def sfu_microphone(
        room_id: str,
        payload: SFUMicrophoneRequest,
        db: Session = Depends(get_db),
        user: User = Depends(current_user_dependency)
    ):
        from .room_sfu import load_cluster, route_room
        from .room_sfu_control import SFUControlError
        from .room_sfu_policy import (
            control_enabled,
            request_microphone,
            MicrophoneDenied
        )

        if os.getenv(
            "LIDYA_VOICE_MIC_CONTROL_ENABLED"
        ) != "true":
            raise HTTPException(404, detail="Unavailable")

        room = get_room_or_404(db, room_id)

        if not control_enabled(room.id, user.id):
            raise HTTPException(404, detail="Unavailable")

        room = seat_workflow.lock_room(db, room)

        user = db.get(
            User, user.id, populate_existing=True
        )

        require_sfu_reconciliation(
            db, room.id
        )

        require_sfu_member(db, room, user)

        seat = db.scalar(
            select(RoomSeat).where(
                RoomSeat.room_id == room.id,
                RoomSeat.user_id == user.id
            ).with_for_update().execution_options(
                populate_existing=True
            )
        )

        try:

            node = route_room(
                room.id, load_cluster()
            )

            from .room_camera_publish import change_microphone

            result = change_microphone(
                db,
                room,
                user,
                node,
                payload.enabled,
                seated=bool(
                    seat and not seat.locked
                ),
                muted=bool(
                    seat is None or seat.muted
                )
            )

        except MicrophoneDenied:
            raise HTTPException(
                403, detail="Microphone denied"
            ) from None

        except (
            SFUControlError,
            ValueError, KeyError, TypeError
        ):
            raise HTTPException(
                503, detail="Voice service unavailable"
            ) from None

        return Response(
            content=json.dumps(result),
            media_type="application/json",
            headers={
                "Cache-Control": "no-store, private"
            }
        )

    @router.get("/{room_id}/rtc-config")
    def rtc_config(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        if not is_member(db, room.id, user.id):
            raise HTTPException(status_code=403, detail="Odaya katılmalısınız")
        if db.scalar(select(RoomBan.id).where(RoomBan.room_id == room.id, RoomBan.user_id == user.id)):
            raise HTTPException(status_code=403, detail="Odaya erişiminiz yok")
        def seat_status():
            seat = db.scalar(select(RoomSeat).where(
                RoomSeat.room_id == room.id, RoomSeat.user_id == user.id
            ))
            return {
                "seat_number": seat.seat_number if seat else None,
                "muted": bool(seat.muted) if seat else False,
            }

        from .room_sfu_mode import voice_provider, SFU
        from .room_sfu import pilot_allowed

        provider = voice_provider(room.id)

        if provider == SFU:

            if not pilot_allowed(room.id, user.id):
                raise HTTPException(
                    403, detail="Voice access denied"
                )

            require_sfu_reconciliation(db, room.id)
            require_sfu_member(db, room, user)

            return {
                "voice_provider": provider,
                "ice_servers": [],
                **seat_status()
            }

        raw = os.getenv("ERIS_WEBRTC_ICE_SERVERS_JSON", "").strip()
        if raw:
            try: value = json.loads(raw)
            except json.JSONDecodeError: raise HTTPException(status_code=500, detail="WebRTC ICE yapılandırması geçersiz")
            if not isinstance(value, list) or not all(isinstance(item, dict) for item in value):
                raise HTTPException(status_code=500, detail="WebRTC ICE yapılandırması geçersiz")
            return {"voice_provider": provider, "ice_servers": value, **seat_status()}
        from .config import settings
        servers = [{"urls": ["stun:stun.l.google.com:19302"]}]
        turn_url = settings.rtc_turn_url or os.getenv("ERISCHAT_TURN_URL", "")
        turn_user = settings.rtc_turn_username or os.getenv("ERISCHAT_TURN_USERNAME", "")
        turn_password = settings.rtc_turn_credential or os.getenv("ERISCHAT_TURN_PASSWORD", "")
        if turn_url and turn_user and turn_password:
            servers.append({"urls":[turn_url],"username":turn_user,"credential":turn_password})
        return {"voice_provider": provider, "ice_servers": servers, **seat_status()}

    @router.post("/{room_id}/rtc-signals")
    def send_rtc_signal(room_id: str, payload: RTCSignal, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        require_legacy_voice(room.id)
        if not is_member(db, room.id, user.id):
            raise HTTPException(status_code=403, detail="Odaya katılmalısınız")
        if payload.target_id == user.id:
            raise HTTPException(status_code=400, detail="Sinyal hedefi gönderen kullanıcı olamaz")
        if not is_member(db, room.id, payload.target_id):
            raise HTTPException(status_code=404, detail="Sinyal hedefi odada değil")
        queue = _prune_rtc_signals(room.id)
        queue.append({"id": uuid4().hex, "ts": time.monotonic(), "sender_id": user.id, "target_id": payload.target_id, "type": payload.type, "payload": payload.payload})
        return {"queued": True}

    @router.get("/{room_id}/rtc-signals")
    def receive_rtc_signals(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        require_legacy_voice(room.id)
        if not is_member(db, room.id, user.id):
            raise HTTPException(status_code=403, detail="Odaya katılmalısınız")
        queue = _prune_rtc_signals(room.id)
        messages = [x for x in queue if x["target_id"] == user.id]
        if messages:
            ids = {x["id"] for x in messages}
            queue_copy = [x for x in queue if x["id"] not in ids]
            queue.clear()
            queue.extend(queue_copy)
        return [{"id":x["id"], "sender_id":x["sender_id"], "type":x["type"], "payload":x["payload"]} for x in messages]
    @router.post("/{room_id}/gifts")
    @database_task
    async def send_gift(room_id: str, payload: GiftSend, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        reject_ghost(db,user,"Hediye göndermek")
        if not is_member(db, room.id, user.id): raise HTTPException(status_code=403, detail="Odaya katılmalısınız")
        if payload.target == "mic":
            recipient_ids = set(db.scalars(select(RoomSeat.user_id).where(RoomSeat.room_id == room.id, RoomSeat.user_id.is_not(None))))
        elif payload.target == "room":
            recipient_ids = set(db.scalars(select(RoomMember.user_id).where(RoomMember.room_id == room.id, RoomMember.ghost.is_(False))))
        else:
            if not payload.recipient_id: raise HTTPException(status_code=400, detail="Alıcı seçmelisiniz")
            recipient_ids = {payload.recipient_id}
        prepaid = payload.bag_request_id is not None
        # PK V1.8B: explicit support may address a departed contestant, never an arbitrary offline user.
        from . import room_pk_api, room_pk_service, room_pk_support
        from . import room_charisma_flags
        from . import room_charisma_service
        from . import room_versus_flags
        from . import room_versus_credit

        scoped_pk = payload.pk_battle_id is not None
        if scoped_pk != (payload.pk_request_id is not None):
            raise HTTPException(422, 'pk_support_identity_required')
        house=couple_gifts.room_house(db,room.id)
        pk_enabled = room_pk_api.enabled(db) and not house
        charisma_enabled = room_charisma_flags.enabled(db) and not house
        if pk_enabled or charisma_enabled:
            room_pk_service.lock_for_gift(db, room.id)
        versus_enabled = (
            room_versus_flags.enabled(db) and not house
        )

        # Shared battle lock before wallet locks.
        if versus_enabled:
            room_versus_credit.lock_for_gift(
                db, room.id
            )

        if scoped_pk:
            if not pk_enabled or not room.is_active or payload.target != 'user' or len(recipient_ids) != 1:
                raise HTTPException(409, 'pk_support_unavailable')
            if prepaid and payload.bag_request_id != payload.pk_request_id:
                raise HTTPException(422, 'pk_support_identity_required')
            from .room_rain_live import member as live_member
            live_member(db, room.id, user)
            recipient = next(iter(recipient_ids))
            target_user = db.get(User, recipient)
            if target_user is None or not target_user.is_active:
                raise HTTPException(403, 'pk_support_target_unavailable')
            reject_ghost(db, target_user, 'Hediye almak')
            require_room_access(db, room.id, recipient)
            if db.scalar(select(RoomAdminBan.id).where(RoomAdminBan.room_id == room.id, RoomAdminBan.active.is_(True), (RoomAdminBan.expires_at.is_(None)) | (RoomAdminBan.expires_at > datetime.now(timezone.utc))).limit(1)):
                raise HTTPException(403, 'pk_room_banned')
            if db.scalar(select(RoomBan.id).where(RoomBan.room_id == room.id, RoomBan.user_id.in_([user.id, recipient])).limit(1)):
                raise HTTPException(403, 'pk_support_target_unavailable')
            if db.scalar(select(RoomMember.id).where(RoomMember.room_id == room.id, RoomMember.user_id == recipient, RoomMember.ghost.is_(True)).limit(1)):
                raise HTTPException(403, 'pk_support_target_unavailable')
            if db.scalar(select(UserBlock.id).where(
                ((UserBlock.blocker_id == user.id) & (UserBlock.blocked_id == recipient)) |
                ((UserBlock.blocker_id == recipient) & (UserBlock.blocked_id == user.id)) |
                ((UserBlock.blocker_id == room.owner_id) & (UserBlock.blocked_id == recipient))
            ).limit(1)):
                raise HTTPException(403, 'pk_support_target_unavailable')
        if prepaid:
            from .gift_bag_api import authorize_prepaid, take_prepaid, finish_prepaid
            from .room_rain_live import member as rain_member
            if payload.target != 'user' or len(recipient_ids) != 1:
                raise HTTPException(400, 'Çantadan yalnızca tek kişiye gönderilebilir.')
            recipient = next(iter(recipient_ids))
            authorize_prepaid(db, user, recipient)
            rain_member(db, room.id, user)
            if not scoped_pk:
                rain_member(db, room.id, db.get(User, recipient))
        recipient_ids.discard(None)
        active_ids = set(db.scalars(select(RoomMember.user_id).where(RoomMember.room_id == room.id)))
        if not recipient_ids or (not scoped_pk and not recipient_ids.issubset(active_ids)):
            raise HTTPException(status_code=400, detail="Aktif alıcı bulunamadı")
        require_feature(db, user.id, recipient_ids)
        unit_price = GIFT_CATALOG.get(payload.gift_key)
        if unit_price is None: raise HTTPException(status_code=400, detail="Geçersiz hediye")
        couple_targets={house.male_id,house.female_id} if house and house.active else set()
        if couple_targets.intersection(recipient_ids):
            if prepaid:
                raise HTTPException(409, 'Ortak çift hediyesi için çanta kullanılamaz; stok korundu.')
            if recipient_ids-couple_targets:
                raise HTTPException(400,'Çift odasında ortak hediye için partnerlerden birini seçiniz.')
            from .relationship_routes import lock_users
            if user.id in couple_targets:raise HTTPException(403,'Kendi çiftinize hediye gönderemezsiniz.')
            lock_users(db,[user.id,house.male_id,house.female_id])
            house=db.scalar(select(type(house)).where(type(house).id==house.id).with_for_update().execution_options(populate_existing=True))
            if not house.active:raise HTTPException(409,'İlişki sona ermiş.')
            row,_=couple_gifts.process_gift(db,house,user,payload.gift_key,payload.quantity,uuid4().hex,room.id)
            db.commit();await couple_gifts.broadcast_gift(db,row,user)
            return {'gift_key':payload.gift_key,'quantity':payload.quantity,'total_price':row.gross,'recipient_count':2,'recipient_amount':row.each_amount,'percent':row.percent,'couple_id':house.id}
        per_person = unit_price * payload.quantity
        total = per_person * len(recipient_ids)
        # Balance check and subtraction happen in one transaction, before any gifts are created.
        from .relationship_routes import lock_users
        lock_users(db, [user.id, *recipient_ids])
        pk_request = None
        payout_at = None
        pk_battle = None
        if scoped_pk:
            try:
                sig = room_pk_support.signature(room.id, payload.pk_battle_id, recipient,
                    payload.gift_key, payload.quantity, payload.bag_request_id)
                pk_request, previous = room_pk_support.reserve(db, user.id, payload.pk_request_id, sig)
                if previous is not None:
                    db.commit()
                    return previous
                payout_at, pk_battle = room_pk_service.gift_window(db, room.id)
                room_pk_support.validate_window(pk_battle, payload.pk_battle_id, room.id, recipient, payout_at)
            except room_pk_service.PKError as exc:
                db.rollback()
                raise HTTPException(409, str(exc)) from exc
        if prepaid:
            authorize_prepaid(db, user, recipient)
            op, previous = take_prepaid(db, uid=user.id, recipient=recipient, request_id=payload.bag_request_id,
                scope='room:'+room.id+(':pk:'+payload.pk_battle_id if scoped_pk else ''), key=payload.gift_key, price=unit_price, quantity=payload.quantity)
            if previous is not None:
                # No new event/credit on a committed bag replay.
                if pk_request is not None:
                    room_pk_support.complete(pk_request, previous)
                db.commit()
                return previous
        else:
            charged = db.execute(update(User).where(User.id == user.id, User.lidya >= total).values(lidya=User.lidya - total))
            if charged.rowcount != 1:
                db.rollback(); raise HTTPException(status_code=400, detail="Yeterli Lidya yok")
        from .gift_payout import recipient_gift_payout
        if not scoped_pk:
            payout_at = datetime.now(timezone.utc)
            if pk_enabled:
                payout_at, pk_battle = room_pk_service.gift_window(db, room.id)
        payouts = {
            recipient_id: (0 if room_pk_support.self_support(pk_battle, user.id, recipient_id)
                           else recipient_gift_payout(db, recipient_id, per_person, at=payout_at))
            for recipient_id in sorted(recipient_ids)
        }
        for recipient_id in sorted(recipient_ids):
            db.execute(update(User).where(User.id == recipient_id).values(lidya=User.lidya + payouts[recipient_id]))
        from .vip_spending import record_spend
        if not prepaid:
            record_spend(db,user.id,total,"room_gift")
        # Bir gönderim, bir animasyon kimliği.
        # Birden fazla alıcıya yayınlanan yüzükler aynı kimliği taşır.
        ring_delivery_id = (
            uuid4().hex
            if payload.gift_key.partition("-")[0] in RING_GIFT_PRICES
            else None
        )
        events=[]
        for recipient_id in sorted(recipient_ids):
            event = RoomGiftEvent(room_id=room.id, sender_id=user.id, recipient_id=recipient_id,
                gift_key=payload.gift_key, unit_price=unit_price, quantity=payload.quantity,
                total_price=per_person, recipient_percent=0 if room_pk_support.self_support(pk_battle, user.id, recipient_id) else GIFT_RECIPIENT_PERCENT,
                recipient_amount=payouts[recipient_id])
            if pk_enabled or charisma_enabled:
                event.created_at = payout_at
            elif versus_enabled:
                event.created_at = payout_at
            db.add(event); events.append(event)
            db.add(Notification(user_id=recipient_id, kind="gift", title="Yeni hediye",
                body=f"{user.nickname} size {payload.gift_key} ({per_person} 🪙 ×{payload.quantity}) gönderdi; {payouts[recipient_id]} 🪙 kazandınız."))
        response = {"gift_key":payload.gift_key,"quantity":payload.quantity,"unit_price":unit_price,
            "total_price":total,"recipient_count":len(recipient_ids),"recipient_amount":payouts[next(iter(recipient_ids))] if len(recipient_ids)==1 else None,
            **gift_presentation(unit_price)}
        if prepaid:
            finish_prepaid(db, op, response)
        if pk_battle is not None:
            db.flush()
            for event in events:
                room_pk_service.credit_room_gift(db, room.id, event.id, transaction_at=payout_at)
        # ROOM_CHARISMA_V105_CANONICAL_CREDIT
        if charisma_enabled:
            db.flush()
            for event in events:
                room_charisma_service.credit_room_gift(
                    db,
                    room.id,
                    event.id,
                    transaction_at=payout_at,
                )
        # ROOM_VERSUS_V106_CANONICAL_CREDIT
        versus_changed = set()

        if versus_enabled:
            db.flush()

            for event in events:
                credit = room_versus_credit.credit_room_gift(
                    db, room.id, event.id
                )

                if credit:
                    versus_changed.update((
                        credit["left_room_id"],
                        credit["right_room_id"],
                    ))

        if pk_request is not None:
            room_pk_support.complete(pk_request, response)
        db.commit(); refresh_level(db, room)

        if versus_changed:
            from .room_versus_events import notify_rooms
            await notify_rooms(*versus_changed)

        from .main import _broadcast_room_chat, _broadcast_global_gift_announcement
        presentation = gift_presentation(unit_price)
        recipients = {r.id:r.nickname for r in db.scalars(select(User).where(User.id.in_(recipient_ids)))}
        from .nobility_banner_service import announce_gift
        if events:
            await announce_gift(
                db, user.id, room.id,
                "gift:" + str(events[0].id),
                gift_details={
                    "key": events[0].gift_key,
                    "name": gift_visual(
                        events[0].gift_key
                    )["name"],
                    "image_url": gift_visual(
                        events[0].gift_key
                    )["image_url"],
                    "quantity": events[0].quantity,
                    "event_ids": [
                        str(event.id) for event in events
                    ],
                },
            )
        from .vip_privileges import gift_style
        for event in events:
            room_payload = {"type":"room_gift","id":event.id,"room_id":room.id,
                "sender_id":user.id,"recipient_id":event.recipient_id,"target":payload.target,
                "vip_benefits": gift_style(db,user.id),
                **({"ring_delivery_id": ring_delivery_id}
                   if ring_delivery_id else {}),
                "sender_nickname":user.nickname,"recipient_nickname":recipients.get(event.recipient_id,"Kullanıcı"),
                "gift_key":event.gift_key,"quantity":event.quantity,"total_price":event.total_price,
                "recipient_amount":event.recipient_amount,"created_at":event.created_at.isoformat() if event.created_at else None,
                **presentation, **gift_visual(event.gift_key), "id":event.id}
            await _broadcast_room_chat(room.id, room_payload)
            if presentation["global_announcement"]:
                await _broadcast_global_gift_announcement({**room_payload,"room_name":room.name,"room_public_id":room.public_id})
        return response
    @router.get("/{room_id}/gift-catalog")
    def gift_catalog(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        if not is_member(db, room.id, user.id): raise HTTPException(status_code=403, detail="Odaya katılmalısınız")
        return [{"gift_key": key, "unit_price": price, **gift_presentation(price), **gift_visual(key)} for key, price in GIFT_CATALOG.items()]
    @router.get("/{room_id}/gift-events")
    def gift_events(room_id: str, limit: int = 50, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        if not is_member(db, room.id, user.id): raise HTTPException(status_code=403, detail="Odaya katılmalısınız")
        limit = max(1, min(limit, 100)); rows = list(db.scalars(select(RoomGiftEvent).where(RoomGiftEvent.room_id == room.id).order_by(RoomGiftEvent.created_at.desc()).limit(limit))); rows.reverse()
        return [{"id":row.id,"sender_id":row.sender_id,"recipient_id":row.recipient_id,"gift_key":row.gift_key,"unit_price":row.unit_price,"quantity":row.quantity,"total_price":row.total_price,"recipient_percent":row.recipient_percent,"recipient_amount":row.recipient_amount,"created_at":row.created_at,**gift_presentation(row.unit_price), **gift_visual(row.gift_key), "id": row.id} for row in rows]
    @router.get("/{room_id}/gift-leaderboard")
    def gift_leaderboard(room_id: str, period: Literal["daily", "weekly", "monthly", "season"] = "season", db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        if not is_member(db, room.id, user.id): raise HTTPException(status_code=403, detail="Odaya katılmalısınız")
        now = datetime.now(ZoneInfo("Europe/Istanbul"))
        start = None
        if period == "daily": start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        elif period == "weekly": start = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
        elif period == "monthly": start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        house=couple_gifts.room_house(db,room.id)
        if house and house.active:
            from .relationship_models import CoupleGift
            total=func.sum(CoupleGift.gross).label('total')
            query=select(User.id,User.nickname,User.avatar,User.avatar_asset,total).join(CoupleGift,CoupleGift.sender_id==User.id).where(CoupleGift.couple_id==house.id)
            if start is not None:query=query.where(CoupleGift.created_at>=start.astimezone(timezone.utc))
            rows=db.execute(query.group_by(User.id,User.nickname,User.avatar,User.avatar_asset).order_by(total.desc(),User.id).limit(50)).all()
            return [{'rank':i,'user_id':uid,'nickname':nickname,'avatar':avatar,'avatar_asset':asset,'total_lidya':int(value or 0)} for i,(uid,nickname,avatar,asset,value) in enumerate(rows,1)]
        total = func.sum(RoomGiftEvent.total_price).label("total")
        query = select(User.id, User.nickname, User.avatar, User.avatar_asset, total).join(RoomGiftEvent, RoomGiftEvent.sender_id == User.id).where(RoomGiftEvent.room_id == room.id)
        if start is not None: query = query.where(RoomGiftEvent.created_at >= start.astimezone(timezone.utc))
        rows = db.execute(query.group_by(User.id, User.nickname, User.avatar, User.avatar_asset).order_by(total.desc(), User.id).limit(50)).all()
        return [{"rank":i,"user_id":uid,"nickname":nickname,"avatar":avatar,"avatar_asset":asset,"total_lidya":int(amount or 0)} for i,(uid,nickname,avatar,asset,amount) in enumerate(rows,1)]
    @router.get("/music-access/status")
    def music_access_status(db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        return {"active": True, "expires_at": None, "price": 0}

    @router.post("/music-access/activate")
    def activate_music_access(db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        # Legacy clients may still call this endpoint; music is free now.
        return {"active": True, "expires_at": None, "spent": 0}

    @router.post("/{room_id}/music")
    @database_task
    async def add_music(room_id: str, file: UploadFile = File(...), title: str = Form(""), db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        seated = db.scalar(select(RoomSeat.id).where(
            RoomSeat.room_id == room.id,
            RoomSeat.user_id == user.id
        ))
        if not is_member(db, room.id, user.id) and not seated:
            raise HTTPException(
                status_code=403,
                detail="Odaya katılmalı veya bir koltuğa oturmalısınız"
            )
        now = datetime.now(timezone.utc)
        access_expiry = now + timedelta(days=36500)

        # Only bounded audio is retained; never fetch user-supplied URLs on the server.
        data = await file.read(8 * 1024 * 1024 + 1)
        await file.close()
        if len(data) > 8 * 1024 * 1024 or len(data) < 32:
            raise HTTPException(status_code=413, detail="Müzik 8 MB sınırını aşamaz")
        mime = None
        probe = data[:65536]

        if data.startswith(b"ID3"):
            mime = "audio/mpeg"
        else:
            # ID3 etiketi olmayan MP3'lerde iki ardışık MPEG audio
            # frame'i doğrula; rastgele FF baytlarını MP3 sayma.
            bitrates = {
                3: {
                    1: [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320],
                    2: [0,32,48,56,64,80,96,112,128,160,192,224,256,320,384],
                    3: [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320],
                },
                2: {
                    1: [0,32,48,56,64,80,96,112,128,144,160,176,192,224,256],
                    2: [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160],
                    3: [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160],
                },
            }
            rates = {
                3: [44100,48000,32000],
                2: [22050,24000,16000],
                0: [11025,12000,8000],
            }

            def mp3_frame_length(buf, pos):
                if pos + 4 > len(buf) or buf[pos] != 0xff or (buf[pos+1] & 0xe0) != 0xe0:
                    return 0
                version_bits=(buf[pos+1] >> 3) & 3
                layer_bits=(buf[pos+1] >> 1) & 3
                bitrate_index=(buf[pos+2] >> 4) & 15
                rate_index=(buf[pos+2] >> 2) & 3
                padding=(buf[pos+2] >> 1) & 1
                if version_bits == 1 or layer_bits == 0 or bitrate_index in (0,15) or rate_index == 3:
                    return 0
                version=3 if version_bits == 3 else 2
                layer=4-layer_bits
                bitrate=bitrates[version][layer][bitrate_index] * 1000
                rate=rates[version_bits][rate_index]
                if layer == 1:
                    return ((12 * bitrate // rate) + padding) * 4
                coefficient=144 if version_bits == 3 or layer != 3 else 72
                return coefficient * bitrate // rate + padding

            mp3_found=False
            for pos in range(max(0, len(probe)-4)):
                frame_len=mp3_frame_length(probe,pos)
                if frame_len and mp3_frame_length(probe,pos+frame_len):
                    mp3_found=True
                    break
            if mp3_found:
                mime="audio/mpeg"
            elif data.startswith(b"OggS"):
                mime="audio/ogg"
            elif data.startswith(b"fLaC"):
                mime="audio/flac"
            elif data.startswith(b"RIFF") and data[8:12] == b"WAVE":
                mime="audio/wav"
            elif len(data) >= 12 and data[4:8] == b"ftyp":
                mime="audio/mp4"

        if not mime:
            raise HTTPException(status_code=415, detail="MP3, M4A, OGG, FLAC veya WAV müzik seçin")
        track_title = (title.strip() or file.filename or "Müzik")[:128]
        # Aynı kullanıcının paralel isteklerinde hem slot hem Lidya bakiyesi atomik korunmalı.
        locked_user = db.scalar(select(User).where(User.id == user.id).with_for_update().execution_options(populate_existing=True))
        if not locked_user:
            raise HTTPException(status_code=401, detail="Kullanıcı bulunamadı")
        used_slots = set(db.scalars(select(RoomMusic.slot).where(RoomMusic.room_id == room.id, RoomMusic.user_id == locked_user.id)))
        slot = next((number for number in range(1, 11) if number not in used_slots), None)
        if slot is None or len(used_slots) >= 10: raise HTTPException(status_code=409, detail="En fazla 10 müzik ekleyebilirsiniz")
        music = RoomMusic(room_id=room.id, user_id=locked_user.id, slot=slot, title=track_title, source_url="", audio_bytes=data, audio_mime=mime, paid_until=access_expiry)
        db.add(music)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(status_code=409, detail="Müzik kuyruğu isteği eşzamanlı olarak işlendi; tekrar deneyin")
        db.refresh(music)
        return {"id":music.id,"slot":music.slot,"title":music.title,"audio_url":f"/rooms/{room.id}/music/{music.id}/audio","paid_until":music.paid_until}
    @router.get("/{room_id}/music/{music_id}/audio")
    def music_audio(room_id: str, music_id: int, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        if not is_member(db, room.id, user.id): raise HTTPException(status_code=403, detail="Odaya katılmalısınız")
        music = db.scalar(select(RoomMusic).where(RoomMusic.id == music_id, RoomMusic.room_id == room.id))
        if not music or not music.audio_bytes: raise HTTPException(status_code=404, detail="Müzik dosyası bulunamadı")
        return Response(content=music.audio_bytes, media_type=music.audio_mime or "application/octet-stream", headers={"Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff"})
    @router.delete("/{room_id}/music/{music_id}")
    def delete_music(room_id: str, music_id: int, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id); music = db.scalar(select(RoomMusic).where(RoomMusic.id == music_id, RoomMusic.room_id == room.id))
        if not music: raise HTTPException(status_code=404, detail="Müzik bulunamadı")
        if music.user_id != user.id:
            require_staff(db, room, user)
        db.delete(music); db.commit(); return {"deleted":True}
    @router.post("/{room_id}/music/{music_id}/playback")
    def update_music_playback(room_id: str, music_id: int, payload: MusicPlaybackUpdate, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        if not is_member(db, room.id, user.id):
            raise HTTPException(status_code=403, detail="Odaya katılmalısınız")
        seat = db.scalar(select(RoomSeat).where(RoomSeat.room_id == room.id, RoomSeat.user_id == user.id))
        if payload.playback_action in {"play", "seek"} and (not seat or seat.muted):
            raise HTTPException(status_code=403, detail="Müzik oynatmak için susturulmamış bir koltuğa oturun")
        music = db.scalar(select(RoomMusic).where(RoomMusic.id == music_id, RoomMusic.room_id == room.id))
        if not music:
            raise HTTPException(status_code=404, detail="Müzik bulunamadı")
        if not music.audio_bytes:
            raise HTTPException(status_code=409, detail="Eski URL kaydını telefondan yeniden yükleyin")
        if music.user_id != user.id:
            require_staff(db, room, user)
        action = payload.playback_action
        if action not in {"play", "pause", "stop", "seek"}:
            raise HTTPException(status_code=400, detail="Geçersiz müzik oynatma işlemi")
        now = datetime.now(timezone.utc)
        if action == "seek":
            music.position_seconds = payload.position_seconds
            if music.is_playing:
                music.started_at = now
        elif action == "play":
            # A room has a single canonical active track. Pause any other
            # currently playing queue item before starting this one.
            active_rows = db.scalars(
                select(RoomMusic).where(
                    RoomMusic.room_id == room.id,
                    RoomMusic.id != music.id,
                    RoomMusic.is_playing.is_(True),
                ).with_for_update()
            ).all()
            for active in active_rows:
                if active.started_at:
                    active.position_seconds += max(0, int((now - active.started_at).total_seconds()))
                active.is_playing = False
                active.started_at = None
                active.updated_at = now
            music.position_seconds = payload.position_seconds
            music.is_playing = True
            music.started_at = now
        elif action == "pause":
            if music.is_playing and music.started_at:
                music.position_seconds += max(0, int((now - music.started_at).total_seconds()))
            music.is_playing = False
            music.started_at = None
        else:
            music.is_playing = False
            music.position_seconds = 0
            music.started_at = None
        music.updated_at = now
        db.commit()
        db.refresh(music)
        return {"id": music.id, "slot": music.slot, "title": music.title, "source_url": music.source_url,
                "position_seconds": music.position_seconds, "is_playing": music.is_playing,
                "started_at": music.started_at, "updated_at": music.updated_at}

    @router.get("/{room_id}/music")
    def list_music(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user_dependency)):
        room = get_room_or_404(db, room_id)
        if not is_member(db, room.id, user.id): raise HTTPException(status_code=403, detail="Odaya katılmalısınız")
        rows = list(db.execute(select(RoomMusic, RoomMusic.audio_bytes.is_not(None)).where(RoomMusic.room_id == room.id).order_by(RoomMusic.slot)))
        seated = set(db.scalars(select(RoomSeat.user_id).where(RoomSeat.room_id == room.id, RoomSeat.muted.is_(False), RoomSeat.user_id.is_not(None))))
        return [{"id":m.id,"user_id":m.user_id,"slot":m.slot,"title":m.title,"audio_url":f"/rooms/{room.id}/music/{m.id}/audio" if has_audio else None,"needs_reupload":not bool(has_audio),"paid_until":m.paid_until,"is_playing":m.is_playing and bool(has_audio) and m.user_id in seated,"position_seconds":m.position_seconds,"started_at":m.started_at} for m, has_audio in rows]



def _welcome_key(db, user, kind):
    from .welcome_appearance import public_key
    return public_key(db, user, kind)
