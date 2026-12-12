from __future__ import annotations
from fastapi import BackgroundTasks

from .runtime_tasks import database_task, live_socket, bind_live_loop

from pathlib import Path
from io import BytesIO
from uuid import uuid4
from datetime import datetime, timedelta, timezone
import asyncio
import logging
import re

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, Response, UploadFile, WebSocket, WebSocketDisconnect
from sqlalchemy import and_, delete, func, or_, select, text, update
from sqlalchemy.exc import IntegrityError, OperationalError, TimeoutError as PoolTimeout
from sqlalchemy.orm import Session
from starlette.middleware.cors import CORSMiddleware
from starlette.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from PIL import Image, ImageFilter
from .social_media import validate_social_video
from . import social_safety_review
from .social_safety_review import check_public_media

from .auth import (
    create_anonymous_user,
    create_or_login_google_user,
    create_or_login_verified_identity,
)
from .cosmetic_routes import router as cosmetic_router
from .config import settings
from .cosmetics import catalog
from . import vip_spending, vip_privileges, vip_membership
from . import room_emoji_access
from .vip_presentation import visible_entry_level, entry_selection, entry_style
from .db import Base, engine, get_db
from . import gift_bag_models
from .models import AuthOTP, AuthIdentity, Conversation, ConversationMember, Message, User, UserCosmetic
from .repositories import ConversationRepository, MessageRepository, UserRepository
from .room_fan_levels import level_for_total
from .personal_fans import gift_totals, fan_leaderboard
from .nobility_ranking import knight_ranking
from .group_models import MessageGroup
from . import chess_routes
from . import message_tools, message_attachments, dm_inbox, message_actions, message_stars, notification_policy, message_polls, message_pins, message_info, message_search
from .message_attachment_models import MessageAttachment
from . import message_captions
from . import group_routes
from . import group_policy
from .staff_visibility import is_staff
from .social_privacy import social_flags, require_social_visible
from .room_models import Room, RoomBan, RoomChatMute, RoomGiftEvent, RoomMember, RoomModerator, RoomMusic, RoomSeat, RoomChatMessage, RoomPassword, RoomLivePresence
from .room_routes import GIFT_CATALOG, GIFT_META, gift_visual, register_room_auth, router as room_router
from .platform_models import (ConversationMute, ConversationReadState, DirectMessageGift, DirectMessageRestriction, DirectMessageUnlock,
    Family, FamilyDonation, FamilyMember, FamilyVisual, FanProfile, GameBet, GameRound, DiscoveryPreference, MessageHidden,
    MessageMedia, PinnedMessage, Report, RoomAnnouncement, UserLocation, UserPrivacy, VipStatus, Notification,
    SocialPost, SocialPostLike, SocialPostComment, SocialPostCommentLike, SocialStory, SocialStoryView, SocialStoryLike, UserBlock, UserFollow, PrivateProfileSetting, PrivateMessageRequest)
from .platform_routes import register_platform_auth, router as platform_router
from . import referral_models
from .referral_routes import install_routes as install_referral_routes, router as referral_router
from . import relationship_routes, ludo_live, okey101_live, uno_live
from .family_routes import register_family_auth, router as family_router
from .support_models import SupportTicket
from .announcement_identity import announcement_payloads
from .admin_models import AdminRole, AdminAuditLog, SupportMessage, SupportAssignment, UserBan, ChatBan, RoomAdminBan, ApplicationGap, SystemAnnouncement
from .moderation import active_ban, require_feature, profile_notice, require_chat_write, chat_ban_detail
from .dm_folders import register_auth as register_dm_folder_auth, router as dm_folder_router, require_unlocked, _folder, _session
from .call_routes import register_auth as register_call_auth, router as call_router
from .support_routes import register_support_auth, router as support_router
from . import paytr_models, paytr_routes
from . import payment_assistance
from . import support_workflow, ban_workflow, purchase_routes, seat_workflow, discovery_live, anonymous_calls, location_calls
from .room_ban_rules import active_room_user_ban, require_room_access
from .suggestion_routes import register_auth as register_suggestion_auth, router as suggestion_router
from .admin_routes import register_admin_auth, router as admin_router
from . import case_routes
from . import emergency_routes
from . import finance_audit
from . import fraud_review
from . import management_workflows, admin_workspace, admin_operations
from .management_readiness import MANAGEMENT_API_VERSION, check_management_ready
from . import role_badges
from . import dealer_routes
from . import admob_reward_routes
from . import social_reward_routes
from . import contact_public
from . import dealer_public_center
from . import nobility_routes
from . import nobility_banner_models
from . import nobility_super_kick_models
from . import nobility_avatar_models
from . import nobility_avatar_routes
from .nobility_bootstrap import initialize_nobility_config
from .system_data import UserIdRegistry, RoomIdRegistry, LidyaLedger
from .system_logs import ensure_log_files, record
from .onboarding_policy import agreement, eligible, grant_cosmetic
from .schemas import ConversationCreate, ConversationOut, MessageCreate, MessageOut, NicknameChange, OnboardingRequest, OTPRequest, OTPVerify, SessionOut, UserCreate, UserOut, UserUpdate
from .services import MessageService
from .performance_queries import message_context, conversation_page
from .performance import install_diagnostics, ensure_query_indexes
from .security_guard import SecurityGuard
from .security_limits import SecurityCounter, enforce_account, enforce_limit
from . import push_sender
from .session import cleanup_expired_sessions, create_session, get_user_from_token, revoke_session
from .otp import create_otp, verify_otp
from .otp_delivery import send_email_otp
from .account_deletion_routes import router as account_deletion_router, bind_auth as bind_account_delete_auth

logger = logging.getLogger("erischat.api")


def migrate_legacy_frames(db: Session) -> None:
    from .appearance_refresh import migrate_retired_looks
    migrate_retired_looks(db)


def migrate_legacy_avatars(db: Session) -> None:
    """Keep existing avatar purchases and equipped looks when retiring old files."""
    prefixes = ("erkekavatar/", "kadınavatar/", "viperkekavatar/", "vipkadınavatar/")
    rows = db.execute(text("SELECT DISTINCT asset_key FROM user_cosmetics WHERE cosmetic_type='avatar' UNION SELECT DISTINCT avatar_asset FROM users WHERE avatar_asset IS NOT NULL")).scalars().all()
    old_keys = [key for key in rows if key and key.startswith(prefixes)]
    if not old_keys:
        return
    avatars = [item for item in catalog() if item["type"] == "avatar"]
    for old in old_keys:
        vip = old.startswith("vip")
        gender = "female" if "kadınavatar/" in old else "male"
        choices = [item["asset_key"] for item in avatars if item["vip"] == vip and item["gender"] == gender]
        if (vip and len(choices) != 12) or (not vip and len(choices) < 48):
            raise RuntimeError("Yeni avatar koleksiyonu eksik; eski avatarlar taşınmadı")
        digits = re.findall(r"\d+", old.rsplit("/", 1)[-1])
        index = min(max(int(digits[-1]) - 1, 0), len(choices) - 1) if digits else 0
        new = choices[index]
        db.execute(text("INSERT INTO user_cosmetics (user_id, cosmetic_type, asset_key) SELECT user_id, 'avatar', :new FROM user_cosmetics WHERE cosmetic_type='avatar' AND asset_key=:old ON CONFLICT (user_id, cosmetic_type, asset_key) DO NOTHING"), {"old": old, "new": new})
        db.execute(text("UPDATE users SET avatar_asset=:new WHERE avatar_asset=:old"), {"old": old, "new": new})
        db.execute(text("DELETE FROM user_cosmetics WHERE cosmetic_type='avatar' AND asset_key=:old"), {"old": old})
    db.commit()

app = FastAPI(docs_url=None if settings.environment == "production" else "/docs", redoc_url=None if settings.environment == "production" else "/redoc", openapi_url=None if settings.environment == "production" else "/openapi.json", title="LidyaChat API", version="1.0.3-optimization-20261003")
install_diagnostics(app)
app.include_router(cosmetic_router)
app.include_router(vip_privileges.router)
from . import shop_expansion
app.include_router(shop_expansion.router)

origins = [item.strip() for item in settings.cors_origins.split(",") if item.strip()]
# Browser origins are explicit; native clients without Origin still authenticate normally.
security_origins = sorted(set([v for v in origins if v != "*"] + [
    "https://lidyachat.com", "https://www.lidyachat.com", "https://erischat.com", "https://www.erischat.com",
    "https://erischat-web-v2-production.up.railway.app", "https://erischat-production-83c4.up.railway.app",
    "https://erischat-production-850f.up.railway.app"]))
app.add_middleware(SecurityGuard, allowed_origins=security_origins, session_validator=lambda token: websocket_session_active(token))
app.add_middleware(CORSMiddleware, allow_origins=security_origins, allow_credentials=False, allow_methods=["GET","HEAD","POST","PUT","PATCH","DELETE","OPTIONS"], allow_headers=["*"], expose_headers=["X-Erischat-Expires-In", "X-Erischat-Preview", "X-Request-ID", "Retry-After", "Server-Timing"])



def ensure_system_data_columns() -> None:
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE user_cosmetics ALTER COLUMN cosmetic_type TYPE VARCHAR(32)"))
        conn.execute(text("ALTER TABLE users ALTER COLUMN lidya TYPE BIGINT"))
        # Expand integer wager columns only once; preserve all ledger/bonus rows.
        for table, column in (("game_bets", "amount"), ("game_bets", "payout"),
                              ("classic_slot_accounts", "stake"), ("classic_slot_receipts", "amount")):
            kind = conn.execute(text("SELECT data_type FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=:table AND column_name=:column"), {"table": table, "column": column}).scalar()
            if kind == "integer":
                conn.execute(text(f"ALTER TABLE {table} ALTER COLUMN {column} TYPE BIGINT"))
        conn.execute(text("ALTER TABLE users ALTER COLUMN lidya SET DEFAULT 0"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS lidya_gem BIGINT NOT NULL DEFAULT 0"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS last_ip VARCHAR(64)"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS device_info VARCHAR(512)"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS google_sub VARCHAR(255)"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS google_email VARCHAR(320)"))
        conn.execute(text("ALTER TABLE families ADD COLUMN IF NOT EXISTS closed BOOLEAN NOT NULL DEFAULT false"))
        # Remove legacy cancelled announcements; administrative audit records remain intact.
        conn.execute(text("DELETE FROM system_announcements WHERE active = false"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS first_name VARCHAR(64)"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS last_name VARCHAR(64)"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_date VARCHAR(10)"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_version VARCHAR(40)"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_digest VARCHAR(64)"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS bio VARCHAR(300)"))
        conn.execute(text("ALTER TABLE social_posts ADD COLUMN IF NOT EXISTS audience VARCHAR(16) NOT NULL DEFAULT 'public'"))
        conn.execute(text("ALTER TABLE social_posts ADD COLUMN IF NOT EXISTS family_id VARCHAR REFERENCES families(id) ON DELETE CASCADE"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_social_posts_family_id ON social_posts (family_id)"))
        conn.execute(text("ALTER TABLE social_posts ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN NOT NULL DEFAULT false"))
        conn.execute(text("ALTER TABLE social_posts ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT false"))
        conn.execute(text("ALTER TABLE social_post_comments ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT false"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_completed BOOLEAN NOT NULL DEFAULT false"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS welcome_gift_claimed BOOLEAN NOT NULL DEFAULT false"))
        conn.execute(text("ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS attachments_json TEXT NOT NULL DEFAULT '[]'"))
        conn.execute(text("ALTER TABLE support_messages ADD COLUMN IF NOT EXISTS attachments_json TEXT NOT NULL DEFAULT '[]'"))
        conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_users_google_sub ON users (google_sub) WHERE google_sub IS NOT NULL"))
        conn.execute(text("ALTER TABLE system_lidya_gem_ledger ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(128)"))
        conn.execute(text("ALTER TABLE game_rounds ADD COLUMN IF NOT EXISTS state_data TEXT NOT NULL DEFAULT '{}'"))
        conn.execute(text("ALTER TABLE game_rounds ADD COLUMN IF NOT EXISTS user_id VARCHAR(64)"))
        conn.execute(text("ALTER TABLE room_announcements ADD COLUMN IF NOT EXISTS message TEXT NOT NULL DEFAULT ''"))
        conn.execute(text("ALTER TABLE room_music ADD COLUMN IF NOT EXISTS is_playing BOOLEAN NOT NULL DEFAULT false"))
        conn.execute(text("ALTER TABLE room_music ADD COLUMN IF NOT EXISTS position_seconds INTEGER NOT NULL DEFAULT 0"))
        conn.execute(text("ALTER TABLE room_music ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ"))
        conn.execute(text("ALTER TABLE room_music ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now()"))
        conn.execute(text("ALTER TABLE room_music ADD COLUMN IF NOT EXISTS audio_bytes BYTEA"))
        conn.execute(text("ALTER TABLE room_music ADD COLUMN IF NOT EXISTS audio_mime VARCHAR(32)"))
        conn.execute(text("ALTER TABLE room_announcements ADD COLUMN IF NOT EXISTS pinned BOOLEAN NOT NULL DEFAULT false"))
        conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS uq_system_lidya_gem_ledger_idempotency ON system_lidya_gem_ledger (idempotency_key) WHERE idempotency_key IS NOT NULL"))
        conn.execute(text("ALTER TABLE vip_status ADD COLUMN IF NOT EXISTS total_spent INTEGER NOT NULL DEFAULT 0"))
        conn.execute(text("ALTER TABLE vip_status ALTER COLUMN total_spent TYPE BIGINT"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS wallpaper_asset VARCHAR(255)"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS bubble_asset VARCHAR(255)"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS title_asset VARCHAR(255)"))
        conn.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_asset VARCHAR(255)"))
        conn.execute(text("ALTER TABLE rooms ADD COLUMN IF NOT EXISTS public_id VARCHAR(12)"))
        conn.execute(text("ALTER TABLE rooms ADD COLUMN IF NOT EXISTS owner_id VARCHAR(64)"))
        from .room_unicode import migrate_room_unicode_schema
        migrate_room_unicode_schema(conn)
        conn.execute(text("ALTER TABLE rooms ADD COLUMN IF NOT EXISTS level INTEGER NOT NULL DEFAULT 1"))
        conn.execute(text("ALTER TABLE rooms ADD COLUMN IF NOT EXISTS seat_count INTEGER NOT NULL DEFAULT 12"))
        conn.execute(text("ALTER TABLE rooms ALTER COLUMN seat_count SET DEFAULT 12"))
        conn.execute(text("ALTER TABLE rooms ADD COLUMN IF NOT EXISTS seat_layout_version INTEGER NOT NULL DEFAULT 0"))
        conn.execute(text("ALTER TABLE rooms ALTER COLUMN seat_layout_version SET DEFAULT 3"))
        conn.execute(text("ALTER TABLE room_members ADD COLUMN IF NOT EXISTS ghost BOOLEAN NOT NULL DEFAULT false"))
        conn.execute(text("ALTER TABLE rooms ADD COLUMN IF NOT EXISTS theme VARCHAR(32) NOT NULL DEFAULT 'normal'"))
        conn.execute(text("ALTER TABLE rooms ADD COLUMN IF NOT EXISTS chat_enabled BOOLEAN NOT NULL DEFAULT true"))
        conn.execute(text("ALTER TABLE rooms ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true"))
        conn.execute(text("UPDATE rooms SET is_active = false WHERE NOT EXISTS (SELECT 1 FROM room_members WHERE room_members.room_id = rooms.id)"))
        conn.execute(text("ALTER TABLE rooms ADD COLUMN IF NOT EXISTS locked BOOLEAN NOT NULL DEFAULT false"))
        conn.execute(text("ALTER TABLE rooms ADD COLUMN IF NOT EXISTS lock_expires_at TIMESTAMPTZ"))
        conn.execute(text("ALTER TABLE rooms ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now()"))
        conn.execute(text("ALTER TABLE rooms ALTER COLUMN public_id TYPE VARCHAR(12)"))
        conn.execute(text("ALTER TABLE game_rounds ALTER COLUMN room_id DROP NOT NULL"))
        rows = conn.execute(text("SELECT id, public_id FROM rooms")).fetchall()
        import uuid as _uuid
        import re as _re
        from collections import Counter
        counts = Counter(str(x[1]) for x in rows if x[1])
        used = {str(x[1]) for x in rows if _re.fullmatch(r"\d{12}", str(x[1] or ""))}
        for rid, pid in rows:
            if not _re.fullmatch(r"\d{12}", str(pid or "")) or counts[str(pid)] > 1:
                while True:
                    candidate = f"{_uuid.uuid4().int % 1_000_000_000_000:012d}"
                    if candidate not in used:
                        break
                conn.execute(text("UPDATE rooms SET public_id=:pid WHERE id=:rid"), {"pid": candidate, "rid": rid})
                used.add(candidate)


def normalize_public_ids(db: Session) -> None:
    import re
    rows = db.scalars(select(User)).all()
    registry_ids = {row.public_id for row in db.scalars(select(UserIdRegistry)).all()}
    seen = set()
    for user in rows:
        current = str(user.public_id or "")
        if re.fullmatch(r"\d{10}", current) and current not in seen:
            seen.add(current)
            continue
        while True:
            candidate = f"{uuid4().int % 10_000_000_000:010d}"
            if candidate not in seen and candidate not in registry_ids and not db.scalar(select(User.id).where(User.public_id == candidate)):
                break
        user.public_id = candidate
        seen.add(candidate)
    db.commit()


def sync_system_registries(db: Session) -> None:
    normalize_public_ids(db)
    users = db.scalars(select(User)).all()
    rooms = db.scalars(select(Room)).all()
    existing_users = {row.user_id: row for row in db.scalars(select(UserIdRegistry)).all()}
    existing_rooms = {row.room_id: row for row in db.scalars(select(RoomIdRegistry)).all()}
    for user in users:
        row = existing_users.get(user.id)
        if row:
            user.public_id = row.public_id
        else:
            db.add(UserIdRegistry(user_id=user.id, public_id=user.public_id))
    for room in rooms:
        row = existing_rooms.get(room.id)
        if row:
            room.public_id = row.public_id
        else:
            db.add(RoomIdRegistry(room_id=room.id, public_id=room.public_id))
    db.commit()


def bootstrap_initial_developer_admins(db: Session) -> None:
    ids = [x.strip() for x in settings.initial_da_ids.split(",") if x.strip()]
    for user_id in ids:
        if db.get(User, user_id) and not db.get(AdminRole, user_id):
            db.add(AdminRole(user_id=user_id, role="DA"))
    public_ids = [x.strip() for x in settings.initial_da_public_ids.split(",") if x.strip()]
    for public_id in public_ids:
        if len(public_id) != 10 or not public_id.isdigit():
            logger.error("Ignoring malformed INITIAL_DA_PUBLIC_IDS entry")
            continue
        target = db.scalar(select(User).where(User.public_id == public_id))
        if target is None:
            logger.error("Configured initial DA public ID was not found: %s", public_id)
            record("role", "initial_da_target_not_found", target_public_id=public_id, role="DA")
            continue
        role = db.get(AdminRole, target.id)
        if role is None:
            db.add(AdminRole(user_id=target.id, role="DA"))
            logger.info("Initial DA role granted for public ID %s", public_id)
            record("role", "initial_da_granted", target_user_id=target.id, target_public_id=public_id, role="DA")
        elif role.role != "DA":
            role.role = "DA"
            logger.info("Initial DA role elevated for public ID %s", public_id)
            record("role", "initial_da_elevated", target_user_id=target.id, target_public_id=public_id, role="DA")
    db.commit()


def _initialize_database() -> None:
    logger.info("LidyaChat API startup: environment=%s", settings.environment)
    # ROOM_CHARISMA_V105_SCHEMA
    from . import room_charisma_models
    from . import room_versus_models
    from . import room_camera_models
    from . import room_cinema_models
    from . import room_stage_models
    from . import room_radio_models
    from . import room_radio_queue_models
    from . import room_radio_playback_models
    Base.metadata.create_all(bind=engine)

    # CINEMA_V1E5: transaction-bound revocations.
    from .room_cinema_revocation import (
        install_revocation_triggers,
    )

    with engine.begin() as cinema_conn:
        install_revocation_triggers(cinema_conn)


    # ROOM_FIRE_CREDIT_V14B
    from .room_fire_credit import (
        credit_enabled, install_room_fire_credit,
    )

    with engine.begin() as fire_conn:
        install_room_fire_credit(
            fire_conn,
            enabled=credit_enabled(),
        )


    with engine.begin() as referral_conn:
        referral_models.widen_referral_code_column(referral_conn)

    # NOBILITY_BOOTSTRAP_V1
    if engine.dialect.name == "postgresql":
        with Session(engine) as nobility_db:
            result = initialize_nobility_config(nobility_db)
            nobility_db.commit()
            logger.info(
                "Nobility configuration: created=%s invalid=%s",
                result["created"],
                result["invalid_ranks"],
            )

    # BT_REFERENCE_SECURITY_UI_V1: database-enforced single activated root.
    # Works on PostgreSQL and SQLite; retained for existing installations too.
    with engine.begin() as bt_ref_conn:
        bt_ref_conn.execute(text(
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_bt_referrals_v1_single_root "
            "ON bt_referrals_v1 ((1)) "
            "WHERE activated_at IS NOT NULL AND parent_id IS NULL"
        ))
    ensure_log_files()
    ensure_system_data_columns()
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE conversations ADD COLUMN IF NOT EXISTS is_ephemeral BOOLEAN NOT NULL DEFAULT false"))
        conn.execute(text("ALTER TABLE conversations ADD COLUMN IF NOT EXISTS ephemeral_enabled_by VARCHAR(128)"))
        conn.execute(text("ALTER TABLE messages ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ"))
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_messages_expires_at ON messages (expires_at)"))
    with Session(engine) as db:
        migrate_legacy_frames(db)
        migrate_legacy_avatars(db)
        for house in db.scalars(select(relationship_routes.Couple).where(relationship_routes.Couple.active.is_(True))):
            relationship_routes.owned_house(db,house.male_id,lock=True)
            relationship_routes.rewards.ensure_rewards(db,house)
            db.commit()
        cleanup_expired_sessions(db)
        sync_system_registries(db)
        bootstrap_initial_developer_admins(db)
    ensure_query_indexes()
    logger.info("LidyaChat API startup complete")


async def _ephemeral_cleanup_loop():
    from .models import Message
    from sqlalchemy import delete
    while True:
        try:
            with Session(engine) as db:
                db.execute(delete(Message).where(Message.expires_at.is_not(None), Message.expires_at <= datetime.now(timezone.utc)))
                db.commit()
        except Exception:
            logger.exception("Süreli mesaj temizleme hatası")
        await asyncio.sleep(30)

@app.on_event("startup")
async def start_ephemeral_cleanup():
    app.state.ephemeral_cleanup_task = asyncio.create_task(_ephemeral_cleanup_loop())
    from .email_policy import refresh_loop
    app.state.email_policy_task = asyncio.create_task(refresh_loop())

@app.on_event("shutdown")
async def stop_ephemeral_cleanup():
    email_task = getattr(app.state,"email_policy_task",None)
    if email_task:
        email_task.cancel()
        try:await email_task
        except asyncio.CancelledError:pass
    task = getattr(app.state, "ephemeral_cleanup_task", None)
    if task:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass

@app.on_event("startup")
async def startup() -> None:
    await run_in_threadpool(_initialize_database)


@app.on_event("startup")
async def start_sfu_reconciliation():

    from .room_sfu_reconcile import (
        reconciliation_enabled,
        reconciliation_loop
    )

    if reconciliation_enabled():

        if engine.dialect.name != "postgresql":
            raise RuntimeError(
                "SFU reconciliation requires PostgreSQL"
            )

        app.state.sfu_reconciliation_task = (
            asyncio.create_task(
                reconciliation_loop()
            )
        )


@app.on_event("shutdown")
async def stop_sfu_reconciliation():

    task = getattr(
        app.state,
        "sfu_reconciliation_task",
        None
    )

    if task:

        task.cancel()

        try:
            await task

        except asyncio.CancelledError:
            pass



@app.on_event("startup")
async def start_camera_recovery():
    import os
    from .room_camera_lifecycle import recovery_loop

    if engine.dialect.name == "postgresql":
        app.state.camera_recovery_task = (
            asyncio.create_task(recovery_loop())
        )


@app.on_event("shutdown")
async def stop_camera_recovery():
    task = getattr(
        app.state, "camera_recovery_task", None
    )

    if task:
        task.cancel()

        try:
            await task
        except asyncio.CancelledError:
            pass


@app.on_event("startup")
async def start_support_router():
    bind_live_loop()
    app.state.vip_renewal_task = asyncio.create_task(vip_membership.renewal_loop(engine))
    app.state.support_routing_task = asyncio.create_task(support_workflow.routing_loop())
    app.state.ludo_routing_task = asyncio.create_task(ludo_live.routing_loop())
    app.state.okey101_routing_task = asyncio.create_task(okey101_live.routing_loop())
    app.state.uno_routing_task = asyncio.create_task(uno_live.routing_loop())


@app.on_event("shutdown")
async def stop_support_router():
    vip_task=getattr(app.state,"vip_renewal_task",None)
    if vip_task:
        vip_task.cancel()
        try:await vip_task
        except asyncio.CancelledError:pass
    uno_task = getattr(app.state, "uno_routing_task", None)
    if uno_task:
        uno_task.cancel()
        try:
            await uno_task
        except asyncio.CancelledError:
            pass
    okey_task = getattr(app.state, "okey101_routing_task", None)
    if okey_task:
        okey_task.cancel()
        try:
            await okey_task
        except asyncio.CancelledError:
            pass
    ludo_task = getattr(app.state, "ludo_routing_task", None)
    if ludo_task:
        ludo_task.cancel()
        try:
            await ludo_task
        except asyncio.CancelledError:
            pass
    task = getattr(app.state, "support_routing_task", None)
    if task:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass



def bearer_token(authorization: str | None) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Bearer token gerekli")
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Bearer token gerekli")
    return token



@app.get("/v1/auth/session-status")
def session_status(
    response: Response,
    db: Session = Depends(get_db),
    authorization: str | None = Header(default=None),
):
    from .session import UserSession, hash_token

    token = bearer_token(authorization)
    uid = None

    if len(token) <= 512:
        uid = db.scalar(
            select(UserSession.user_id)
            .join(User, User.id == UserSession.user_id)
            .where(
                UserSession.token_hash == hash_token(token),
                UserSession.expires_at > datetime.now(timezone.utc),
                User.is_active.is_(True),
            )
        )

    headers = {
        "Cache-Control": "private, no-store",
        "Vary": "Authorization",
    }

    if uid is None:
        raise HTTPException(
            status_code=401,
            detail="Oturum sona erdi",
            headers=headers,
        )

    response.headers.update(headers)
    return {"active": True}


def current_user(db: Session = Depends(get_db), authorization: str | None = Header(default=None), request: Request = None) -> User:
    user = get_user_from_token(db, bearer_token(authorization))
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="Geçersiz veya süresi dolmuş oturum")
    ban_workflow.remember_device(db,user,request.headers.get("x-eris-device") if request else None)
    ban_remaining = ban_workflow.restriction(db,user.id)
    remaining = support_workflow.remaining_restriction(db, user.id)
    path = request.url.path if request else ""
    allowed = path == "/v1/me" or path.startswith(("/v1/support/", "/v1/admin/", "/v1/notifications", "/v1/auth/"))
    ban_allowed = path in {"/v1/me","/v1/admin/me"} or path.startswith(("/v1/admin/ban-workflow/","/v1/notifications","/v1/auth/"))
    if ban_remaining and not ban_allowed:
        raise HTTPException(403,detail={"code":"ban_review_restricted","remaining_seconds":ban_remaining,"message":ban_workflow.restriction_message(db,user.id)})
    if remaining and not allowed:
        raise HTTPException(403, detail={"code": "support_restricted", "remaining_seconds": remaining, "message": f"Müşteri taleplerine gereken özeni göstermediğiniz için normal işlevleriniz (Kalan Süre: {remaining} saniye) boyunca yasaklanmıştır."})
    if path.startswith("/v1/rooms/") and not path.endswith("/leave"):
        room_key=path.split("/")[3]
        room=db.get(Room,room_key) or db.scalar(select(Room).where(Room.public_id==room_key))
        if room: require_room_access(db,room.id,user.id)
    account_ban=active_ban(db,user.id)
    if account_ban:
        from .moderation import ban_until
        raise HTTPException(status_code=403,detail=ban_until(account_ban))
    vip_membership.sync(db,user.id)
    from .welcome_appearance import cleanup_if_selected
    cleanup_if_selected(db, user)
    db.commit()
    enforce_account(user.id,request)
    return user


from . import reviewer_access
app.include_router(reviewer_access.router)

from . import security_sessions
app.include_router(security_sessions.register_auth(current_user))
from . import security_center
app.include_router(security_center.register_auth(current_user))

location_calls.register_auth(current_user)
bind_account_delete_auth(current_user)
app.include_router(account_deletion_router)
app.include_router(
    social_safety_review.register_auth(current_user)
)
group_routes.register_auth(current_user)
app.include_router(group_routes.router)
message_tools.register(current_user, lambda db,m,uid,context=None: _message_out(db,m,uid,context), lambda db,uid,event: _send_dm_event(db,uid,event))
app.include_router(message_tools.router)
dm_inbox.register(lambda db,uid,event: _send_dm_event(db,uid,event))
app.include_router(dm_inbox.router)
message_actions.register(lambda db,cid,user,token: _require_message_media_access(db,cid,user,token),
    lambda db,uid,event: _send_dm_event(db,uid,event),
    lambda db,m,uid: _message_out(db,m,uid),
    lambda db,uid,cid: _message_notifications_allowed(db,uid,cid))
app.include_router(message_actions.router)
app.include_router(message_stars.router)
message_polls.register(lambda db,cid,user,token: _require_message_media_access(db,cid,user,token),
    lambda db,uid,event: _send_dm_event(db,uid,event), lambda db,m,uid: _message_out(db,m,uid),
    lambda db,uid,cid: _message_notifications_allowed(db,uid,cid))
app.include_router(message_polls.router)
message_pins.register(lambda db,cid,user,token: _require_message_media_access(db,cid,user,token),
    lambda db,uid,event: _send_dm_event(db,uid,event))
app.include_router(message_pins.router)
app.include_router(message_info.router)
app.include_router(message_search.router)
chess_routes.register(current_user)
app.include_router(chess_routes.router)
app.include_router(location_calls.router)
anonymous_calls.register_auth(current_user)
app.include_router(anonymous_calls.router)
purchase_routes.register_auth(current_user)
from . import play_billing
play_billing.register_auth(current_user)
play_billing.register_refund_audit_auth(current_user)
play_billing.register_refund_case_auth(current_user)
play_billing.register_checkout_auth(current_user)
app.include_router(play_billing.router)
app.include_router(purchase_routes.router)
from . import welcome_packages
from . import welcome_purchase_models
app.include_router(welcome_packages.register_auth(current_user))
from . import welcome_appearance
app.include_router(welcome_appearance.register_auth(current_user))
from . import welcome_checkout
app.include_router(welcome_checkout.register_auth(current_user))
from . import welcome_rtdn_routes
app.include_router(welcome_rtdn_routes.router)

from . import welcome_admin
app.include_router(welcome_admin.register_auth(current_user))
from . import welcome_wheel
from . import welcome_wheel_paid
app.include_router(welcome_wheel.register_auth(current_user))
app.include_router(welcome_wheel_paid.register_auth(current_user))
from . import welcome_wheel_paid_admin
app.include_router(welcome_wheel_paid_admin.register_auth(current_user))


from . import woocommerce_account_link
app.include_router(woocommerce_account_link.register_auth(current_user))
from . import telegram_account_link
app.include_router(telegram_account_link.register_auth(current_user))
from . import woocommerce_web_checkout
app.include_router(woocommerce_web_checkout.register_auth(current_user))
from . import woocommerce_qnbpay_routes_v13
app.include_router(woocommerce_qnbpay_routes_v13.register_auth(current_user))
from . import woocommerce_qnbpay_routes_v14
app.include_router(woocommerce_qnbpay_routes_v14.register_auth(current_user))
from . import woocommerce_qnbpay_ledger_v16
from . import woocommerce_qnbpay_event_journal_v21
from . import woocommerce_qnbpay_routes_v15
app.include_router(woocommerce_qnbpay_routes_v15.register_auth(current_user))
from . import woocommerce_qnbpay_routes_v18
app.include_router(woocommerce_qnbpay_routes_v18.register_auth(current_user))
from . import woocommerce_qnbpay_routes_v19
app.include_router(woocommerce_qnbpay_routes_v19.register_auth(current_user))
from . import woocommerce_qnbpay_routes_v20
app.include_router(woocommerce_qnbpay_routes_v20.register_auth(current_user))
from . import woocommerce_order_v6
app.include_router(woocommerce_order_v6.register_auth(current_user))
from . import woocommerce_admin_audit_v9
app.include_router(woocommerce_admin_audit_v9.register_auth(current_user))
app.include_router(paytr_routes.register_auth(current_user))
payment_assistance.register_auth(current_user)
app.include_router(payment_assistance.router)
seat_workflow.register_auth(current_user)
app.include_router(seat_workflow.router)
register_room_auth(
    current_user,
    lambda room_id,payload: _broadcast_room_chat(room_id,payload),
    lambda user_id,room_id,**kwargs: disconnect_room_ban_user(user_id,room_id,**kwargs),
    lambda room_id,user_id,payload: send_room_user_control(room_id,user_id,payload),
)
register_platform_auth(current_user)
# ERIS_DEDE_ROUTES_V1
from . import dede_routes
app.include_router(dede_routes.register_auth(current_user))
from . import prenses_routes
app.include_router(prenses_routes.register_auth(current_user))
from . import dogparty_routes
app.include_router(dogparty_routes.register_auth(current_user))
from . import candy_routes
app.include_router(candy_routes.register_auth(current_user))
from . import kovboy_routes
app.include_router(kovboy_routes.register_auth(current_user))
from . import firavun_routes
app.include_router(firavun_routes.register_auth(current_user))
from . import bastet_routes
app.include_router(bastet_routes.register_auth(current_user))

from . import altin_routes
app.include_router(altin_routes.register_auth(current_user))
from . import kure_routes
app.include_router(kure_routes.register_auth(current_user))
from . import aztek_ares_routes
app.include_router(aztek_ares_routes.register_auth(current_user))

from . import seker_routes
app.include_router(seker_routes.register_auth(current_user))
from . import balikci_routes
app.include_router(balikci_routes.register_auth(current_user))
relationship_routes.register_auth(current_user)
app.include_router(relationship_routes.router)
register_family_auth(current_user)
register_support_auth(current_user)
register_suggestion_auth(current_user)
ban_workflow.register_auth(current_user, lambda user_id: disconnect_ban_user(user_id), lambda user_id, room_id: disconnect_room_ban_user(user_id,room_id))
app.include_router(ban_workflow.router)
app.include_router(suggestion_router)
register_admin_auth(current_user, lambda user_id, enabled: transition_room_ghost(user_id, enabled), lambda user_id: disconnect_ban_user(user_id), lambda user_id, role: broadcast_role_badge(user_id, role))
app.include_router(role_badges.register_auth(current_user))
app.include_router(dealer_routes.register_auth(current_user))
app.include_router(admob_reward_routes.register_auth(current_user))
app.include_router(social_reward_routes.register_auth(current_user))
app.include_router(contact_public.router)
app.include_router(dealer_public_center.register_auth(current_user))
app.include_router(nobility_routes.register_auth(current_user))
app.include_router(nobility_avatar_routes.register_auth(current_user))
from . import custom_avatar_routes, custom_avatar_moderation
app.include_router(custom_avatar_routes.register_auth(current_user))
app.include_router(custom_avatar_moderation.register_auth(current_user))

support_workflow.register_auth(current_user, lambda user_id: disconnect_support_agent(user_id))
app.include_router(support_workflow.router)
register_dm_folder_auth(current_user)
register_call_auth(current_user)
app.include_router(room_router)

# ROOM_CINEMA_V1D1_API
from . import room_cinema_api

async def _cinema_playback_changed(room_id, only=None):
    from .room_cinema_notifications import notify_subscribers
    from .room_cinema_socket import read_socket_state

    def is_current(ws, uid):
        return (
            ws in room_cinema_subscribers
            and room_socket_users.get(ws) == (room_id, uid)
            and str(room_rtc_users.get(
                room_id, {}
            ).get(ws)) == uid
        )

    async def authorize(ws, uid):
        token = websocket_token(ws)

        if not token:
            return False

        def check():
            if not websocket_session_active(token):
                return False

            result = read_socket_state(room_id, uid)

            return result.get("type") == "cinema_state"

        return await run_in_threadpool(check)

    subscribers = [
        (ws, uid)
        for ws, uid in list(
            room_rtc_users.get(room_id, {}).items()
        )
        if is_current(ws, str(uid))
        and (only is None or ws in only)
    ]

    await notify_subscribers(
        [(ws, str(uid)) for ws, uid in subscribers],
        is_current=is_current,
        authorize=authorize,
        send=_bounded_send,
    )


def _cinema_active_rooms():
    from .room_cinema_activation import enabled

    if not enabled():
        return {}

    active = {}

    for ws in list(room_cinema_subscribers):
        membership = room_socket_users.get(ws)

        if membership is None:
            continue

        rid, uid = membership

        if str(room_rtc_users.get(
            rid, {}
        ).get(ws)) != uid:
            continue

        active.setdefault(rid, set()).add(ws)

    return active


async def _cinema_cache_cleanup_loop():
    from .room_cinema_cache import CinemaSearchStore

    while True:
        try:
            store = CinemaSearchStore()

            for _ in range(10):
                removed = await run_in_threadpool(
                    store.purge_expired, 1000
                )

                if removed < 1000:
                    break

        except Exception:
            logger.exception(
                "Cinema cache cleanup failed"
            )

        await asyncio.sleep(60)


@app.on_event("startup")
async def start_cinema_cache_cleanup():
    app.state.cinema_cache_cleanup_task = (
        asyncio.create_task(
            _cinema_cache_cleanup_loop()
        )
    )


@app.on_event("shutdown")
async def stop_cinema_cache_cleanup():
    task = getattr(
        app.state,
        "cinema_cache_cleanup_task",
        None
    )

    if task:
        task.cancel()

        try:
            await task
        except asyncio.CancelledError:
            pass


@app.on_event("startup")
async def start_cinema_revision_feed():
    from .room_cinema_revision_feed import revision_loop

    if engine.dialect.name == "postgresql":
        app.state.cinema_revision_task = asyncio.create_task(
            revision_loop(
                _cinema_active_rooms,
                _cinema_playback_changed,
            )
        )


@app.on_event("shutdown")
async def stop_cinema_revision_feed():
    task = getattr(
        app.state, "cinema_revision_task", None
    )

    if task is not None:
        task.cancel()

        try:
            await task
        except asyncio.CancelledError:
            pass


# The distributed revision feed handles production
# delivery. HTTP commands never wait for socket fanout.
app.include_router(
    room_cinema_api.register_auth(current_user)
)


# ROOM_STAGE_V1_API
from . import room_stage_api

app.include_router(
    room_stage_api.register_auth(current_user)
)


# ROOM_RADIO_V1_API
from . import room_radio_api

app.include_router(
    room_radio_api.register_auth(current_user)
)


# ROOM_CAMERA_V12_SETTINGS
from . import room_camera_api

app.include_router(
    room_camera_api.register_auth(current_user)
)


# ROOM_CHARISMA_V106_API
from . import room_charisma_api
from . import room_charisma_recovery

app.include_router(
    room_charisma_api.register_auth(current_user)
)


# ROOM_VERSUS_V107_RECOVERY
from . import room_versus_recovery

from . import room_versus_api

app.include_router(
    room_versus_api.register_auth(current_user)
)



@app.on_event("startup")
async def start_room_versus_recovery():
    if engine.dialect.name == "postgresql":
        app.state.room_versus_task = asyncio.create_task(
            room_versus_recovery.recovery_loop()
        )


@app.on_event("shutdown")
async def stop_room_versus_recovery():
    task = getattr(app.state, "room_versus_task", None)

    if task:
        task.cancel()

        try:
            await task
        except asyncio.CancelledError:
            pass


@app.on_event("startup")
async def start_room_charisma_recovery():
    if engine.dialect.name == "postgresql":
        app.state.room_charisma_task = asyncio.create_task(
            room_charisma_recovery.recovery_loop()
        )


@app.on_event("shutdown")
async def stop_room_charisma_recovery():
    task = getattr(
        app.state, "room_charisma_task", None
    )

    if task:
        task.cancel()

        try:
            await task
        except asyncio.CancelledError:
            pass

from . import room_pk_api
app.include_router(room_pk_api.register_auth(current_user))
from . import room_pk_admin, room_pk_recovery
app.include_router(room_pk_admin.register_auth(current_user))

@app.on_event("startup")
async def start_room_pk_recovery():
    if engine.dialect.name == 'postgresql' and room_pk_recovery.enabled():
        app.state.room_pk_recovery_task = asyncio.create_task(room_pk_recovery.recovery_loop())

@app.on_event("shutdown")
async def stop_room_pk_recovery():
    task = getattr(app.state, 'room_pk_recovery_task', None)
    if task:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass

from . import gift_bag_api
app.include_router(gift_bag_api.register_auth(current_user))
from . import room_rain_live
app.include_router(room_rain_live.register_auth(current_user))

@app.on_event("startup")
async def start_room_rain_recovery():
    if engine.dialect.name == "postgresql":
        app.state.room_rain_recovery_task = asyncio.create_task(room_rain_live.recovery_loop())

@app.on_event("shutdown")
async def stop_room_rain_recovery():
    task = getattr(app.state, "room_rain_recovery_task", None)
    if task:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass


@app.on_event("startup")
async def start_room_fire_worker():
    from .room_fire_worker import enabled, worker_loop

    if enabled() and engine.dialect.name == "postgresql":
        app.state.room_fire_task = asyncio.create_task(
            worker_loop()
        )


@app.on_event("shutdown")
async def stop_room_fire_worker():
    task = getattr(app.state, "room_fire_task", None)

    if task:
        task.cancel()

        try:
            await task
        except asyncio.CancelledError:
            pass


app.include_router(ludo_live.router)
app.include_router(okey101_live.router)
app.include_router(uno_live.router)
from . import room_game_demo_api
app.include_router(room_game_demo_api.register_auth(current_user))
# These legacy router handlers were mounted before the authoritative DM
# handlers below, so FastAPI resolved requests to the stale versions first.
# Keep only the conversation and text-message routes implemented in this file.
_authoritative_dm_routes = {
    ("/v1/conversations", "GET"), ("/v1/conversations", "POST"),
    ("/v1/conversations/{conversation_id}", "GET"),
    ("/v1/messages/{conversation_id}", "GET"), ("/v1/messages/{conversation_id}", "POST"),
}
platform_router.routes[:] = [route for route in platform_router.routes if not any(
    (getattr(route, "path", ""), method) in _authoritative_dm_routes
    for method in (getattr(route, "methods", None) or set()))]
app.include_router(platform_router)
# Crash ve Wheel Live endpointlerini uygulamaya kaydet.
for _route in platform_router.routes:
    if _route.path.startswith(("/v1/games/crash/live", "/v1/games/wheel/live")):
        if not any(getattr(r, 'path', None) == _route.path and getattr(r, 'methods', None) == _route.methods for r in app.routes):
            app.router.routes.append(_route)
install_referral_routes(current_user)
app.include_router(referral_router)
app.include_router(family_router)
app.include_router(support_router)
app.include_router(admin_router)
app.include_router(case_routes.register_auth(current_user))
app.include_router(emergency_routes.register_auth(current_user))
app.include_router(finance_audit.register_auth(current_user))
app.include_router(fraud_review.register_auth(current_user))
app.include_router(management_workflows.register_auth(current_user))
from . import explore_feed, explore_interactions, profile_workspace, notification_center, privacy_center
app.include_router(explore_feed.register_auth(current_user, lambda db, pid, user: _social_access(db, pid, user)))
app.include_router(explore_interactions.register_auth(current_user, lambda db, pid, user: _social_access(db, pid, user)))
app.include_router(profile_workspace.register_auth(current_user))
from . import contact_aliases
app.include_router(contact_aliases.register_auth(current_user))
app.include_router(notification_center.register_auth(current_user))
app.include_router(privacy_center.register_auth(current_user))
from . import push_device_models, push_device_routes
app.include_router(push_device_routes.register_auth(current_user))
app.include_router(admin_operations.register_auth(current_user))
app.include_router(admin_workspace.register_auth(current_user, lambda user_id, enabled: transition_room_ghost(user_id, enabled), lambda user_id, role: broadcast_role_badge(user_id, role)))
app.include_router(dm_folder_router)
app.include_router(call_router)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "erischat-api", "version": app.version, "management_api_version": MANAGEMENT_API_VERSION, "explore_api_version": explore_feed.VERSION}


@app.get("/ready")
def ready() -> dict[str, str]:
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
            check_management_ready(app, conn)
            explore_feed.check_ready(app, conn)
        return {"status": "ready", "service": "erischat-api", "version": app.version}
    except (OperationalError, PoolTimeout, RuntimeError) as exc:
        logger.warning("Readiness dependency check failed: %s", type(exc).__name__)
        raise HTTPException(status_code=503, detail="service dependencies not ready") from exc


@app.get("/v1/announcements")
def list_announcements(limit: int = Query(default=20, ge=1, le=50), db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.scalars(select(SystemAnnouncement).where(SystemAnnouncement.active.is_(True)).order_by(SystemAnnouncement.created_at.desc()).limit(limit)).all()
    return announcement_payloads(db, rows)


@app.post("/v1/users", response_model=SessionOut, status_code=201)
def register_user(payload: UserCreate, db: Session = Depends(get_db)) -> SessionOut:
    raise HTTPException(410, detail="Doğrulamasız kayıt kapatıldı. Google veya doğrulanmış e-posta ile kayıt olun.")


class GoogleLoginPayload(BaseModel):
    credential: str = Field(min_length=20, max_length=20000)


@app.get("/v1/auth/provider-config")
def provider_config():
    return {
        "google": bool(settings.google_client_id),
        "google_client_id": settings.google_client_id,
    }

@app.get("/v1/auth/google-config")
def google_config() -> dict[str, str | bool]:
    return {"enabled": bool(settings.google_client_id), "client_id": settings.google_client_id}


@app.post("/v1/auth/google", response_model=SessionOut)
def google_login(payload: GoogleLoginPayload, request: Request, db: Session = Depends(get_db)) -> SessionOut:
    ip = request.client.host if request.client else None
    device_info = request.headers.get("user-agent", "")[:512]
    try:
        user = create_or_login_google_user(db, payload.credential, ip=ip, device_info=device_info)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return SessionOut(access_token=create_session(db, user), user=user)



@app.post("/v1/auth/otp/request")
def request_otp(
    payload: OTPRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, object]:
    identifier = payload.identifier.strip().lower() if payload.provider == "email" else payload.identifier.strip()

    enforce_limit('otp:'+payload.provider+':'+identifier, 'otp_delivery', 6, 600)

    try:
        otp, code = create_otp(
            db,
            provider=payload.provider,
            identifier=identifier,
            purpose=payload.purpose,
        )
    except ValueError as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc

    if payload.provider == "email":
        try:
            send_email_otp(
                recipient=identifier,
                code=code,
                purpose=payload.purpose,
            )
        except Exception as exc:
            db.delete(otp)
            db.commit()
            logger.error("OTP delivery failed kind=%s", type(exc).__name__)
            raise HTTPException(
                status_code=503,
                detail="Doğrulama e-postası şu anda gönderilemiyor. Biraz sonra yeniden deneyin.",
            ) from exc

    elif payload.provider == "phone":
        # SMS sağlayıcısı bağlanana kadar telefon OTP'si gönderilmez.
        db.delete(otp)
        db.commit()
        raise HTTPException(
            status_code=503,
            detail="Telefon doğrulama servisi henüz yapılandırılmadı.",
        )

    logger.info("OTP requested provider=%s purpose=%s", payload.provider, payload.purpose)

    return {
        "accepted": True,
        "expires_at": otp.expires_at,
        "message": "Doğrulama kodu gönderim kuyruğuna alındı.",
    }


@app.post("/v1/auth/otp/verify", response_model=SessionOut)
def verify_otp_code(
    payload: OTPVerify,
    request: Request,
    db: Session = Depends(get_db),
) -> SessionOut:
    identifier = (
        payload.identifier.strip().lower()
        if payload.provider == "email"
        else payload.identifier.strip()
    )

    # OTP link işlemi mevcut oturumdaki kullanıcıya yapılır.
    # Authorization olmadan link işlemi kesinlikle kabul edilmez.
    link_user = None

    if payload.purpose == "link":
        authorization = request.headers.get("authorization", "").strip()

        if not authorization.lower().startswith("bearer "):
            raise HTTPException(
                status_code=401,
                detail="Email bağlamak için aktif oturum gerekli.",
            )

        token = authorization[7:].strip()

        if not token:
            raise HTTPException(
                status_code=401,
                detail="Geçersiz oturum.",
            )

        link_user = get_user_from_token(db, token)

        if link_user is None:
            raise HTTPException(
                status_code=401,
                detail="Oturum geçersiz veya süresi dolmuş.",
            )

    otp = (
        db.query(AuthOTP)
        .filter(
            AuthOTP.provider == payload.provider,
            AuthOTP.identifier == identifier,
            AuthOTP.purpose == payload.purpose,
            AuthOTP.consumed_at.is_(None),
        )
        .order_by(AuthOTP.created_at.desc())
        .first()
    )

    if otp is None or not verify_otp(db, otp, payload.code):
        raise HTTPException(
            status_code=400,
            detail="Geçersiz veya süresi dolmuş doğrulama kodu.",
        )

    ip = request.client.host if request.client else None
    device_info = request.headers.get("user-agent", "")[:512]

    try:
        if payload.purpose == "link":
            # Email identity başka bir kullanıcıya bağlıysa mevcut hesabı
            # ele geçirecek şekilde yeniden bağlamıyoruz.
            existing_identity = (
                db.query(AuthIdentity)
                .filter(
                    AuthIdentity.provider == payload.provider,
                    AuthIdentity.identifier == identifier,
                )
                .first()
            )

            if existing_identity is not None:
                if existing_identity.user_id != link_user.id:
                    raise ValueError(
                        "Bu email başka bir LidyaChat hesabına bağlı."
                    )

                existing_identity.verified_at = datetime.now(timezone.utc)
                db.commit()
                user = link_user
            else:
                db.add(
                    AuthIdentity(
                        id=uuid4().hex,
                        user_id=link_user.id,
                        provider=payload.provider,
                        provider_subject=identifier,
                        identifier=identifier,
                        verified_at=datetime.now(timezone.utc),
                    )
                )

                # Email doğrulaması başarılı olduğundan User alanlarını da
                # güncel tutuyoruz. Mevcut Google email'i ezmiyoruz.
                if not link_user.google_email:
                    link_user.google_email = identifier

                db.commit()
                db.refresh(link_user)
                user = link_user

        else:
            existing_identity = (
                db.query(AuthIdentity)
                .filter(
                    AuthIdentity.provider == payload.provider,
                    AuthIdentity.identifier == identifier,
                )
                .first()
            )

            # Google-created accounts have a verified google_email but may not
            # yet have an email AuthIdentity. Once this address has passed our
            # email OTP, attach it to that same account instead of returning a
            # false "not registered" response or creating a duplicate account.
            google_email_user = None
            if payload.provider == "email" and existing_identity is None:
                google_email_user = (
                    db.query(User)
                    .filter(func.lower(User.google_email) == identifier)
                    .first()
                )
                if google_email_user is not None and not google_email_user.is_active:
                    raise HTTPException(status_code=403, detail="Hesap devre dışı.")

            if payload.purpose == "register":
                if existing_identity is not None or google_email_user is not None:
                    raise HTTPException(
                        status_code=409,
                        detail=(
                            "Bu email zaten kayıtlı. Google ile giriş yapabilir veya e-posta ile giriş yapabilirsiniz."
                            if google_email_user is not None
                            else "Bu email zaten kayıtlı. Giriş yapabilirsiniz."
                        ),
                    )
            elif existing_identity is None and google_email_user is None:
                raise HTTPException(
                    status_code=404,
                    detail="Bu email ile kayıt bulunamadı. Önce kayıt olun.",
                )

            if google_email_user is not None:
                db.add(
                    AuthIdentity(
                        id=uuid4().hex,
                        user_id=google_email_user.id,
                        provider="email",
                        provider_subject=identifier,
                        identifier=identifier,
                        verified_at=datetime.now(timezone.utc),
                    )
                )
                google_email_user.last_ip = ip
                google_email_user.device_info = device_info
                db.commit()
                db.refresh(google_email_user)
                user = google_email_user
            else:
                user = create_or_login_verified_identity(
                    db,
                    provider=payload.provider,
                    identifier=identifier,
                    ip=ip,
                    device_info=device_info,
                )

    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=str(exc),
        ) from exc
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Bu kimlik başka bir hesapla zaten bağlı.",
        ) from exc

    return SessionOut(
        access_token=create_session(db, user),
        user=user,
    )


@app.post("/v1/welcome/claim", response_model=UserOut)
def claim_welcome_gift(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> User:
    if not user.profile_completed:
        raise HTTPException(status_code=400, detail="Önce profilini tamamlamalısın.")

    locked_user = (
        db.query(User)
        .filter(User.id == user.id)
        .populate_existing()
        .with_for_update()
        .one()
    )

    if locked_user.welcome_gift_claimed:
        return locked_user

    gender = locked_user.gender if locked_user.gender in {"female", "male"} else None
    if not gender:
        raise HTTPException(status_code=400, detail="Geçerli bir cinsiyet seçilmemiş.")

    items = catalog()
    avatars = eligible(items, "avatar", gender)
    frames = eligible(items, "frame", gender)
    if not avatars or not frames:
        raise HTTPException(status_code=500, detail="Kayıt hediyesi seçenekleri bulunamadı.")
    avatar_item = next((i for i in avatars if i["asset_key"] == locked_user.avatar_asset), avatars[0])
    frame_item = next((i for i in frames if i["asset_key"] == locked_user.frame_asset), frames[0])
    locked_user.lidya = int(locked_user.lidya or 0) + 500
    locked_user.avatar_asset = avatar_item["asset_key"]
    locked_user.frame_asset = frame_item["asset_key"]
    locked_user.welcome_gift_claimed = True
    grant_cosmetic(db, UserCosmetic, locked_user.id, "avatar", avatar_item["asset_key"])
    grant_cosmetic(db, UserCosmetic, locked_user.id, "frame", frame_item["asset_key"])

    db.commit()
    db.refresh(locked_user)
    return locked_user


@app.get("/v1/me", response_model=UserOut)
def me(
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
) -> UserOut:
    from .nobility_appearance import public_appearance

    result = UserOut.model_validate(user)
    result.total_lidya = admob_reward_routes.total_lidya(db, user)
    result.nobility = public_appearance(db, user.id)
    return result


@app.get("/v1/legal/user-agreement")
def get_user_agreement():
    return agreement()


@app.post("/v1/onboarding", response_model=UserOut)
def complete_onboarding(
    payload: OnboardingRequest,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> User:
    user = db.query(User).filter(User.id == user.id).populate_existing().with_for_update().one()
    if user.profile_completed:
        return user
    document = agreement()
    if payload.terms_version != document["version"] or payload.terms_digest != document["sha256"]:
        raise HTTPException(status_code=409, detail={"code":"terms_changed", "message":"Sözleşme güncellendi. Yeni metni okuyup onaylamalısın."})

    username = payload.username.strip()
    if not username:
        raise HTTPException(status_code=400, detail="Kullanıcı adı boş olamaz")

    existing = (
        db.query(User)
        .filter(User.nickname == username, User.id != user.id)
        .first()
    )
    if existing is not None:
        raise HTTPException(status_code=409, detail="Bu kullanıcı adı zaten kullanılıyor")

    user.first_name = payload.first_name.strip()
    user.last_name = payload.last_name.strip()
    user.birth_date = payload.birth_date
    user.gender = payload.gender
    user.nickname = username
    user.bio = payload.bio.strip()

    items = catalog()
    for kind, selected in (("avatar",payload.avatar_asset),("frame",payload.frame_asset)):
        item = next((i for i in eligible(items,kind,payload.gender) if i["asset_key"] == selected),None)
        if item is None:
            raise HTTPException(status_code=400, detail="Geçersiz kayıt hediyesi seçimi")
        setattr(user, kind+"_asset", item["asset_key"])
        grant_cosmetic(db, UserCosmetic, user.id, kind, item["asset_key"])
    user.terms_version = document["version"]
    user.terms_digest = document["sha256"]
    user.terms_accepted_at = datetime.now(timezone.utc)

    user.profile_completed = True
    welcome_conversation_id = f"welcome:{user.id}"
    welcome_conversation = db.get(Conversation, welcome_conversation_id)
    if welcome_conversation is None:
        welcome_conversation = Conversation(id=welcome_conversation_id, type="welcome")
        db.add(welcome_conversation)
        db.add(ConversationMember(conversation_id=welcome_conversation_id, user_id=user.id))
        db.flush()
        db.add(Message(conversation_id=welcome_conversation_id, sender_id=user.id, text=f"Merhaba {user.nickname}! LidyaChat ailesine hoş geldin! 💚✨ Yeni arkadaşlıklar, keyifli sohbetler ve sürpriz hediyeler seni bekliyor. Profilini tamamla, odaları keşfet ve topluluğumuza katıl. Güzel anılar biriktirmen dileğiyle! — LidyaChat Ekibi"))


    db.commit()
    db.refresh(user)
    return user


@app.patch("/v1/me", response_model=UserOut)
def update_me(payload: UserUpdate, db: Session = Depends(get_db), user: User = Depends(current_user)) -> User:
    from .staff_identity import require_editable
    if any(getattr(payload, key, None) is not None for key in ('nickname','avatar','first_name','last_name','bio')):
        require_editable(user)
    if payload.nickname is not None and payload.nickname.strip() != user.nickname:
        raise HTTPException(status_code=402, detail="Kullanıcı adını Bilgilerim bölümünden 150 Lidya karşılığında değiştirebilirsin.")
    for key in ("first_name", "last_name", "bio"):
        value = getattr(payload, key)
        if value is not None:
            setattr(user, key, value)
    if payload.avatar is not None:
        from .dealer_routes import require_role_cosmetics_unlocked
        require_role_cosmetics_unlocked(db, user.id)
        user.avatar = payload.avatar
    if payload.notifications_enabled is not None:
        user.notifications_enabled = payload.notifications_enabled
    db.commit()
    db.refresh(user)
    return user


@app.post("/v1/me/nickname", response_model=UserOut)
def change_nickname(payload: NicknameChange, db: Session = Depends(get_db), user: User = Depends(current_user)) -> UserOut:
    from .staff_identity import require_editable
    require_editable(user)
    new_name = payload.nickname.strip()
    if not new_name or len(new_name) > 32:
        raise HTTPException(status_code=400, detail="Kullanıcı adı 1–32 karakter olmalı")
    # Serialize charges for this account, and competing claims for the same name.
    locked = db.query(User).filter(User.id == user.id).populate_existing().with_for_update().one()
    if new_name == locked.nickname:
        return locked
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:nickname))"), {"nickname": new_name.lower()})
    other = db.query(User.id).filter(func.lower(User.nickname) == new_name.lower(), User.id != locked.id).first()
    if other:
        raise HTTPException(status_code=409, detail="Bu kullanıcı adı zaten kullanılıyor")
    if int(locked.lidya or 0) < 150:
        raise HTTPException(status_code=400, detail="Kullanıcı adı değiştirmek için 150 Lidya gerekli")
    locked.nickname = new_name
    locked.lidya -= 150
    from .vip_spending import record_spend
    record_spend(db, locked.id, 150, "nickname")
    db.commit()
    db.refresh(locked)
    return locked


@app.patch("/v1/me/notifications", response_model=UserOut)
def update_notifications(payload: UserUpdate, db: Session = Depends(get_db), user: User = Depends(current_user)) -> UserOut:
    if payload.notifications_enabled is None:
        raise HTTPException(status_code=400, detail="notifications_enabled gerekli")
    user.notifications_enabled = payload.notifications_enabled
    db.commit()
    db.refresh(user)
    return user


@app.post("/v1/logout")
def logout(authorization: str | None = Header(default=None), db: Session = Depends(get_db)) -> dict[str, bool]:
    return {"revoked": revoke_session(db, bearer_token(authorization))}


@app.post("/v1/conversations", response_model=ConversationOut, status_code=201)
def create_conversation(payload: ConversationCreate, db: Session = Depends(get_db), user: User = Depends(current_user)) -> ConversationOut:
    if payload.participant_id == user.id:
        raise HTTPException(status_code=400, detail="Kendinizle konuşma oluşturamazsınız")
    participant = UserRepository(db).get(payload.participant_id)
    if not participant or not participant.is_active:
        raise HTTPException(status_code=404, detail="Katılımcı bulunamadı")
    require_feature(db, user.id, [participant.id])
    repo = ConversationRepository(db)
    existing = repo.find_direct([user.id, participant.id])
    if existing:
        return existing
    conversation_id = "dm_" + "_".join(sorted((user.id, participant.id)))
    try:
        return repo.create_direct(conversation_id, [user.id, participant.id])
    except IntegrityError:
        db.rollback()
        existing = repo.get(conversation_id) or repo.find_direct([user.id, participant.id])
        if existing:
            return existing
        raise HTTPException(status_code=409, detail="Konuşma oluşturulurken çakışma oluştu")


@app.get("/v1/conversations", response_model=list[ConversationOut])
def list_conversations(limit: int = Query(default=50, ge=1, le=100), offset: int = Query(default=0, ge=0),
                       folder: str = Query(default="inbox"), q: str = Query(default="", max_length=100),
                       view: str = Query(default="all", pattern="^(all|unread|pinned)$"), x_eris_dm_vault: str | None = Header(default=None),
                       db: Session = Depends(get_db), user: User = Depends(current_user)) -> list[ConversationOut]:
    if folder not in {"inbox", "archive", "locked"}:
        raise HTTPException(400, "Geçersiz mesaj klasörü")
    if folder == "locked" and not _session(db, user.id, x_eris_dm_vault):
        raise HTTPException(403, "Kilitli sohbet şifrenizi girin")
    # Older family records predate the shared inbox. Restore the conversation
    # membership from the authoritative family membership table on read.
    family_rows = db.execute(select(Family.chat_conversation_id, FamilyMember.user_id)
        .join(FamilyMember, FamilyMember.family_id == Family.id)
        .where(FamilyMember.user_id == user.id)).all()
    changed = False
    for conversation_id, member_id in family_rows:
        if not db.scalar(select(ConversationMember.id).where(
            ConversationMember.conversation_id == conversation_id,
            ConversationMember.user_id == member_id)):
            db.add(ConversationMember(conversation_id=conversation_id, user_id=member_id))
            changed = True
    if changed:
        db.commit()
    rows = conversation_page(db, user.id, folder, limit, offset, q, view)
    return rows


@app.get("/v1/conversations/{conversation_id}", response_model=ConversationOut)
def get_conversation(conversation_id: str, x_eris_dm_vault: str | None = Header(default=None),
                     db: Session = Depends(get_db), user: User = Depends(current_user)) -> ConversationOut:
    repo = ConversationRepository(db)
    conversation = repo.get(conversation_id)
    if not conversation:
        raise HTTPException(status_code=404, detail="Konuşma bulunamadı")
    if not repo.is_member(conversation_id, user.id):
        if repo.get(conversation_id).type == "welcome":
            raise HTTPException(status_code=400, detail="Bu konuşmaya yanıt verilemez")
        raise HTTPException(status_code=403, detail="Bu konuşmaya erişiminiz yok")
    require_unlocked(db, user.id, conversation_id, x_eris_dm_vault)
    family = db.scalar(select(Family).where(Family.chat_conversation_id == conversation_id))
    family_name = family.name if family and not family.closed else None
    avatar_url = f'/families/{family.id}/avatar' if family_name and db.get(FamilyVisual, family.id) else None
    if conversation.type == 'group':
        from .group_models import MessageGroup
        group = db.get(MessageGroup, conversation_id)
        if group and group.image:
            avatar_url = f'/message-groups/{conversation_id}/image'
    else:
        group = None
    from .nobility_follow_appearance import royal_appearance_map

    royal = royal_appearance_map(
        db, user.id,
        [m.user_id for m in conversation.members]
    )

    member_details = []
    for member in conversation.members:
        member_user = db.get(User, member.user_id)
        member_details.append({"user_id": member.user_id,
            "nickname": member_user.nickname if member_user else None,
            "avatar": member_user.avatar if member_user else None,
            "avatar_asset": member_user.avatar_asset if member_user else None,
            "frame_asset": _welcome_key(db, member_user, "frame"),
            "nobility": royal.get(member.user_id)})
    return {"id": conversation.id, "type": "family" if family_name else conversation.type,
        "created_at": conversation.created_at, "members": member_details, "avatar_url": avatar_url,
        "name": (family_name + " aile sohbeti") if family_name else (group.name if group else "LidyaChat" if conversation.type == "welcome" else None)}


def _message_notifications_allowed(db: Session, recipient_id: str, conversation_id: str) -> bool:
    return notification_policy.allowed(db, recipient_id, conversation_id)


ConversationMuteUpdate = notification_policy.MuteUpdate


@app.get("/v1/conversations/{conversation_id}/notifications")
def conversation_notifications(conversation_id: str, x_eris_dm_vault: str | None = Header(default=None),
                               db: Session = Depends(get_db), user: User = Depends(current_user)):
    message_tools.access(db, conversation_id, user.id, x_eris_dm_vault)
    return notification_policy.state(db, user.id, conversation_id)


@app.put("/v1/conversations/{conversation_id}/notifications")
def set_conversation_notifications(conversation_id: str, payload: ConversationMuteUpdate,
                                   x_eris_dm_vault: str | None = Header(default=None),
                                   db: Session = Depends(get_db), user: User = Depends(current_user)):
    message_tools.access(db, conversation_id, user.id, x_eris_dm_vault)
    return notification_policy.update(db, user.id, conversation_id, payload)


def _dm_request_gate(db: Session, sender_id: str, conversation_id: str, *, first_text: bool = False) -> bool:
    """Return True when the first text must become a request; reject later sends.

    Lock the sender row to serialize concurrent first sends (including media/gifts).
    """
    if db.get(MessageGroup, conversation_id):
        return False
    db.scalar(select(User.id).where(User.id == sender_id).with_for_update())
    recipient_ids = list(db.scalars(select(ConversationMember.user_id).where(
        ConversationMember.conversation_id == conversation_id,
        ConversationMember.user_id != sender_id)))
    if len(recipient_ids) != 1 or db.scalar(select(Family.id).where(Family.chat_conversation_id == conversation_id)):
        return False
    recipient_id = recipient_ids[0]
    setting = db.get(PrivateProfileSetting, recipient_id)
    if not setting or not setting.is_private:
        return False
    request = db.scalar(select(PrivateMessageRequest).where(
        PrivateMessageRequest.sender_id == sender_id,
        PrivateMessageRequest.recipient_id == recipient_id))
    if request and request.status == 'accepted':
        return False
    if request and request.status == 'rejected':
        raise HTTPException(403, 'Mesaj isteğiniz reddedildi.')
    if request:
        raise HTTPException(403, 'Karşı tarafın mesaj isteğinizi kabul etmesini bekleyiniz.')
    if not first_text:
        raise HTTPException(403, 'Gizli profile önce bir metin mesaj isteği göndermelisiniz.')
    db.add(PrivateMessageRequest(sender_id=sender_id, recipient_id=recipient_id,
        conversation_id=conversation_id, status='pending'))
    db.add(Notification(user_id=recipient_id, kind='message_request', title='Mesaj İsteği',
        body='Yeni bir mesaj isteğiniz var.'))
    db.flush()
    return True


@app.post("/v1/messages/{conversation_id}", response_model=MessageOut)
@database_task
async def create_message(conversation_id: str, payload: MessageCreate, background_tasks: BackgroundTasks, x_eris_dm_vault: str | None = Header(default=None), db: Session = Depends(get_db), user: User = Depends(current_user)) -> MessageOut:
    repo = ConversationRepository(db)
    if not repo.get(conversation_id):
        raise HTTPException(status_code=404, detail="Konuşma bulunamadı")
    if not repo.is_member(conversation_id, user.id):
        if repo.get(conversation_id).type == "welcome":
            raise HTTPException(status_code=400, detail="Bu konuşmaya yanıt verilemez")
        raise HTTPException(status_code=403, detail="Bu konuşmaya mesaj gönderemezsiniz")
    if repo.get(conversation_id).type == "welcome":
        raise HTTPException(status_code=400, detail="Bu sistem sohbetine yanıt gönderilemez.")
    group_policy.require_write(db, conversation_id, user.id)
    require_unlocked(db, user.id, conversation_id, x_eris_dm_vault)
    require_feature(db, user.id, [] if db.get(MessageGroup, conversation_id) else [member_id for member_id in repo.members(conversation_id) if member_id != user.id])
    is_family_conversation = db.scalar(select(Family.id).where(Family.chat_conversation_id == conversation_id)) is not None
    if not is_family_conversation and not db.get(MessageGroup, conversation_id):
        recipient_ids = [member_id for member_id in repo.members(conversation_id) if member_id != user.id]
        if len(recipient_ids) == 1:
            target_id = recipient_ids[0]
            if db.scalar(select(UserBlock.id).where(UserBlock.blocker_id == target_id, UserBlock.blocked_id == user.id)):
                raise HTTPException(status_code=403, detail="Bu kullanıcı tarafından engellendiniz.")
            if db.scalar(select(UserBlock.id).where(UserBlock.blocker_id == user.id, UserBlock.blocked_id == target_id)):
                raise HTTPException(status_code=403, detail="Bu kullanıcıyı engellediniz.")
        for recipient_id in recipient_ids:
            restriction = db.get(DirectMessageRestriction, recipient_id)
            unlocked = db.scalar(select(DirectMessageUnlock.id).where(DirectMessageUnlock.owner_id == recipient_id,
                DirectMessageUnlock.sender_id == user.id))
            if restriction and restriction.enabled and not unlocked:
                required_key = _active_restriction_gift(restriction.gift_key)
                gift_price = GIFT_CATALOG[required_key]
                raise HTTPException(status_code=402, detail=f"Bu kullanıcı mesajları hediye ile kısıtlamış. Devam etmek için {required_key} ({gift_price} Lidya) göndermelisin.")
    first_private_request = False if db.get(MessageGroup, conversation_id) else _dm_request_gate(db, user.id, conversation_id, first_text=True)
    try:
        message = message_tools.create_text(db, conversation_id, user.id, payload.text, payload.reply_to_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    event = {
        "type": "dm_message",
        "conversation_id": conversation_id,
        "message_id": message.id,
        "sender_id": user.id,
        "sender_nickname": user.nickname,
        "text": message.text,
        "has_reply": payload.reply_to_id is not None,
        "created_at": message.created_at.isoformat() if message.created_at else None,
    }
    push_recipients = []
    for member_id in repo.members(conversation_id):
        if member_id != user.id and _message_notifications_allowed(db, member_id, conversation_id):
            db.add(Notification(user_id=member_id, kind="dm_message", title=user.nickname,
                body="Kilitli sohbette yeni mesaj" if (_folder(db, member_id, conversation_id) and _folder(db, member_id, conversation_id).locked) else payload.text[:180]))
            push_recipients.append(member_id)
        if not first_private_request:
            await _send_dm_event(db, member_id, event)
    db.commit()
    if not first_private_request:
        for recipient_id in push_recipients:
            background_tasks.add_task(
                push_sender.send_dm_push_background,
                recipient_id,
                conversation_id,
            )
    return _message_out(db, message, user.id)


@app.get("/v1/messages/{conversation_id}", response_model=list[MessageOut])
@database_task
async def list_messages(conversation_id: str, limit: int = Query(default=100, ge=1, le=200), offset: int = Query(default=0, ge=0), x_eris_dm_vault: str | None = Header(default=None), db: Session = Depends(get_db), user: User = Depends(current_user)) -> list[MessageOut]:
    repo = ConversationRepository(db)
    if not repo.get(conversation_id):
        raise HTTPException(status_code=404, detail="Konuşma bulunamadı")
    if not repo.is_member(conversation_id, user.id):
        if repo.get(conversation_id).type == "welcome":
            raise HTTPException(status_code=400, detail="Bu konuşmaya yanıt verilemez")
        raise HTTPException(status_code=403, detail="Bu konuşmaya erişim yok")
    require_unlocked(db, user.id, conversation_id, x_eris_dm_vault)
    state = db.scalar(select(ConversationReadState).where(ConversationReadState.conversation_id == conversation_id, ConversationReadState.user_id == user.id))
    messages = MessageService(MessageRepository(db)).list(conversation_id, limit=limit, offset=offset)
    if offset == 0:
        db.scalar(select(User.id).where(User.id == user.id).with_for_update())
        if dm_inbox.clear_manual_unread(db, user.id, conversation_id):
            db.commit()
    latest_incoming = max((m.id for m in messages if m.sender_id != user.id), default=0)
    if latest_incoming and (state is None or latest_incoming > state.last_read_message_id):
        if state is None:
            state = ConversationReadState(conversation_id=conversation_id, user_id=user.id, last_read_message_id=latest_incoming)
            db.add(state)
        else:
            state.last_read_message_id = max(state.last_read_message_id, latest_incoming)
        db.commit()
        for member_id in repo.members(conversation_id):
            if member_id != user.id:
                await manager.send_user(member_id, {"type":"dm_read", "conversation_id":conversation_id,
                    "reader_id":user.id, "read_up_to":latest_incoming})
    context = message_context(db, messages, user.id)
    return [_message_out(db, message, user.id, context) for message in messages if message.id not in context['hidden']]


def _message_out(db: Session, message: Message, viewer_id: str, context=None) -> dict:
    context = context if context is not None else message_context(db, [message], viewer_id)
    sender=context.get('senders',{}).get(message.sender_id)
    # LIDYACHAT_WELCOME_IDENTITY_V3
    is_system = str(message.conversation_id).startswith("welcome:")
    pinned = message.id in context['pinned']
    gift = context['gifts'].get(message.id)
    media = context['media'].get(message.id)
    attachment=context.get('attachments',{}).get(message.id)
    return {"id": message.id, "conversation_id": message.conversation_id, "sender_id": message.sender_id,
        "sender_nobility":None if is_system else context.get("royal",{}).get(message.sender_id),
        "sender_nickname":"LidyaChat" if is_system else (sender.nickname if sender else "Silinmiş kullanıcı"),
        "sender_avatar":None if is_system else (sender.avatar if sender else None), "sender_avatar_asset":"/assets/lidyachat-system-avatar.png?v=welcome-v3" if is_system else (sender.avatar_asset if sender else None),
        "sender_frame_asset":None if is_system else (_welcome_key(db, sender, "frame")), "bubble_asset":None if is_system else context.get("bubbles",{}).get(message.sender_id),
        **context.get("details",{}).get(message.id,{}),
        **context.get("actions",{}).get(message.id,{}),
        "text": message.text, "created_at": message.created_at,
        "is_read": not is_system and message.sender_id == viewer_id and context.get("receipts",{}).get(message.id,{}).get("is_read",bool(context["read"] >= message.id)),
        "read_count":context.get("receipts",{}).get(message.id,{}).get("read_count"),
        "recipient_count":context.get("receipts",{}).get(message.id,{}).get("recipient_count"),
        "poll":context.get("polls",{}).get(message.id),
        "is_starred":message.id in context.get("starred",set()),
        "is_pinned": pinned, "gift_key": gift.gift_key if gift else None,
        "gift_id": GIFT_META.get(gift.gift_key, {}).get("id") if gift else None,
        "gift_image_url": GIFT_META[gift.gift_key]["image_url"] if gift and gift.gift_key in GIFT_META else None,
        "gift_price": gift.unit_price if gift else None,
        "gift_quantity": int((__import__("re").search(r"[×x](\d+)", message.text or "") or [None, "1"])[1]) if gift else None,
        "gift_received": gift.recipient_amount if gift else None,
        "caption":message_captions.extract(message.text, media.media_type if media and not media.temporary else None, attachment.filename if attachment else None),
        "media_name":attachment.filename if attachment else None, "media_size":attachment.size_bytes if attachment else None,
        "media_type": media.media_type if media else None,
        "media_url": f"/messages/{message.conversation_id}/{message.id}/media" if media else None,
        "protected_message":bool(message.expires_at or (media and media.temporary)),
        "temporary": bool(media and media.temporary), "view_seconds": media.view_seconds if media else None,
        "expires_at": media.expires_at if media else None}


def _require_message_media_access(db,conversation_id,user,x_eris_dm_vault):
    if not ConversationRepository(db).is_member(conversation_id, user.id):
        raise HTTPException(status_code=403, detail="Bu konuşmaya erişiminiz yok")
    require_unlocked(db, user.id, conversation_id, x_eris_dm_vault)
    require_feature(db, user.id, [] if db.get(MessageGroup, conversation_id) else [uid for uid in ConversationRepository(db).members(conversation_id) if uid != user.id])
    conversation = db.get(Conversation, conversation_id, populate_existing=True)
    if conversation and not db.get(MessageGroup, conversation_id) and not db.scalar(select(Family.id).where(Family.chat_conversation_id == conversation_id)):
        recipient_ids = list(db.scalars(select(ConversationMember.user_id).where(
            ConversationMember.conversation_id == conversation_id,
            ConversationMember.user_id != user.id,
        )))
        if len(recipient_ids) == 1:
            target_id = recipient_ids[0]
            if db.scalar(select(UserBlock.id).where(UserBlock.blocker_id == target_id, UserBlock.blocked_id == user.id)):
                raise HTTPException(status_code=403, detail="Bu kullanıcı tarafından engellendiniz.")
            if db.scalar(select(UserBlock.id).where(UserBlock.blocker_id == user.id, UserBlock.blocked_id == target_id)):
                raise HTTPException(status_code=403, detail="Bu kullanıcıyı engellediniz.")
    _dm_request_gate(db, user.id, conversation_id)
    if not conversation or conversation.type == "welcome": raise HTTPException(status_code=400, detail="Bu konuşmaya medya gönderilemez")
    return conversation


@app.post("/v1/messages/{conversation_id}/media", status_code=201, response_model=MessageOut)
@database_task
async def send_message_media(conversation_id: str, file: UploadFile = File(...), media_type: str = Form(...),
    view_seconds: int = Form(default=0), caption: str = Form(default="", max_length=1000), x_eris_dm_vault: str | None = Header(default=None), db: Session = Depends(get_db), user: User = Depends(current_user)) -> MessageOut:
    conversation=_require_message_media_access(db,conversation_id,user,x_eris_dm_vault)
    if media_type not in {"image", "voice", "video", "document"}: raise HTTPException(status_code=400, detail="Geçersiz medya türü")
    caption=message_captions.clean(caption,media_type,view_seconds)
    if media_type == "image":
        if file.content_type not in {"image/jpeg", "image/png", "image/webp", "image/gif"}:
            raise HTTPException(status_code=415, detail="JPG, PNG, WEBP veya GIF fotoğrafı seçin")
        if view_seconds not in {0, 10, 20, 30}: raise HTTPException(status_code=400, detail="Fotoğraf süresi 10, 20 veya 30 saniye olmalı")
    elif media_type == "voice":
        if (file.content_type or "").split(";", 1)[0].strip().lower() not in {"audio/webm", "audio/mp4", "audio/mpeg", "audio/ogg", "audio/wav", "audio/x-wav"}:
            raise HTTPException(status_code=415, detail="Desteklenmeyen ses biçimi")
        if view_seconds != 0: raise HTTPException(status_code=400, detail="Ses kaydı süreli olamaz")
    elif view_seconds != 0:raise HTTPException(400,"Video ve belgeler süreli gönderilemez.")
    limit=message_attachments.VIDEO_LIMIT if media_type=="video" else message_attachments.DOCUMENT_LIMIT if media_type=="document" else 12*1024*1024
    data = await file.read(limit+1)
    if not data or len(data)>limit:raise HTTPException(413,f"Dosya en fazla {limit//(1024*1024)} MB olabilir.")
    filename=message_attachments.safe_name(file.filename,"fotoğraf.jpg" if media_type=="image" else "ses.webm")
    mime_type=(file.content_type or "application/octet-stream").split(";",1)[0].strip().lower()
    if media_type=="video":filename,mime_type=message_attachments.validate_video(data,mime_type,file.filename)
    elif media_type=="document":filename,mime_type=message_attachments.validate_document(data,file.filename)
    if media_type == "image":
        valid = data.startswith((b"\xff\xd8\xff", b"\x89PNG\r\n\x1a\n", b"GIF87a", b"GIF89a")) or (data.startswith(b"RIFF") and data[8:12] == b"WEBP")
        if not valid: raise HTTPException(status_code=415, detail="Fotoğraf dosyası okunamadı")
    elif media_type=="voice" and not (data.startswith(b"OggS") or data.startswith(b"RIFF") or data.startswith(b"ID3") or data[0:1] == b"\x1a" or (len(data) > 8 and data[4:8] == b"ftyp")):
        raise HTTPException(status_code=415, detail="Ses dosyası okunamadı")
    db.expire_all()
    conversation=_require_message_media_access(db,conversation_id,user,x_eris_dm_vault)
    group_policy.require_write(db, conversation_id, user.id)
    temporary = media_type == "image" and view_seconds > 0
    message = Message(conversation_id=conversation_id, sender_id=user.id, text=message_captions.text(media_type,filename,caption))
    if conversation.type == 'dm' and conversation.is_ephemeral:
        message.expires_at = datetime.now(timezone.utc) + timedelta(hours=24)
    db.add(message); db.flush()
    db.add(MessageAttachment(message_id=message.id,filename=filename,size_bytes=len(data)))
    db.add(MessageMedia(message_id=message.id, media_type=media_type, mime_type=mime_type,
        data=data, temporary=temporary, view_seconds=view_seconds if temporary else None))
    for member_id in ConversationRepository(db).members(conversation_id):
        if member_id != user.id and _message_notifications_allowed(db, member_id, conversation_id): db.add(Notification(user_id=member_id, kind="dm_message", title=user.nickname,
            body="Sana süreli fotoğraf gönderdi." if temporary else {"image":"Sana bir fotoğraf gönderdi.","voice":"Sana sesli mesaj gönderdi.","video":"Sana bir video gönderdi.","document":"Sana bir belge gönderdi."}[media_type]))
    db.commit(); db.refresh(message)
    event = {"type":"dm_message", "conversation_id":conversation_id, "message_id":message.id,
        "sender_id":user.id, "sender_nickname":user.nickname, "text":message.text,
        "caption":caption or None, "media_name":filename,"media_size":len(data),
        "media_type":media_type, "temporary":temporary, "view_seconds":view_seconds if temporary else None,
        "media_url":f"/messages/{conversation_id}/{message.id}/media", "created_at":message.created_at.isoformat() if message.created_at else None}
    for member_id in ConversationRepository(db).members(conversation_id): await _send_dm_event(db, member_id, event)
    return _message_out(db, message, user.id)


def _blur_temporary_photo(data: bytes) -> bytes:
    with Image.open(BytesIO(data)) as source:
        if source.width * source.height > 24_000_000:
            raise ValueError("Fotoğraf boyutu önizleme için fazla büyük")
        source.seek(0)
        source.thumbnail((96, 96))
        frame = source.convert("RGB").filter(ImageFilter.GaussianBlur(radius=12))
        output = BytesIO()
        frame.save(output, format="JPEG", quality=48, optimize=True)
        return output.getvalue()


def _temporary_photo_expired_for_viewer(media, message, user, now: datetime | None = None) -> bool:
    now = now or datetime.now(timezone.utc)
    return bool(media.temporary and media.expires_at and message_tools.utc(media.expires_at) <= now and user.id != message.sender_id)


@app.get("/v1/messages/{conversation_id}/{message_id}/media")
def get_message_media(conversation_id: str, message_id: int, preview: bool = Query(default=False), thumbnail: bool = Query(default=False), x_eris_dm_vault: str | None = Header(default=None), db: Session = Depends(get_db), user: User = Depends(current_user)):
    if not ConversationRepository(db).is_member(conversation_id, user.id): raise HTTPException(status_code=403, detail="Bu konuşmaya erişiminiz yok")
    require_unlocked(db, user.id, conversation_id, x_eris_dm_vault)
    if db.scalar(select(MessageHidden.id).where(MessageHidden.message_id == message_id, MessageHidden.user_id == user.id)):
        raise HTTPException(404, "Medya bulunamadı")
    media = db.get(MessageMedia, message_id)
    message = db.get(Message, message_id)
    if not media or not message or message.conversation_id != conversation_id: raise HTTPException(status_code=404, detail="Medya bulunamadı")
    if message.expires_at and message_tools.utc(message.expires_at)<=datetime.now(timezone.utc):raise HTTPException(410,"Bu mesajın süresi doldu.")
    if _temporary_photo_expired_for_viewer(media, message, user):
        raise HTTPException(status_code=410, detail="Süreli fotoğrafın görüntüleme süresi doldu")
    if media.data is None: raise HTTPException(status_code=410, detail="Fotoğraf artık kullanılamıyor")
    if thumbnail:
        if media.media_type!='image' or media.temporary:raise HTTPException(400,'Bu medya için küçük görsel kullanılamaz.')
        try:
            from PIL import ImageOps
            with Image.open(BytesIO(media.data)) as source:
                if source.width*source.height>24_000_000:raise ValueError()
                source=ImageOps.exif_transpose(source);source.thumbnail((320,320));output=BytesIO();source.convert('RGB').save(output,'JPEG',quality=72)
            return Response(content=output.getvalue(),media_type='image/jpeg',headers=message_attachments.content_headers(media,None))
        except Exception:raise HTTPException(415,'Küçük görsel oluşturulamadı.')
    if preview and media.temporary:
        if media.media_type != "image": raise HTTPException(status_code=400, detail="Önizleme yalnızca fotoğraf içindir")
        try:
            blurred = _blur_temporary_photo(media.data)
        except Exception as exc:
            logger.warning("Temporary photo preview failed for message %s: %s", message_id, exc)
            raise HTTPException(status_code=415, detail="Fotoğraf önizlemesi oluşturulamadı") from exc
        return Response(content=blurred, media_type="image/jpeg",
            headers={"Cache-Control":"private, no-store, max-age=0", "Pragma":"no-cache",
                "X-Content-Type-Options":"nosniff", "X-Erischat-Preview":"blurred"})
    countdown = 0
    if media.temporary and user.id != message.sender_id:
        now = datetime.now(timezone.utc)
        if media.viewed_at is None:
            media.viewed_at = now
            media.expires_at = now + timedelta(seconds=media.view_seconds or 10)
            db.commit()
        countdown = max(0, int((message_tools.utc(media.expires_at) - now).total_seconds()))
    return Response(content=media.data, media_type=media.mime_type,
        headers={**message_attachments.content_headers(media,db.get(MessageAttachment,message_id)),"X-Erischat-Expires-In":str(countdown)})


async def _read_social_upload(file: UploadFile, video_limit: int):
    mime = (file.content_type or "").split(";", 1)[0].strip().lower()
    images = {
        "image/jpeg": (b"\xff\xd8\xff",),
        "image/png": (b"\x89PNG\r\n\x1a\n",),
        "image/gif": (b"GIF87a", b"GIF89a"),
        "image/webp": (b"RIFF",),
    }
    if mime in images:
        limit = 10 * 1024 * 1024
    elif mime in {"video/mp4", "video/webm"}:
        limit = video_limit
    else:
        raise HTTPException(status_code=415, detail="JPG, PNG, WEBP, GIF, MP4 veya WEBM seçin")
    data = await file.read(limit + 1)
    if not data or len(data) > limit:
        raise HTTPException(status_code=413, detail=f"Medya dosyası en fazla {limit // (1024 * 1024)} MB olabilir")
    if mime in images:
        valid = any(data.startswith(prefix) for prefix in images[mime])
        if mime == "image/webp":
            valid = valid and data[8:12] == b"WEBP"
    elif mime == "video/mp4":
        valid = b"ftyp" in data[:16]
    else:
        valid = data.startswith(b"\x1a\x45\xdf\xa3")
    if not valid:
        raise HTTPException(status_code=415, detail="Medya dosyası okunamadı")
    if mime.startswith("video/"):
        await run_in_threadpool(validate_social_video, data)
    return mime, data


@app.get("/v1/users/{user_id}/posts")
def public_profile_posts(user_id: str, limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0), db: Session = Depends(get_db),
    user: User = Depends(current_user)):
    target = db.get(User, user_id) or db.scalar(select(User).where(User.public_id == user_id))
    if not target or not target.is_active:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")
    if active_ban(db, target.id): return []
    is_owner = target.id == user.id
    if not is_owner and db.scalar(select(UserBlock.id).where(or_(
        and_(UserBlock.blocker_id == user.id, UserBlock.blocked_id == target.id),
        and_(UserBlock.blocker_id == target.id, UserBlock.blocked_id == user.id)))):
        raise HTTPException(status_code=404, detail="Gönderiler bulunamadı")
    follows = bool(db.scalar(select(UserFollow.id).where(
        UserFollow.follower_id == user.id, UserFollow.following_id == target.id
    )))
    query = select(SocialPost, SocialPost.image_bytes.is_not(None).label('has_image')).where(SocialPost.user_id == target.id)
    query = query.where(
        SocialPost.audience != "family",
        SocialPost.family_id.is_(None),
    )
    if not is_owner:
        query = query.where(SocialPost.is_hidden.is_(False))
        query = query.where(SocialPost.audience.in_(["public", "followers"]) if follows
                            else SocialPost.audience == "public")
    rows = list(db.execute(query.order_by(
        SocialPost.is_pinned.desc(), SocialPost.created_at.desc(), SocialPost.id.desc()
    ).offset(offset).limit(limit)))
    return [{
        "id": post.id, "user_id": target.id, "nickname": target.nickname,
        "avatar": target.avatar, "avatar_asset": target.avatar_asset,
        "caption": post.caption, "created_at": post.created_at,
        "updated_at": post.updated_at, "mime_type": post.mime_type,
        "has_image": has_image,
        "media_url": f"/posts/{post.id}/media" if has_image else None,
        "is_mine": is_owner, "is_hidden": bool(getattr(post, "is_hidden", False)),
        "is_pinned": bool(post.is_pinned),
    } for post, has_image in rows]


@app.get("/v1/posts/feed")
def list_social_feed(mode: str = Query(default="for-you", pattern="^(for-you|following|recent)$"),
    limit: int = Query(default=30, ge=1, le=100), offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db), user: User = Depends(current_user)):
    return explore_feed.feed_page(db,user,mode=mode,limit=limit,offset=offset)['items']


@app.get("/v1/me/posts")
def list_my_social_posts(limit: int = Query(default=100, ge=1, le=200), offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = list(db.execute(select(SocialPost, SocialPost.image_bytes.is_not(None).label('has_image')).where(
        SocialPost.user_id == user.id,
        SocialPost.audience != "family",
        SocialPost.family_id.is_(None)
    )
        .order_by(SocialPost.is_pinned.desc(), SocialPost.created_at.desc(), SocialPost.id.desc()).offset(offset).limit(limit)))
    return [{"id": p.id, "user_id": user.id, "nickname": user.nickname, "avatar": user.avatar,
        "avatar_asset": user.avatar_asset, "caption": p.caption, "created_at": p.created_at,
        "updated_at": p.updated_at, "has_image": has_image, "mime_type": p.mime_type,
        "media_kind": "video" if (p.mime_type or "").startswith("video/") else "image",
        "media_url": f"/posts/{p.id}/media" if has_image else None,
        "audience": p.audience, "is_hidden": p.is_hidden, "is_pinned": bool(p.is_pinned), "is_mine": True} for p, has_image in rows]


@app.post("/v1/posts", status_code=201)
@database_task
async def create_social_post(caption: str = Form(default=""), file: UploadFile | None = File(default=None),
    audience: str = Form(default="public"),
    family_id: str | None = Form(default=None), db: Session = Depends(get_db), user: User = Depends(current_user)):
    require_chat_write(db,user.id)
    caption, audience = caption.strip(), audience.strip().lower()
    if audience not in {"public", "followers", "family"}:
        raise HTTPException(status_code=400, detail="Paylaşım hedef kitlesi geçersiz")
    if len(caption) > 2000: raise HTTPException(status_code=400, detail="Gönderi metni en fazla 2000 karakter olabilir")
    if not caption and file is None: raise HTTPException(status_code=400, detail="Metin veya medya ekleyin")
    mime, data = await _read_social_upload(file, 80 * 1024 * 1024) if file else (None, None)
    if audience == "family":
        from .platform_models import Family, FamilyMember

        if not family_id:
            raise HTTPException(400, "Aile bilgisi gerekli")

        allowed = db.scalar(
            select(FamilyMember.id)
            .join(Family, Family.id == FamilyMember.family_id)
            .where(
                FamilyMember.family_id == family_id,
                FamilyMember.user_id == user.id,
                Family.closed.is_(False)
            )
        )

        if not allowed:
            raise HTTPException(403, "Aile paylaşım yetkiniz yok")
    elif family_id is not None:
        raise HTTPException(400, "Geçersiz aile paylaşımı")

    check_public_media(
        db, user.id, "post", data, mime,
        public=audience == "public"
    )

    post = SocialPost(family_id=family_id, user_id=user.id, caption=caption, mime_type=mime, image_bytes=data, audience=audience)
    db.add(post); db.flush(); shop_expansion.record_event(db,user.id,'posts',post.id); db.commit(); db.refresh(post)
    return {"id": post.id, "user_id": user.id, "nickname": user.nickname, "avatar": user.avatar,
        "avatar_asset": user.avatar_asset, "caption": post.caption, "created_at": post.created_at,
        "updated_at": post.updated_at, "has_image": data is not None, "mime_type": mime,
        "media_kind": "video" if (mime or "").startswith("video/") else "image",
        "media_url": f"/posts/{post.id}/media" if data is not None else None,
        "audience": audience, "is_hidden": False, "is_mine": True}


@app.patch("/v1/posts/{post_id}")
@database_task
async def update_social_post(post_id: int, caption: str | None = Form(default=None),
    file: UploadFile | None = File(default=None), remove_image: bool = Form(default=False),
    audience: str | None = Form(default=None), is_hidden: bool | None = Form(default=None),
    db: Session = Depends(get_db), user: User = Depends(current_user)):
    require_chat_write(db,user.id)
    post = db.scalar(
        select(SocialPost)
        .where(SocialPost.id == post_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not post: raise HTTPException(status_code=404, detail="Gönderi bulunamadı")
    if post.user_id != user.id: raise HTTPException(status_code=403, detail="Yalnızca kendi gönderini düzenleyebilirsin")
    previous_audience = post.audience
    previous_hidden = post.is_hidden

    if caption is not None:
        caption = caption.strip()
        if len(caption) > 2000: raise HTTPException(status_code=400, detail="Metin en fazla 2000 karakter olabilir")
        post.caption = caption
    if post.audience == "family" or post.family_id is not None:
        _social_access(db, post_id, user)
        if audience is not None and audience != "family":
            raise HTTPException(
                status_code=400,
                detail="Aile gönderisinin hedef kitlesi değiştirilemez",
            )
        audience = None

    if audience is not None:
        if audience not in {"public", "followers"}: raise HTTPException(status_code=400, detail="Hedef kitle geçersiz")
        post.audience = audience
    if is_hidden is not None: post.is_hidden = is_hidden
    if remove_image: post.image_bytes = None; post.mime_type = None
    if file is not None:
        new_mime, new_data = await _read_social_upload(
            file, 80 * 1024 * 1024
        )

        check_public_media(
            db, user.id, "post",
            new_data, new_mime,
            public=(
                post.audience == "public"
                and post.family_id is None
                and not post.is_hidden
            )
        )

        post.mime_type = new_mime
        post.image_bytes = new_data

    elif (
        post.audience == "public"
        and post.family_id is None
        and not post.is_hidden
        and (
            previous_audience != "public"
            or previous_hidden
        )
    ):
        check_public_media(
            db, user.id, "post",
            post.image_bytes, post.mime_type
        )
    if not post.caption and post.image_bytes is None:
        raise HTTPException(status_code=400, detail="Gönderide metin veya medya kalmalı")
    post.updated_at = datetime.now(timezone.utc)
    db.commit(); db.refresh(post)
    return {"id": post.id, "user_id": user.id, "nickname": user.nickname, "avatar": user.avatar,
        "avatar_asset": user.avatar_asset, "caption": post.caption, "created_at": post.created_at,
        "updated_at": post.updated_at, "has_image": post.image_bytes is not None, "mime_type": post.mime_type,
        "media_kind": "video" if (post.mime_type or "").startswith("video/") else "image",
        "media_url": f"/posts/{post.id}/media" if post.image_bytes is not None else None,
        "audience": post.audience, "is_hidden": post.is_hidden, "is_mine": True}



# DA Explore Moderation V1
class DAExploreRemoveInput(BaseModel):
    reason: str = Field(min_length=3, max_length=2000)


def _da_explore_allowed(db, user, lock=False):
    if not user.is_active:
        return False

    query = select(AdminRole).where(
        AdminRole.user_id == user.id
    ).execution_options(populate_existing=True)

    if lock:
        query = query.with_for_update()

    role = db.scalar(query)

    return bool(role and role.role == "DA")


@app.get("/v1/admin/explore/moderation")
def da_explore_capability(
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    response.headers["Cache-Control"] = "no-store"
    response.headers["Vary"] = "Authorization"

    return {
        "can_remove_post": _da_explore_allowed(db, user)
    }


@app.post("/v1/admin/explore/posts/{post_id}/remove")
def da_explore_remove(
    post_id: int,
    payload: DAExploreRemoveInput,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    import json

    if not _da_explore_allowed(db, user, lock=True):
        raise HTTPException(403, "DA yetkisi gerekli")

    reason = payload.reason.strip()

    if len(reason) < 3:
        raise HTTPException(422, "Silme nedeni gerekli")

    post = db.scalar(
        select(SocialPost)
        .where(SocialPost.id == post_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )

    if (
        not post
        or post.family_id is not None
        or post.audience not in {"public", "followers"}
        or post.is_hidden
    ):
        raise HTTPException(404, "Gonderi bulunamadi")

    _social_access(db, post_id, user)

    db.add(AdminAuditLog(
        admin_id=user.id,
        action="explore_post_remove",
        target_user_id=post.user_id,
        target_id=str(post.id),
        details=json.dumps({
            "actor_role": "DA",
            "reason": reason,
            "post_id": post.id,
            "audience": post.audience,
        }, ensure_ascii=False),
    ))

    db.delete(post)
    db.commit()

    return {"deleted": True, "post_id": post_id}


@app.delete("/v1/posts/{post_id}")
def delete_social_post(post_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    post = db.get(SocialPost, post_id)
    if not post: raise HTTPException(status_code=404, detail="Gönderi bulunamadı")
    if post.user_id != user.id: raise HTTPException(status_code=403, detail="Yalnızca kendi gönderini silebilirsin")
    db.delete(post); db.commit()
    return {"deleted": True, "post_id": post_id}


@app.put("/v1/posts/{post_id}/pin")
def pin_social_post(post_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    # Serialize competing pin requests for the same profile.
    db.scalar(select(User).where(User.id == user.id).with_for_update().execution_options(populate_existing=True))
    post = db.get(SocialPost, post_id)
    if post and (
        post.audience == "family"
        or post.family_id is not None
    ):
        raise HTTPException(
            status_code=404,
            detail="Gönderi bulunamadı"
        )
    if not post: raise HTTPException(status_code=404, detail="Gönderi bulunamadı")
    if post.user_id != user.id: raise HTTPException(status_code=403, detail="Yalnızca kendi gönderini sabitleyebilirsin")
    db.execute(update(SocialPost).where(SocialPost.user_id == user.id, SocialPost.is_pinned.is_(True)).values(is_pinned=False, updated_at=datetime.now(timezone.utc)))
    post.updated_at = datetime.now(timezone.utc)
    post.is_pinned = True
    db.commit()
    return {"id": post.id, "is_pinned": True}


@app.delete("/v1/posts/{post_id}/pin")
def unpin_social_post(post_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    post = db.get(SocialPost, post_id)
    if post and (
        post.audience == "family"
        or post.family_id is not None
    ):
        raise HTTPException(
            status_code=404,
            detail="Gönderi bulunamadı"
        )
    if not post: raise HTTPException(status_code=404, detail="Gönderi bulunamadı")
    if post.user_id != user.id: raise HTTPException(status_code=403, detail="Yalnızca kendi gönderinin sabitlemesini kaldırabilirsin")
    post.updated_at = datetime.now(timezone.utc)
    post.is_pinned = False
    db.commit()
    return {"id": post.id, "is_pinned": False}


@app.get("/v1/posts/{post_id}/media")
def get_social_post_media(post_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    post = _social_access(db, post_id, user)
    if post.image_bytes is None or not post.mime_type:
        raise HTTPException(status_code=404, detail="Gönderi medyası bulunamadı")
    return Response(content=post.image_bytes, media_type=post.mime_type,
        headers={"Cache-Control":"private, no-store, max-age=0", "Pragma":"no-cache", "X-Content-Type-Options":"nosniff"})




class SocialCommentInput(BaseModel):
    expected_body: str | None = Field(default=None, max_length=1000)
    body: str = Field(min_length=1, max_length=1000)
    parent_id: int | None = None


def _social_access(db: Session, post_id: int, viewer: User) -> SocialPost:
    post = db.get(SocialPost, post_id)
    author = db.get(User, post.user_id) if post else None
    if not post or not author or not author.is_active or active_ban(db, author.id):
        raise HTTPException(status_code=404, detail="Gönderi bulunamadı")
    if post.audience == "family" or post.family_id is not None:
        from .platform_models import Family, FamilyMember

        allowed = (
            post.audience == "family"
            and post.family_id is not None
            and db.scalar(
                select(FamilyMember.id)
                .join(Family, Family.id == FamilyMember.family_id)
                .where(
                    FamilyMember.family_id == post.family_id,
                    FamilyMember.user_id == viewer.id,
                    Family.closed.is_(False),
                )
            )
        )

        if not allowed:
            raise HTTPException(
                status_code=404,
                detail="Gönderi bulunamadı",
            )

    if post.user_id != viewer.id:
        blocked = db.scalar(select(UserBlock.id).where(or_(
            and_(UserBlock.blocker_id == viewer.id, UserBlock.blocked_id == post.user_id),
            and_(UserBlock.blocker_id == post.user_id, UserBlock.blocked_id == viewer.id))))
        follows = db.scalar(select(UserFollow.id).where(
            UserFollow.follower_id == viewer.id, UserFollow.following_id == post.user_id))
        if blocked or post.is_hidden or (post.audience == "followers" and not follows):
            raise HTTPException(status_code=404, detail="Gönderi bulunamadı")
    return post


def _social_counts(db: Session, post_id: int, viewer_id: str) -> dict:
    return {
        "like_count": db.scalar(select(func.count()).select_from(SocialPostLike).where(
            SocialPostLike.post_id == post_id)) or 0,
        "comment_count": db.scalar(select(func.count()).select_from(SocialPostComment).where(
            SocialPostComment.post_id == post_id)) or 0,
        "liked_by_me": bool(db.get(SocialPostLike, (post_id, viewer_id))),
    }


@app.get("/v1/posts/{post_id}/engagement")
def social_post_engagement(post_id: int, db: Session = Depends(get_db),
    user: User = Depends(current_user)):
    _social_access(db, post_id, user)
    return _social_counts(db, post_id, user.id)


@app.post("/v1/posts/{post_id}/like")
def like_social_post(post_id: int, db: Session = Depends(get_db),
    user: User = Depends(current_user)):
    _social_access(db, post_id, user)
    if not db.get(SocialPostLike, (post_id, user.id)):
        db.add(SocialPostLike(post_id=post_id, user_id=user.id))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
    return _social_counts(db, post_id, user.id)


@app.delete("/v1/posts/{post_id}/like")
def unlike_social_post(post_id: int, db: Session = Depends(get_db),
    user: User = Depends(current_user)):
    _social_access(db, post_id, user)
    db.execute(delete(SocialPostLike).where(
        SocialPostLike.post_id == post_id, SocialPostLike.user_id == user.id))
    db.commit()
    return _social_counts(db, post_id, user.id)


def _social_comment_row(db: Session, item: SocialPostComment, viewer: User) -> dict:
    return explore_interactions.comment_rows(db, [item], viewer)[0]


@app.get("/v1/posts/{post_id}/comments")
def list_social_comments(post_id: int, limit: int = Query(default=100, ge=1, le=200),
    db: Session = Depends(get_db), user: User = Depends(current_user)):
    _social_access(db, post_id, user)
    items = list(db.scalars(explore_interactions.comments_query(post_id, user).order_by(
        SocialPostComment.is_pinned.desc(), SocialPostComment.created_at.asc(), SocialPostComment.id.asc()).limit(limit)))
    return explore_interactions.comment_rows(db, items, user)


@app.post("/v1/posts/{post_id}/comments", status_code=201)
def create_social_comment(post_id: int, payload: SocialCommentInput,
    db: Session = Depends(get_db), user: User = Depends(current_user)):
    require_chat_write(db,user.id)
    account_ban=active_ban(db,user.id)
    if account_ban:
        from .moderation import ban_until
        raise HTTPException(status_code=403,detail=ban_until(account_ban))
    _social_access(db, post_id, user)
    body = payload.body.strip()
    if not body:
        raise HTTPException(status_code=400, detail="Yorum boş olamaz")
    if payload.parent_id is not None:
        parent = explore_interactions.comment_access(db, post_id, payload.parent_id, user)
        if not parent or parent.post_id != post_id:
            raise HTTPException(status_code=404, detail="Yanıtlanacak yorum bulunamadı")
        parent_id = parent.parent_id or parent.id
    else:
        parent_id = None
    item = SocialPostComment(post_id=post_id, user_id=user.id, parent_id=parent_id, body=body)
    db.add(item); db.commit(); db.refresh(item)
    return _social_comment_row(db, item, user)


@app.patch("/v1/posts/{post_id}/comments/{comment_id}")
def edit_social_comment(post_id: int, comment_id: int, payload: SocialCommentInput,
    db: Session = Depends(get_db), user: User = Depends(current_user)):
    require_chat_write(db,user.id)
    _social_access(db, post_id, user)
    item = explore_interactions.comment_access(db, post_id, comment_id, user)
    if not item or item.post_id != post_id: raise HTTPException(status_code=404, detail="Yorum bulunamadı")
    if item.user_id != user.id: raise HTTPException(status_code=403, detail="Yalnızca kendi yorumunu düzenleyebilirsin")
    body = payload.body.strip()
    if not body: raise HTTPException(status_code=400, detail="Yorum boş olamaz")
    if payload.expected_body is not None:
        changed = db.execute(update(SocialPostComment).where(SocialPostComment.id == comment_id,
            SocialPostComment.body == payload.expected_body).values(body=body)).rowcount
        if changed != 1:
            db.rollback()
            raise HTTPException(409, "Yorum değişti; son halini yeniden açın.")
    item.body = body
    db.commit(); db.refresh(item)
    return _social_comment_row(db, item, user)


@app.put("/v1/posts/{post_id}/comments/{comment_id}/pin")
def pin_social_comment(post_id: int, comment_id: int,
    db: Session = Depends(get_db), user: User = Depends(current_user)):
    post = _social_access(db, post_id, user)
    if post.user_id != user.id:
        raise HTTPException(status_code=403, detail="Yalnızca kendi gönderindeki yorumu sabitleyebilirsin")
    db.scalar(select(SocialPost).where(SocialPost.id == post_id).with_for_update())
    item = explore_interactions.comment_access(db, post_id, comment_id, user)
    if not item or item.post_id != post_id:
        raise HTTPException(status_code=404, detail="Yorum bulunamadı")
    if item.parent_id is not None:
        raise HTTPException(422, "Yalnızca ana yorum sabitlenebilir.")
    db.execute(update(SocialPostComment).where(SocialPostComment.post_id == post_id).values(is_pinned=False))
    item.is_pinned = True
    db.commit()
    return {"id": comment_id, "is_pinned": True}


@app.delete("/v1/posts/{post_id}/comments/{comment_id}/pin")
def unpin_social_comment(post_id: int, comment_id: int,
    db: Session = Depends(get_db), user: User = Depends(current_user)):
    post = _social_access(db, post_id, user)
    if post.user_id != user.id:
        raise HTTPException(status_code=403, detail="Yalnızca kendi gönderindeki sabitlemeyi kaldırabilirsin")
    item = explore_interactions.comment_access(db, post_id, comment_id, user)
    if not item or item.post_id != post_id:
        raise HTTPException(status_code=404, detail="Yorum bulunamadı")
    item.is_pinned = False
    db.commit()
    return {"id": comment_id, "is_pinned": False}


@app.post("/v1/posts/{post_id}/comments/{comment_id}/like")
def like_social_comment(post_id: int, comment_id: int, db: Session = Depends(get_db),
    user: User = Depends(current_user)):
    _social_access(db, post_id, user)
    item = explore_interactions.comment_access(db, post_id, comment_id, user)
    if not item or item.post_id != post_id:
        raise HTTPException(status_code=404, detail="Yorum bulunamadı")
    if not db.get(SocialPostCommentLike, (comment_id, user.id)):
        db.add(SocialPostCommentLike(comment_id=comment_id, user_id=user.id))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
    return _social_comment_row(db, item, user)


@app.delete("/v1/posts/{post_id}/comments/{comment_id}/like")
def unlike_social_comment(post_id: int, comment_id: int, db: Session = Depends(get_db),
    user: User = Depends(current_user)):
    _social_access(db, post_id, user)
    item = explore_interactions.comment_access(db, post_id, comment_id, user)
    if not item or item.post_id != post_id:
        raise HTTPException(status_code=404, detail="Yorum bulunamadı")
    db.execute(delete(SocialPostCommentLike).where(
        SocialPostCommentLike.comment_id == comment_id,
        SocialPostCommentLike.user_id == user.id))
    db.commit()
    return _social_comment_row(db, item, user)



@app.delete("/v1/posts/{post_id}/comments/{comment_id}")
def delete_social_comment(post_id: int, comment_id: int,
    db: Session = Depends(get_db), user: User = Depends(current_user)):
    post = _social_access(db, post_id, user)
    item = explore_interactions.comment_access(db, post_id, comment_id, user)
    if not item or item.post_id != post_id:
        raise HTTPException(status_code=404, detail="Yorum bulunamadı")
    if post.user_id != user.id and item.user_id != user.id:
        raise HTTPException(status_code=403, detail="Yorumu silme yetkin yok")
    db.delete(item); db.commit()
    return {"deleted": True, **_social_counts(db, post_id, user.id)}


@app.get("/v1/stories")
def list_stories(limit: int = Query(default=100, ge=1, le=200), db: Session = Depends(get_db), user: User = Depends(current_user)):
    now = datetime.now(timezone.utc)
    db.execute(delete(SocialStory).where(SocialStory.expires_at <= now)); db.commit()
    following = set(db.scalars(select(UserFollow.following_id).where(UserFollow.follower_id == user.id)))
    visible_ids = following | {user.id}
    blocked = set(db.scalars(select(UserBlock.blocked_id).where(UserBlock.blocker_id == user.id)))
    blocked |= set(db.scalars(select(UserBlock.blocker_id).where(UserBlock.blocked_id == user.id)))
    rows = list(db.scalars(select(SocialStory).where(SocialStory.user_id.in_(visible_ids),
        SocialStory.expires_at > now, SocialStory.user_id.in_(explore_interactions.allowed_authors(user))).order_by(SocialStory.created_at.desc()).limit(limit)))
    ids = [r.id for r in rows]
    authors = {r.id:r for r in db.scalars(select(User).where(User.id.in_({r.user_id for r in rows})))}

    from .nobility_follow_appearance import royal_appearance_map

    royal = royal_appearance_map(
        db, user.id, authors.keys()
    )
    viewed_ids = set(db.scalars(select(SocialStoryView.story_id).where(SocialStoryView.story_id.in_(ids), SocialStoryView.viewer_id == user.id)))
    views = dict(db.execute(select(SocialStoryView.story_id, func.count()).where(SocialStoryView.story_id.in_(ids)).group_by(SocialStoryView.story_id)).all())
    likes = dict(db.execute(select(SocialStoryLike.story_id, func.count()).where(SocialStoryLike.story_id.in_(ids)).group_by(SocialStoryLike.story_id)).all())
    liked_ids = set(db.scalars(select(SocialStoryLike.story_id).where(SocialStoryLike.story_id.in_(ids), SocialStoryLike.user_id == user.id)))
    result = []
    for story in rows:
        author = authors.get(story.user_id)
        if not author or not author.is_active or author.id in blocked: continue
        viewed = story.user_id != user.id and story.id in viewed_ids
        count = int(views.get(story.id,0))
        result.append({"id": story.id, "user_id": author.id, "nickname": author.nickname,
            "avatar": author.avatar,
            "avatar_asset": author.avatar_asset,
            "frame_asset": _welcome_key(db, author, "frame"),
            "nobility": royal.get(author.id),
            "caption": story.caption,
            "created_at": story.created_at, "expires_at": story.expires_at, "viewed": viewed,
            "view_count": count, "like_count": int(likes.get(story.id,0)),
            "liked": story.id in liked_ids, "mime_type": story.mime_type,
            "media_kind": "video" if story.mime_type.startswith("video/") else "image",
            "media_url": f"/stories/{story.id}/media", "is_mine": story.user_id == user.id})
    return result


@app.post("/v1/stories", status_code=201)
@database_task
async def create_story(file: UploadFile = File(...), caption: str = Form(default=""),
    db: Session = Depends(get_db), user: User = Depends(current_user)):
    require_chat_write(db,user.id)
    mime, data = await _read_social_upload(file, 50 * 1024 * 1024)

    check_public_media(
        db, user.id, "story", data, mime
    )

    story = SocialStory(user_id=user.id, caption=caption.strip()[:300], mime_type=mime,
        image_bytes=data, expires_at=datetime.now(timezone.utc) + timedelta(hours=24))
    db.add(story); db.flush(); shop_expansion.record_event(db,user.id,'stories',story.id); db.commit(); db.refresh(story)
    return {"id": story.id, "user_id": user.id, "caption": story.caption, "created_at": story.created_at,
        "expires_at": story.expires_at, "mime_type": mime,
        "media_kind": "video" if mime.startswith("video/") else "image",
        "media_url": f"/stories/{story.id}/media", "view_count": 0, "viewed": False, "is_mine": True}


@app.get("/v1/stories/{story_id}/media")
def get_story_media(story_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    story = _visible_story(db, story_id, user)
    if story.image_bytes is None:raise HTTPException(410, 'Hikâye kaldırılmış.')
    if story.user_id != user.id and not db.scalar(select(SocialStoryView.id).where(
            SocialStoryView.story_id == story.id, SocialStoryView.viewer_id == user.id)):
        db.add(SocialStoryView(story_id=story.id, viewer_id=user.id))
        try:db.commit()
        except IntegrityError:
            db.rollback()
            if not db.scalar(select(SocialStoryView.id).where(SocialStoryView.story_id==story_id,SocialStoryView.viewer_id==user.id)):raise
    return Response(content=story.image_bytes, media_type=story.mime_type,
        headers={"Cache-Control":"private, no-store, max-age=0", "Pragma":"no-cache", "X-Content-Type-Options":"nosniff"})


@app.delete("/v1/stories/{story_id}")
def delete_story(story_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    story = db.get(SocialStory, story_id)
    if not story: raise HTTPException(status_code=404, detail="Story bulunamadı")
    if story.user_id != user.id: raise HTTPException(status_code=403, detail="Yalnızca kendi story'ni silebilirsin")
    db.delete(story); db.commit()
    return {"deleted": True, "story_id": story_id}


def _visible_story(db: Session, story_id: int, viewer: User) -> SocialStory:
    return explore_interactions.visible_story(db, story_id, viewer)


@app.post("/v1/stories/{story_id}/like")
def toggle_story_like(story_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    story = _visible_story(db, story_id, user)
    like = db.get(SocialStoryLike, (story.id, user.id))
    if like: db.delete(like)
    else:
        db.add(SocialStoryLike(story_id=story.id, user_id=user.id))
        if story.user_id != user.id:
            db.add(Notification(user_id=story.user_id, kind="story_like", title=user.nickname,
                body="Story'ni beğendi."))
    db.commit()
    return {"liked": not bool(like), "like_count": int(db.scalar(select(func.count()).select_from(SocialStoryLike).where(SocialStoryLike.story_id == story.id)) or 0)}


@app.post("/v1/stories/{story_id}/reply", response_model=MessageOut)
@database_task
async def reply_to_story(story_id: int, text: str = Form(...), snapshot: UploadFile | None = File(default=None),
    db: Session = Depends(get_db), user: User = Depends(current_user)):
    story = _visible_story(db, story_id, user)
    require_feature(db, user.id, [story.user_id])
    text = text.strip()
    if not text or len(text) > 1000: raise HTTPException(status_code=400, detail="Yorum 1-1000 karakter olmalı")
    if story.user_id == user.id: raise HTTPException(status_code=400, detail="Kendi story'ne yorum gönderemezsin")
    conversation = ConversationRepository(db).find_direct([user.id, story.user_id])
    if not conversation:
        conversation_id = "dm_" + "_".join(sorted((user.id, story.user_id)))
        try: conversation = ConversationRepository(db).create_direct(conversation_id, [user.id, story.user_id])
        except IntegrityError:
            db.rollback()
            conversation = ConversationRepository(db).find_direct([user.id, story.user_id])
            if not conversation: raise HTTPException(status_code=409, detail="Konuşma açılamadı")
    image = story.image_bytes if story.mime_type.startswith("image/") else None
    mime = story.mime_type if image else "image/jpeg"
    if snapshot:
        if snapshot.content_type != "image/jpeg": raise HTTPException(status_code=415, detail="Story önizlemesi JPEG olmalı")
        image = await snapshot.read(1_500_001)
        if len(image) > 1_500_000 or not image.startswith(b"\xff\xd8\xff"):
            raise HTTPException(status_code=413, detail="Story önizlemesi geçersiz")
        mime = "image/jpeg"
    if image and len(image) > 1_500_000:
        try:
            with Image.open(BytesIO(image)) as source:
                source.thumbnail((640, 640))
                output = BytesIO(); source.convert("RGB").save(output, format="JPEG", quality=78)
                image, mime = output.getvalue(), "image/jpeg"
        except Exception: image = None
    message = Message(conversation_id=conversation.id, sender_id=user.id, text=f"[Story yanıtı #{story.id}] {text}")
    db.add(message); db.flush()
    if image: db.add(MessageMedia(message_id=message.id, media_type="image", mime_type=mime, data=image))
    if _message_notifications_allowed(db, story.user_id, conversation.id):
        locked_story_folder = _folder(db, story.user_id, conversation.id)
        db.add(Notification(user_id=story.user_id, kind="dm_message", title=user.nickname,
            body="Kilitli sohbette yeni mesaj" if locked_story_folder and locked_story_folder.locked else "Story'ne yorum yaptı: " + text[:100]))
    db.commit(); db.refresh(message)
    event = {"type":"dm_message", "conversation_id":conversation.id, "message_id":message.id,
        "sender_id":user.id, "sender_nickname":user.nickname, "text":message.text,
        "media_type":"image" if image else None,
        "media_url":f"/messages/{conversation.id}/{message.id}/media" if image else None,
        "created_at":message.created_at.isoformat() if message.created_at else None}
    await _send_dm_event(db, story.user_id, event); await _send_dm_event(db, user.id, event)
    return _message_out(db, message, user.id)


@app.post("/v1/messages/{conversation_id}/delete")
async def hide_messages(conversation_id: str, payload: dict, x_eris_dm_vault: str | None = Header(default=None), db: Session = Depends(get_db), user: User = Depends(current_user)):
    if not ConversationRepository(db).is_member(conversation_id, user.id):
        raise HTTPException(status_code=403, detail="Bu konuşmaya erişiminiz yok")
    require_unlocked(db, user.id, conversation_id, x_eris_dm_vault)
    scope = payload.get("scope", "me")
    if scope not in ("me", "everyone"):
        raise HTTPException(status_code=422, detail="Geçersiz silme kapsamı")
    all_messages = payload.get("all") is True
    ids = list(dict.fromkeys(int(value) for value in (payload.get("message_ids") or []) if str(value).isdigit()))
    if not all_messages and (not ids or len(ids) > 100):
        raise HTTPException(status_code=400, detail="1 ile 100 arasında mesaj seçin")
    if all_messages:
        ids = list(db.scalars(select(Message.id).where(Message.conversation_id == conversation_id)))
    if not ids:
        return {"deleted": 0, "scope": scope}
    rows = list(db.scalars(select(Message).where(Message.id.in_(ids), Message.conversation_id == conversation_id)))
    if scope == "everyone":
        group_admin = False
        if db.get(MessageGroup, conversation_id):
            group_policy.locked_group(db, conversation_id)
            group_admin = group_policy.role(db, conversation_id, user.id) in ("owner", "moderator")
        if not group_admin and any(row.sender_id != user.id for row in rows):
            raise HTTPException(status_code=403, detail="İki taraf için yalnızca kendi mesajlarınızı silebilirsiniz")
        if db.get(MessageGroup, conversation_id):
            group_policy.audit(db, conversation_id, user.id, "delete_messages")
        deleted_ids = [row.id for row in rows]
        for row in rows:
            db.delete(row)
        db.commit()
        for member_id in ConversationRepository(db).members(conversation_id):
            await manager.send_user(member_id, {"type": "dm_messages_deleted",
                "conversation_id": conversation_id, "message_ids": deleted_ids})
        return {"deleted": len(deleted_ids), "scope": "everyone"}
    for row in rows:
        if not db.scalar(select(MessageHidden.id).where(MessageHidden.message_id == row.id, MessageHidden.user_id == user.id)):
            db.add(MessageHidden(message_id=row.id, user_id=user.id))
    db.commit()
    return {"deleted": len(rows), "scope": "me"}


@app.post("/v1/conversations/{conversation_id}/pins/{message_id}")
@database_task
async def pin_message(conversation_id: str, message_id: int, x_eris_dm_vault: str | None = Header(default=None), db: Session = Depends(get_db), user: User = Depends(current_user)):
    return await message_pins.change(db, conversation_id, message_id, user, x_eris_dm_vault, True)


@app.delete("/v1/conversations/{conversation_id}/pins/{message_id}")
@database_task
async def unpin_message(conversation_id: str, message_id: int, x_eris_dm_vault: str | None = Header(default=None), db: Session = Depends(get_db), user: User = Depends(current_user)):
    return await message_pins.change(db, conversation_id, message_id, user, x_eris_dm_vault, False)


def _active_restriction_gift(gift_key: str) -> str:
    """Eski DM kilit hediyelerini aktif kataloğa uyumlu hale getir."""
    if gift_key in GIFT_CATALOG:
        return gift_key

    old_price = GIFT_META.get(gift_key, {}).get("price")
    if old_price is None:
        return next(iter(GIFT_CATALOG))

    active_normal = [
        gift for gift in GIFT_ITEMS
        if gift["name"] in GIFT_CATALOG
    ]
    affordable = [
        gift for gift in active_normal
        if gift["price"] >= old_price
    ]
    candidates = affordable or active_normal
    return min(
        candidates,
        key=lambda gift: (abs(gift["price"] - old_price), gift["id"])
    )["name"]


@app.get("/v1/me/message-restriction")
def get_message_restriction(db: Session = Depends(get_db), user: User = Depends(current_user)):
    row = db.get(DirectMessageRestriction, user.id)
    key = _active_restriction_gift(row.gift_key) if row else next(iter(GIFT_CATALOG))
    return {"enabled": bool(row and row.enabled), "gift_key": key,
        "gift_price": GIFT_CATALOG[key]}


@app.put("/v1/me/message-restriction")
def set_message_restriction(payload: dict, db: Session = Depends(get_db), user: User = Depends(current_user)):
    gift_key = str(payload.get("gift_key") or "")
    if gift_key not in GIFT_CATALOG: raise HTTPException(status_code=400, detail="Katalogda olmayan hediye")
    row = db.get(DirectMessageRestriction, user.id)
    if row is None:
        row = DirectMessageRestriction(owner_id=user.id, enabled=bool(payload.get("enabled")), gift_key=gift_key); db.add(row)
    else:
        row.enabled = bool(payload.get("enabled")); row.gift_key = gift_key
    db.commit()
    return {"enabled": row.enabled, "gift_key": row.gift_key, "gift_price": GIFT_CATALOG[row.gift_key]}


@app.get("/v1/users/{user_id}/message-restriction")
def public_message_restriction(user_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    target = db.get(User, user_id)
    if not target: raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")
    row = db.get(DirectMessageRestriction, target.id)
    key = _active_restriction_gift(row.gift_key) if row else None
    return {"enabled": bool(row and row.enabled), "gift_key": key,
        "gift_price": GIFT_CATALOG[key] if key else 0,
        "unlocked": bool(db.scalar(select(DirectMessageUnlock.id).where(DirectMessageUnlock.owner_id == target.id, DirectMessageUnlock.sender_id == user.id)))}


@app.get("/v1/users/{user_id}/fan-leaderboard")
def personal_fan_leaderboard(user_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if not db.get(User, user_id): raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")
    if is_staff(db,user_id): raise HTTPException(status_code=403, detail="Yetkililerin hayran listesi gizlidir.")
    if active_ban(db,user_id): return []
    flags=require_social_visible(db,user_id,user.id,"fans")
    rows=fan_leaderboard(db,user_id)
    if flags["gifts_hidden"]:
        rows=[{k:v for k,v in row.items() if k not in {"total_lidya","fan_level"}} | {"gifts_hidden":True} for row in rows]

    return knight_ranking(
        db, user.id, {"items": rows}
    )["items"]


@app.get("/v1/users/{user_id}/received-gifts")
def received_gifts(user_id: str, sender_id: str | None = None, db: Session = Depends(get_db), user: User = Depends(current_user)):
    if not db.get(User,user_id): raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")
    if active_ban(db,user_id): return []
    require_social_visible(db,user_id,user.id,"gifts")
    if sender_id: require_social_visible(db,user_id,user.id,"fans")
    counts = {}
    for key, quantity in db.execute(select(RoomGiftEvent.gift_key, func.sum(RoomGiftEvent.quantity))
            .where(RoomGiftEvent.recipient_id == user_id, *([RoomGiftEvent.sender_id == sender_id] if sender_id else [])).group_by(RoomGiftEvent.gift_key)):
        counts[key] = int(quantity or 0)
    for gift, message in db.execute(select(DirectMessageGift, Message)
            .join(Message, Message.id == DirectMessageGift.message_id)
            .where(DirectMessageGift.recipient_id == user_id, *([DirectMessageGift.sender_id == sender_id] if sender_id else []))):
        match = re.search(r"×(\d+)$", message.text or "")
        counts[gift.gift_key] = counts.get(gift.gift_key,0) + (int(match.group(1)) if match else 1)
    return [{"gift_key":key,"count":count,"image_url":GIFT_META.get(key,{}).get("image_url")}
            for key,count in sorted(counts.items(),key=lambda row:(-row[1],row[0]))]


@app.get("/v1/message-gifts")
def message_gifts():
    return [{"gift_key": key, "unit_price": price, **gift_visual(key)} for key, price in GIFT_CATALOG.items()]


@app.post("/v1/messages/{conversation_id}/gifts")
@database_task
async def send_direct_gift(conversation_id: str, payload: dict, x_eris_dm_vault: str | None = Header(default=None), db: Session = Depends(get_db), user: User = Depends(current_user)):
    repo = ConversationRepository(db)
    if not repo.is_member(conversation_id, user.id): raise HTTPException(status_code=403, detail="Bu konuşmaya erişiminiz yok")
    require_unlocked(db, user.id, conversation_id, x_eris_dm_vault)
    if db.get(MessageGroup, conversation_id):
        raise HTTPException(400, "Bu hediye yalnızca bireysel sohbetlerde kullanılabilir.")
    recipients = [member_id for member_id in repo.members(conversation_id) if member_id != user.id]
    if len(recipients) != 1 or db.scalar(select(Family.id).where(Family.chat_conversation_id == conversation_id)):
        raise HTTPException(status_code=400, detail="Bu hediye DM konuşmalarında kullanılabilir")
    recipient_id = recipients[0]; require_feature(db, user.id, [recipient_id])
    _dm_request_gate(db, user.id, conversation_id)
    gift_key = str(payload.get("gift_key") or ""); price = GIFT_CATALOG.get(gift_key)
    quantity = payload.get("quantity", 1)
    if type(quantity) is not int or quantity not in (1, 3, 5, 9, 49, 99):
        raise HTTPException(status_code=400, detail="Geçersiz hediye adedi")
    if price is None: raise HTTPException(status_code=400, detail="Katalogda olmayan hediye")
    restriction = db.get(DirectMessageRestriction, recipient_id)
    unlock = db.scalar(select(DirectMessageUnlock).where(DirectMessageUnlock.owner_id == recipient_id, DirectMessageUnlock.sender_id == user.id))
    if restriction and restriction.enabled and not unlock:
        required_key = _active_restriction_gift(restriction.gift_key)
        if gift_key != required_key:
            raise HTTPException(status_code=402, detail=f"Bu kullanıcı için {required_key} hediyesi gerekli")
    total_price = price * quantity
    bag_request_id = payload.get('bag_request_id')
    prepaid = bag_request_id is not None
    if prepaid:
        from .gift_bag_api import authorize_prepaid, take_prepaid, finish_prepaid
        authorize_prepaid(db, user, recipient_id)
    from .gift_payout import recipient_gift_payout
    relationship_routes.lock_users(db, [user.id, recipient_id])
    if prepaid:
        authorize_prepaid(db, user, recipient_id)
        op, previous = take_prepaid(db, uid=user.id, recipient=recipient_id, request_id=bag_request_id,
            scope='dm:'+conversation_id, key=gift_key, price=price, quantity=quantity)
        if previous is not None:
            prior_message = db.get(Message, previous['message_id'])
            response = _message_out(db, prior_message, user.id) if prior_message else {'id': previous['message_id'], 'sent': True}
            db.commit()
            return response
    receiver_amount = recipient_gift_payout(
        db, recipient_id, total_price
    )
    if not prepaid:
        charged = db.execute(update(User).where(User.id == user.id, User.lidya >= total_price).values(lidya=User.lidya - total_price))
        if charged.rowcount != 1: db.rollback(); raise HTTPException(status_code=400, detail="Yetersiz Lidya")
    db.execute(update(User).where(User.id == recipient_id).values(lidya=User.lidya + receiver_amount))
    message = Message(conversation_id=conversation_id, sender_id=user.id, text="🎁 " + gift_key + (" ×" + str(quantity) if quantity > 1 else ""))
    conversation = db.get(Conversation, conversation_id)
    if conversation and conversation.type == 'dm' and conversation.is_ephemeral:
        message.expires_at = datetime.now(timezone.utc) + timedelta(hours=24)
    db.add(message); db.flush()
    db.add(DirectMessageGift(message_id=message.id, sender_id=user.id, recipient_id=recipient_id, gift_key=gift_key, unit_price=total_price, recipient_amount=receiver_amount))
    if restriction and restriction.enabled and not unlock:
        db.add(DirectMessageUnlock(owner_id=recipient_id, sender_id=user.id, gift_key=gift_key))
    if _message_notifications_allowed(db, recipient_id, conversation_id):
        locked_gift_folder = _folder(db, recipient_id, conversation_id)
        db.add(Notification(user_id=recipient_id, kind="dm_gift", title="Yeni hediye",
            body="Kilitli sohbette yeni hediye" if locked_gift_folder and locked_gift_folder.locked else f"{user.nickname} size {gift_key} ({total_price} 🪙 ×{quantity}) gönderdi; {receiver_amount} 🪙 kazandınız."))
    from .vip_spending import record_spend
    if prepaid:
        finish_prepaid(db, op, {'message_id': message.id})
    else:
        record_spend(db,user.id,total_price,"dm_gift",str(message.id))
    db.commit(); db.refresh(message)
    event = {"type":"dm_message", "conversation_id":conversation_id, "message_id":message.id, "sender_id":user.id,
        "sender_nickname":user.nickname, "recipient_nickname":db.get(User, recipient_id).nickname, "text":message.text, "gift_key":gift_key, "gift_id":GIFT_META[gift_key]["id"], "gift_image_url":GIFT_META[gift_key]["image_url"], "gift_price":total_price,"gift_received":receiver_amount,"gift_quantity":quantity,"quantity":quantity,
        "created_at":message.created_at.isoformat() if message.created_at else None}
    for member_id in repo.members(conversation_id): await _send_dm_event(db, member_id, event)
    return _message_out(db, message, user.id)


@live_socket
async def _bounded_send(websocket, payload):
    await asyncio.wait_for(websocket.send_json(payload), timeout=3)


class ConnectionManager:
    def __init__(self) -> None:
        self.connections: dict[str, set[WebSocket]] = {}

    async def connect(self, user_id: str, websocket: WebSocket, subprotocol: str | None = None) -> None:
        await websocket.accept(subprotocol=subprotocol)
        self.connections.setdefault(user_id, set()).add(websocket)

    def disconnect(self, user_id: str, websocket: WebSocket) -> None:
        sockets = self.connections.get(user_id)
        if not sockets:
            return
        sockets.discard(websocket)
        if not sockets:
            self.connections.pop(user_id, None)

    @live_socket
    async def send_user(self, user_id: str, payload: dict) -> None:
        sockets = list(self.connections.get(user_id, set()))
        results = await asyncio.gather(*(_bounded_send(ws, payload) for ws in sockets), return_exceptions=True)
        for ws, result in zip(sockets, results):
            if isinstance(result, BaseException):
                self.disconnect(user_id, ws)



manager = ConnectionManager()


@live_socket
async def broadcast_role_badge(user_id: str, role: str | None) -> None:
    # Only display metadata; never grants capabilities in the browser.
    def identity_snapshot():
        from .staff_identity import public_identity
        with Session(engine) as db:
            target = db.get(User, user_id)
            return public_identity(target) if target else None
    identity = await asyncio.to_thread(identity_snapshot)
    payload = {"type": "role_badge_changed", "user_id": user_id, "admin_role": role, "identity":identity}
    await asyncio.gather(*(manager.send_user(viewer_id, payload)
                           for viewer_id in list(manager.connections)), return_exceptions=True)



async def _send_dm_event(db: Session, user_id: str, event: dict) -> None:
    folder = _folder(db, user_id, str(event.get("conversation_id") or ""))
    if folder and folder.locked:
        # The socket has no vault credential. Deliver only an opaque change signal.
        await manager.send_user(user_id, {"type": "dm_message", "conversation_id": event["conversation_id"],
                                           "locked": True})
    else:
        if event.get('type')=='dm_message' and event.get('sender_id'):
            sender=db.get(User,event['sender_id'])

            from .nobility_follow_appearance import royal_appearance_map

            royal = (
                {}
                if str(event.get("conversation_id", "")).startswith("welcome:")
                else royal_appearance_map(
                    db, user_id, [event['sender_id']]
                )
            )

            event={**event,
                'sender_nobility':royal.get(event['sender_id']),'sender_avatar':sender.avatar if sender else None,
                'sender_avatar_asset':sender.avatar_asset if sender else None,
                'sender_frame_asset':_welcome_key(db, sender, "frame"),
                'bubble_asset':_welcome_key(db, sender, "bubble") or relationship_routes.rewards.selected(db,event['sender_id'],'bubble')}
        await manager.send_user(user_id, event)


def websocket_session_active(token: str) -> bool:
    with Session(engine) as db:
        user = get_user_from_token(db, token)
        return bool(user and user.is_active and not active_ban(db,user.id) and not support_workflow.remaining_restriction(db, user.id) and not ban_workflow.restriction(db,user.id))


def websocket_token(websocket: WebSocket) -> str | None:
    # Browser WebSocket APIs cannot set Authorization; keep credentials out of URLs/logs.
    for protocol in websocket.scope.get("subprotocols", []):
        if protocol.startswith("token."):
            return protocol[6:]
    return None


discovery_live.register_auth(current_user, engine, websocket_token, get_user_from_token, websocket_session_active)
app.include_router(discovery_live.router)



def _room_history_page(db,internal_room_id,room_id,before=None,limit=200):
    query=db.query(RoomChatMessage).filter(RoomChatMessage.room_id==internal_room_id)
    if before is not None:query=query.filter(RoomChatMessage.id<before)
    history=query.order_by(RoomChatMessage.id.desc()).limit(limit).all()
    history.reverse()
    history_users = {row.id: row for row in db.query(User).filter(User.id.in_({m.user_id for m in history})).all()} if history else {}
    history_ids = {m.user_id for m in history}
    fan_totals = gift_totals(db, history_ids)
    system_ids=set(db.scalars(select(seat_workflow.RoomSystemEntry.message_id).where(seat_workflow.RoomSystemEntry.message_id.in_([m.id for m in history]))))
    # Resolve owned rewards for active couples in one query for the whole page.
    from .relationship_models import Couple, CoupleMember, CoupleRewardSelection
    from .models import UserCosmetic
    reward_bubbles=dict(db.execute(select(CoupleRewardSelection.user_id,CoupleRewardSelection.asset_key)
        .join(CoupleMember,CoupleMember.user_id==CoupleRewardSelection.user_id)
        .join(Couple,Couple.id==CoupleMember.couple_id)
        .join(UserCosmetic,(UserCosmetic.user_id==CoupleRewardSelection.user_id)&(UserCosmetic.cosmetic_type=='bubble')&(UserCosmetic.asset_key==CoupleRewardSelection.asset_key))
        .where(CoupleRewardSelection.user_id.in_(history_ids),CoupleRewardSelection.kind=='bubble',Couple.active.is_(True))).all()) if history_ids else {}

    history_payload = [{"type":"room_chat","bubble_asset":(_welcome_key(db, history_users.get(m.user_id), "bubble")) or reward_bubbles.get(m.user_id),"system":m.id in system_ids,"id":m.id,"room_id":room_id,"user_id":m.user_id,"nickname":history_users[m.user_id].nickname if m.user_id in history_users else "Kullanıcı","avatar":history_users[m.user_id].avatar if m.user_id in history_users else None,"avatar_asset":history_users[m.user_id].avatar_asset if m.user_id in history_users else None,"frame_asset":_welcome_key(db, history_users.get(m.user_id), "frame"),"fan_level":level_for_total(fan_totals.get(m.user_id, 0)),"text":m.text,"created_at":m.created_at.isoformat() if m.created_at else None} for m in history]
    return history_payload

def _build_room_socket_entrance(
    db, user, member, internal_room_id
):
    entrance_asset=relationship_routes.rewards.selected(db,user.id,'entrance')
    entry_mode, _ = entry_selection(db, user.id)
    if entry_mode != 'relationship':
        entrance_asset = None
    entrance_house=relationship_routes.my_couple(db,user.id)
    entrance_payload={'type':'room_entrance','user_id':user.id,'nickname':user.nickname,'avatar':user.avatar,'avatar_asset':user.avatar_asset,'frame_asset':_welcome_key(db, user, 'frame'),'entrance_asset':entrance_asset,'ring_asset':relationship_routes.ring_asset(entrance_house.ring) if entrance_house and entrance_house.ring else None}
    from .nobility_appearance import public_appearance
    entrance_payload['nobility'] = public_appearance(
        db, user.id
    )
    welcome_entry = _welcome_key(db, user, 'entrance')
    if isinstance(welcome_entry, str) and welcome_entry.startswith('welcome_'):
        entrance_asset = None
        entrance_payload['entrance_asset'] = None
        entrance_payload['welcome_entry'] = welcome_entry
        entry_mode = 'welcome'
    entrance_payload['vip_entry_level'] = 0 if entry_mode == 'welcome' else visible_entry_level(db, user.id)
    entrance_payload['vip_entry_style'] = entry_style(user)
    entrance_payload['vip_benefits'] = vip_privileges.entry_style(db,user.id)
    if entrance_house and entrance_house.active:
        partner_id=entrance_house.female_id if user.id==entrance_house.male_id else entrance_house.male_id
        entrance_payload['partner_present'] = vip_privileges.partner_present_in_room(
            db, internal_room_id, partner_id
        )
    entrance_payload['normal_entry'] = entry_mode == 'normal'
    entrance_payload['shop_entry'] = shop_expansion.selected_entry(db, user)
    # Membership identity stays stable during a socket reconnect, but changes on rejoin.
    entrance_payload['event_id'] = f"{internal_room_id}:{user.id}:{member.id}:{member.joined_at.isoformat()}"
    entrance_payload['room_id'] = internal_room_id

    return entrance_asset, entrance_payload


def _load_deferred_room_entrance(
    user_id, internal_room_id, membership_id
):
    with Session(engine) as db:
        user = db.get(User, user_id)
        member = db.get(RoomMember, membership_id)

        # Do not announce a departed, replaced or ghost member.
        if (
            not user
            or not user.is_active
            or not member
            or member.user_id != user_id
            or member.room_id != internal_room_id
            or member.ghost
        ):
            return None, None

        return _build_room_socket_entrance(
            db, user, member, internal_room_id
        )


def _load_room_socket(
    token, room_id, defer_sfu_entrance=False
):
    with Session(engine) as db:
        user = get_user_from_token(db, token)
        if not user or not user.is_active or active_ban(db,user.id) or support_workflow.remaining_restriction(db, user.id) or ban_workflow.restriction(db,user.id):
            raise HTTPException(403, "geçersiz oturum")
        room = db.get(Room, room_id) or db.query(Room).filter(Room.public_id == room_id).first()
        internal_room_id = room.id if room else room_id
        member = db.query(RoomMember).filter(RoomMember.room_id == internal_room_id, RoomMember.user_id == user.id).first()
        banned = db.query(RoomBan).filter(RoomBan.room_id == internal_room_id, RoomBan.user_id == user.id).first() or active_room_user_ban(db,internal_room_id,user.id)
        owner_blocked = bool(room and db.scalar(select(UserBlock.id).where(
            UserBlock.blocker_id == room.owner_id, UserBlock.blocked_id == user.id
        )))
        if not room or not member or banned or owner_blocked:
            raise HTTPException(403, "oda üyeliği gerekli")
        history_payload=[]  # Yeni giren kullanıcı geçmiş oda mesajlarını göremez.

        # ROOM TURBO V1.4:
        # Authorize voice before loading cosmetic entry metadata.
        if defer_sfu_entrance:
            from .room_sfu_mode import voice_provider, SFU

            if voice_provider(internal_room_id) == SFU:
                return (
                    user, room, member, internal_room_id,
                    history_payload, None, None
                )

        entrance_asset, entrance_payload = (
            _build_room_socket_entrance(
                db, user, member, internal_room_id
            )
        )

    return user, room, member, internal_room_id, history_payload, entrance_asset, entrance_payload


def _room_socket_access(internal_room_id, room_id, user_id):
    with Session(engine) as db:
        room = db.get(Room, internal_room_id) or db.query(Room).filter(Room.public_id == room_id).first()
        member = db.query(RoomMember).filter(RoomMember.room_id == internal_room_id, RoomMember.user_id == user_id).first()
        banned = db.query(RoomBan).filter(RoomBan.room_id == internal_room_id, RoomBan.user_id == user_id).first() or active_room_user_ban(db,internal_room_id,user_id)
        owner_blocked = bool(room and db.scalar(select(UserBlock.id).where(
            UserBlock.blocker_id == room.owner_id, UserBlock.blocked_id == user_id
        )))
        if not room or not member or banned or owner_blocked:
                raise HTTPException(403, "oda erişiminiz yok")
    return room, member


def _room_socket_music(internal_room_id, user, music_id, action, position):
    with Session(engine) as db:
        room = db.get(Room, internal_room_id)
        member = db.query(RoomMember).filter(RoomMember.room_id == internal_room_id, RoomMember.user_id == user.id).first()
        if not room or not member:
            return None
        seated = db.scalar(select(RoomSeat.id).where(
            RoomSeat.room_id == internal_room_id, RoomSeat.user_id == user.id, RoomSeat.muted.is_(False)))
        if action in {"play", "seek"} and not seated:
            return None
        music = db.query(RoomMusic).filter(RoomMusic.id == music_id, RoomMusic.room_id == internal_room_id).first()
        if not music:
            return None

        # Müzik sahibi kendi parçasını kontrol edebilir;
        # oda sahibi veya aktif moderatör ise oda müziğini yönetebilir.
        is_owner = room.owner_id == user.id
        is_moderator = bool(
            db.query(RoomModerator.id)
            .filter(
                RoomModerator.room_id == room.id,
                RoomModerator.user_id == user.id,
            )
            .first()
        )
        if music.user_id != user.id and not is_owner and not is_moderator:
            return None
        now = datetime.now(timezone.utc)
        if action == "seek":
            music.position_seconds = position
            if music.is_playing: music.started_at = now
        elif action == "play":
            music.is_playing = True; music.started_at = now
        elif action == "pause":
            if music.is_playing and music.started_at: music.position_seconds += max(0, int((now-music.started_at).total_seconds()))
            music.is_playing = False; music.started_at = None
        else:
            music.is_playing = False; music.position_seconds = 0; music.started_at = None
        db.commit()
        payload = {"type":"music_sync","music_id":music.id,"action":action,"position_seconds":music.position_seconds,"is_playing":music.is_playing,"started_at":music.started_at.isoformat() if music.started_at else None,"from_user_id":user.id}
    return payload


def _room_socket_chat(internal_room_id, room_id, user, text_value):
    with Session(engine) as db:
        user = db.get(User, user.id)
        if not user or not user.is_active:
            return {"close": True}
        room = db.get(Room, internal_room_id) or db.query(Room).filter(Room.public_id == room_id).first()
        member = db.query(RoomMember).filter(RoomMember.room_id == internal_room_id, RoomMember.user_id == user.id).first()
        banned = db.query(RoomBan).filter(RoomBan.room_id == internal_room_id, RoomBan.user_id == user.id).first() or active_room_user_ban(db,internal_room_id,user.id)
        if not room or not member or banned:
            return {"close": True}
        admin_row=db.get(AdminRole,user.id)
        if admin_row and admin_row.ghost_mode:
            return {"error": {"type":"room_chat_error","code":"ghost_mode","message":"Chat’e yazabilmek için önce Ghost Mode’u kapatın."}}
        restriction = active_ban(db, user.id) or active_ban(db, user.id, chat=True)
        if restriction:
            from .moderation import ban_until
            return {"error": {"type":"room_chat_error",**chat_ban_detail(db,restriction)} if isinstance(restriction,ChatBan) else {"type":"room_chat_error","code":"admin_ban","message":ban_until(restriction)}}
        if not room.chat_enabled:
            return {"error": {"type":"room_chat_error","code":"chat_disabled","message":"Oda sohbeti kapalı."}}
        chat_muted = db.scalar(select(RoomChatMute.id).where(
            RoomChatMute.room_id == internal_room_id, RoomChatMute.user_id == user.id))
        if chat_muted:
            return {"error": {"type":"room_chat_error","code":"chat_muted","message":"Oda sohbetinde susturuldunuz."}}
        msg = RoomChatMessage(room_id=internal_room_id, user_id=user.id, text=text_value)
        db.add(msg)
        db.commit()
        db.refresh(msg)
        fan_total = gift_totals(db, {user.id})[user.id]
        payload = {"type":"room_chat","vip_benefits":vip_privileges.name_style(db,user.id),"bubble_asset":_welcome_key(db, user, "bubble") or relationship_routes.rewards.selected(db,user.id,"bubble"),"fan_level":level_for_total(fan_total),"id":msg.id,"room_id":room_id,"user_id":user.id,"nickname":user.nickname,"avatar":user.avatar,"avatar_asset":user.avatar_asset,"frame_asset":_welcome_key(db, user, "frame"),"text":msg.text,"created_at":msg.created_at.isoformat() if msg.created_at else None}
    return {"payload": payload}



ROOM_REACTION_IDS = frozenset(['laugh', 'cry', 'kiss', 'love', 'clap', 'angry', 'surprised', 'sleep', 'dance', 'cool', 'yes', 'no', 'thanks', 'welcome', 'shy', 'wink', 'confused', 'party', 'cheer', 'sad', 'wow', 'facepalm', 'wave', 'heart', 'kiss_left', 'kiss_right', 'toast_left', 'toast_right', 'send_heart', 'send_bomb', 'send_kiss', 'send_rose', 'send_snow', 'send_toast'])
ROOM_INTERACTION_IDS = frozenset(['send_heart', 'send_bomb', 'send_kiss', 'send_rose', 'send_snow', 'send_toast'])
ROOM_REACTION_IDS = ROOM_REACTION_IDS | frozenset(room_emoji_access.VIP_EMOJI_LEVELS)


@app.get("/v1/me/room-emojis")
def my_room_emojis(db: Session = Depends(get_db), user: User = Depends(current_user)):
    return room_emoji_access.current_entitlement(db, user.id)

def _room_socket_reaction(internal_room_id, room_id, user_id, reaction_id, target_user_id=None):
    def error(message):
        return {"error": {"type": "room_reaction_error", "message": message}}
    if not isinstance(reaction_id, str) or reaction_id not in ROOM_REACTION_IDS:
        return error("Geçersiz emoji.")
    targeted = reaction_id in ROOM_INTERACTION_IDS
    if targeted and (not isinstance(target_user_id, str) or not target_user_id or len(target_user_id) > 128 or target_user_id == str(user_id)):
        return error("Etkileşim için başka bir kullanıcının koltuğunu seçin.")
    if not targeted and target_user_id is not None:
        return error("Bu emoji bir koltuğa gönderilemez.")
    with Session(engine) as db:
        user = db.get(User, user_id)
        room = db.get(Room, internal_room_id)
        member = db.query(RoomMember).filter(RoomMember.room_id == internal_room_id, RoomMember.user_id == user_id).first()
        if not user or not user.is_active or not room or not member:
            return error("Oda bağlantınız aktif değil.")
        if reaction_id in room_emoji_access.VIP_EMOJI_LEVELS:
            access = room_emoji_access.current_entitlement(db, user_id)
            if reaction_id not in access["unlocked_ids"]:
                required = room_emoji_access.VIP_EMOJI_LEVELS[reaction_id]
                if access["level"] < required:
                    return error(f"Bu emoji VIP {required} seviyesinde açılır.")
                return error(
                    "Lidya çıkartmalarını VIP merkezinden etkinleştir."
                )
        admin = db.get(AdminRole, user_id)
        if member.ghost or (admin and admin.ghost_mode):
            return error("Emoji göndermek için Ghost Mode’u kapatın.")
        if db.query(RoomBan).filter(RoomBan.room_id == internal_room_id, RoomBan.user_id == user_id).first() or active_room_user_ban(db, internal_room_id, user_id):
            return error("Bu odada emoji gönderemezsiniz.")
        if active_ban(db, user_id) or active_ban(db, user_id, chat=True):
            return error("Sohbet kısıtlaması sırasında emoji gönderemezsiniz.")
        if not room.chat_enabled or db.scalar(select(RoomChatMute.id).where(RoomChatMute.room_id == internal_room_id, RoomChatMute.user_id == user_id)):
            return error("Oda sohbetinde emoji gönderimi kapalı.")
        seat = db.scalar(select(RoomSeat).where(RoomSeat.room_id == internal_room_id, RoomSeat.user_id == user_id, RoomSeat.seat_number <= room.seat_count))
        if not seat:
            return error("Avatar emojisi göndermek için bir koltuğa oturun.")
        target_seat = None
        if targeted:
            target = db.get(User, target_user_id)
            target_member = db.query(RoomMember).filter(RoomMember.room_id == internal_room_id, RoomMember.user_id == target_user_id).first()
            target_admin = db.get(AdminRole, target_user_id)
            target_seat = db.scalar(select(RoomSeat).where(RoomSeat.room_id == internal_room_id, RoomSeat.user_id == target_user_id, RoomSeat.seat_number <= room.seat_count))
            if not target or not target.is_active or not target_member or target_member.ghost or (target_admin and target_admin.ghost_mode) or not target_seat:
                return error("Seçilen kullanıcı artık koltukta değil.")
            if db.query(RoomBan).filter(RoomBan.room_id == internal_room_id, RoomBan.user_id == target_user_id).first() or active_room_user_ban(db, internal_room_id, target_user_id):
                return error("Bu kullanıcıya etkileşim gönderilemez.")
            if db.scalar(select(UserBlock.id).where(or_(
                and_(UserBlock.blocker_id == user_id, UserBlock.blocked_id == target_user_id),
                and_(UserBlock.blocker_id == target_user_id, UserBlock.blocked_id == user_id)))):
                return error("Engellenen kullanıcıya etkileşim gönderilemez.")
        now = datetime.now(timezone.utc)
        return {"payload": {"type": "room_reaction", "id": str(uuid4()),
            "room_id": room_id, "user_id": str(user_id), "reaction_id": reaction_id,
            "seat_number": seat.seat_number, "duration_ms": 4000,
            **({"target_user_id": str(target_user_id), "target_seat_number": target_seat.seat_number} if target_seat else {}),
            "created_at": now.isoformat(), "expires_at": (now + timedelta(seconds=4)).isoformat()}}


def _valid_room_rtc_payload(kind: str, payload) -> bool:
    if kind in {"rtc_offer", "rtc_answer"}:
        return bool(isinstance(payload, dict) and payload.get("type") == kind[4:]
                    and isinstance(payload.get("sdp"), str) and 0 < len(payload["sdp"]) <= 65536)
    if kind == "rtc_ice":
        return bool(isinstance(payload, dict) and isinstance(payload.get("candidate"), str)
                    and len(payload["candidate"]) <= 4096)
    if kind == "rtc_reconnect":
        return bool(isinstance(payload, dict) and isinstance(payload.get("reset", False), bool))
    return kind == "rtc_leave" and (payload is None or isinstance(payload, dict))


def _room_socket_can_signal(room_id, user_id, kind):
    """
    RTC signaling oda üyelerine açıktır.

    Dinleyici kullanıcıların koltuğa oturmadan rtc_offer / rtc_answer /
    rtc_ice gönderebilmesi gerekir. Mikrofon yayınlama yetkisi signaling
    yetkisinden ayrıdır ve rtc-config + koltuk/mute kontrolleri tarafından
    korunur.
    """
    if kind not in {"rtc_offer", "rtc_answer", "rtc_ice", "rtc_leave", "rtc_reconnect"}:
        return False

    with Session(engine) as db:
        admin = db.get(AdminRole, user_id)
        if admin and admin.ghost_mode:
            return False

        member = db.scalar(select(RoomMember.id).where(
            RoomMember.room_id == room_id,
            RoomMember.user_id == user_id,
        ))

        if not member:
            return False

        banned = db.scalar(select(RoomBan.id).where(
            RoomBan.room_id == room_id,
            RoomBan.user_id == user_id,
        ))

        if banned:
            return False

        return True


def _socket_user_id(token):
    with Session(engine) as db:
        user = get_user_from_token(db, token)
        return user.id if user else None


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    bind_live_loop()
    token = websocket_token(websocket)
    if not token:
        await websocket.close(code=1008, reason="token gerekli")
        return
    if not await run_in_threadpool(websocket_session_active, token):
        await websocket.close(code=1008, reason="geçersiz oturum")
        return
    user_id = await run_in_threadpool(_socket_user_id, token)
    if not user_id:
        await websocket.close(code=1008, reason="geçersiz oturum")
        return
    await manager.connect(user_id, websocket, subprotocol="erischat")
    try:
        while True:
            try:
                data = await asyncio.wait_for(
                    websocket.receive_json(), timeout=30
                )
            except asyncio.TimeoutError:
                data = None
            if not await run_in_threadpool(websocket_session_active, token):
                manager.disconnect(user_id, websocket)
                room_socket_users.pop(websocket, None)
                await websocket.close(code=1008, reason="oturum sona erdi")
                return
            if isinstance(data, dict) and data.get("type") == "ping":
                await websocket.send_json({"type": "pong"})
    except WebSocketDisconnect:
        manager.disconnect(user_id, websocket)
    except Exception:
        manager.disconnect(user_id, websocket)
        try:
            await websocket.close(code=1011)
        except Exception:
            pass


def _touch_room_live_presence_v2(room_id: str, user_id: str, ghost: bool = False) -> None:
    if ghost:
        return
    with Session(engine) as db:
        from .room_cinema_lifecycle import presence_for_touch

        row = presence_for_touch(
            db,
            room_id,
            user_id,
            datetime.now(timezone.utc),
        )
        from .room_radio_lifecycle import (
            prepare_presence_touch as prepare_radio_presence
        )

        row = prepare_radio_presence(
            db, room_id, user_id,
            datetime.now(timezone.utc), row
        )

        if row is None:
            row = RoomLivePresence(room_id=room_id, user_id=user_id, last_seen_at=datetime.now(timezone.utc))
            db.add(row)
        else:
            row.last_seen_at = datetime.now(timezone.utc)
        db.commit()

    # Fire tracking must not interrupt RTC presence.
    try:
        from .room_fire_worker import enabled

        if enabled():
            from .room_fire_arrivals import record_arrival

            with Session(engine) as fire_db:
                record_arrival(
                    fire_db, room_id, user_id
                )

    except Exception:
        logger.exception("Room fire arrival tracking failed")



def _drop_room_live_presence_v2(room_id: str, user_id: str) -> None:
    with Session(engine) as db:
        db.execute(delete(RoomLivePresence).where(
            RoomLivePresence.room_id == room_id, RoomLivePresence.user_id == user_id))
        db.commit()


room_chat_connections: dict[str, set[WebSocket]] = {}
room_rtc_users: dict[str, dict[WebSocket, str]] = {}
room_socket_users: dict[WebSocket, tuple[str, str]] = {}
room_cinema_subscribers: set[WebSocket] = set()
room_seat_cleanup_tasks: dict[tuple[str, str], asyncio.Task] = {}


def _clear_disconnected_room_seat(room_id: str, user_id: str) -> None:
    # A dead socket must not keep a phantom listener in RoomMember indefinitely.
    # This runs after the existing reconnect grace period; explicit leave remains immediate.
    with Session(engine) as db:
        room = db.get(Room, room_id)
        if not room:
            return

        from .room_radio_activation import activation_epoch
        from .room_radio_lifecycle import on_departure
        from .seat_workflow import lock_room

        radio_enabled = bool(activation_epoch())

        if radio_enabled:
            room = lock_room(db, room)

            if room is None:
                return

        from . import room_charisma_flags
        from . import room_charisma_service

        charisma_enabled = room_charisma_flags.enabled(db)

        if charisma_enabled:
            room_charisma_service._lock_room(
                db, room_id
            )

        db.execute(update(RoomSeat).where(RoomSeat.room_id == room_id, RoomSeat.user_id == user_id).values(user_id=None, muted=False))
        db.execute(delete(RoomMember).where(RoomMember.room_id == room_id, RoomMember.user_id == user_id))
        remaining = db.scalar(select(func.count(RoomMember.id)).where(
            RoomMember.room_id == room_id, RoomMember.ghost.is_(False))) or 0
        room.is_active = remaining > 0

        if radio_enabled:
            on_departure(
                db, room_id, user_id, int(remaining)
            )

        if charisma_enabled:
            room_charisma_service.on_departure(
                db,
                room_id,
                user_id,
                room_empty=remaining == 0,
            )

        db.commit()


async def _cleanup_disconnected_room_seat(room_id: str, user_id: str) -> None:
    await asyncio.sleep(35)
    if any(value == (room_id, user_id) for value in room_socket_users.values()):
        return
    try:
        await run_in_threadpool(_clear_disconnected_room_seat, room_id, user_id)
    except Exception:
        logging.exception("Disconnected room seat cleanup failed")


@live_socket
async def disconnect_room_ban_user(
    user_id: str,
    room_id: str,
    *,
    super_kick: bool = False,
) -> None:
    for ws,(socket_room,socket_user) in list(room_socket_users.items()):
        if socket_user!=user_id or socket_room!=room_id:continue
        visible=room_rtc_users.get(room_id,{}).pop(ws,None)
        room_socket_users.pop(ws,None);room_chat_connections.get(room_id,set()).discard(ws)
        if visible:
            for peer in list(room_rtc_users.get(room_id,{})):
                try:await peer.send_json({"type":"rtc_peer_left","user_id":user_id})
                except Exception:pass
        try:
            await ws.send_json({
                "type": "room_super_kicked" if super_kick else "room_user_banned",
                "room_id": room_id,
                "message": (
                    "Kral Asalet yetkisiyle odadan çıkarıldınız."
                    if super_kick else
                    "Yönetim tarafından bu odadan yasaklandınız."
                ),
            })
            await ws.close(
                code=1008,
                reason="Super kick" if super_kick else "Oda yasağı",
            )
        except Exception:pass


@live_socket
async def disconnect_ban_user(user_id: str) -> None:
    await disconnect_support_agent(user_id, notify=False)
    for ws in list(manager.connections.get(user_id, set())):
        manager.disconnect(user_id,ws)
        try: await ws.close(code=1008,reason="Yönetim işlemi nedeniyle erişim kısıtlandı")
        except Exception: pass


@live_socket
async def disconnect_support_agent(user_id: str, notify: bool = True) -> None:
    for ws, (room_id, socket_user_id) in list(room_socket_users.items()):
        if socket_user_id != user_id:
            continue
        visible = room_rtc_users.get(room_id, {}).pop(ws, None)
        room_socket_users.pop(ws, None)
        room_chat_connections.get(room_id, set()).discard(ws)
        if visible:
            for peer in list(room_rtc_users.get(room_id, {})):
                try:
                    await peer.send_json({"type": "rtc_peer_left", "user_id": user_id})
                except Exception:
                    pass
        try:
            if notify: await ws.send_json({"type": "support_restricted", "remaining_seconds": 180})
            await ws.close(code=1008)
        except Exception:
            pass


@live_socket
async def transition_room_ghost(user_id: str, enabled: bool) -> None:
    # Remove public RTC presence before reconnecting all tabs under the new rules.
    for ws, (room_id, socket_user_id) in list(room_socket_users.items()):
        if socket_user_id != user_id:
            continue
        visible = room_rtc_users.get(room_id, {}).pop(ws, None)
        room_chat_connections.get(room_id, set()).discard(ws)
        room_socket_users.pop(ws, None)
        if visible:
            for peer in list(room_rtc_users.get(room_id, {})):
                try:
                    await peer.send_json({"type": "rtc_peer_left", "user_id": user_id})
                except Exception:
                    pass
        try:
            await ws.send_json({"type": "ghost_mode_changed", "enabled": enabled})
            await ws.close(code=1000)
        except Exception:
            pass


async def _send_room_sockets(sockets, payload):
    results = await asyncio.gather(*(_bounded_send(ws, payload) for ws in sockets), return_exceptions=True)
    for ws, result in zip(sockets, results):
        if isinstance(result, BaseException):
            membership = room_socket_users.pop(ws, None)
            if membership:
                rid, _ = membership
                room_chat_connections.get(rid, set()).discard(ws)
                room_rtc_users.get(rid, {}).pop(ws, None)


@live_socket
async def _broadcast_room_event(room_id: str, payload: dict) -> None:
    await _send_room_sockets(list(room_chat_connections.get(room_id, set())), payload)

async def send_room_user_control(room_id: str, user_id: str, payload: dict) -> None:
    sockets = [
        ws for ws, membership in list(room_socket_users.items())
        if membership == (room_id, user_id)
    ]
    await _send_room_sockets(sockets, payload)



@live_socket
async def _broadcast_global_gift_announcement(payload: dict) -> None:
    sockets = list({ws for connections in room_chat_connections.values() for ws in connections})
    await _send_room_sockets(sockets, {"type":"gift_announcement", **payload})


def _nobility_blocked_users(user_id):
    from .platform_models import UserBlock

    with Session(engine) as db:
        blocked = set(db.scalars(
            select(UserBlock.blocked_id).where(
                UserBlock.blocker_id == user_id
            )
        ))

        blocked.update(db.scalars(
            select(UserBlock.blocker_id).where(
                UserBlock.blocked_id == user_id
            )
        ))

        return {str(uid) for uid in blocked}


@live_socket
async def _broadcast_filtered_nobility_banner(payload: dict) -> None:
    user_id = str(payload["user_id"])

    try:
        blocked = await run_in_threadpool(
            _nobility_blocked_users, user_id
        )
    except Exception:
        logging.getLogger(__name__).exception(
            "Nobility block filter failed"
        )
        return

    if payload["scope"] == "room":
        room_id = str(payload["room_id"])

        if not any(
            str(rid) == room_id and str(uid) == user_id
            for rid, uid in room_socket_users.values()
        ):
            return

        candidates = list(
            room_chat_connections.get(room_id, set())
        )

    elif payload["scope"] == "global":
        candidates = list({
            ws
            for connections in room_chat_connections.values()
            for ws in connections
        })

    else:
        return

    sockets = []

    for ws in candidates:
        membership = room_socket_users.get(ws)

        if not membership:
            continue

        rid, uid = membership

        if str(uid) in blocked:
            continue

        if (
            payload["scope"] == "room"
            and str(rid) != room_id
        ):
            continue

        sockets.append(ws)

    await _send_room_sockets(sockets, payload)


@live_socket
async def _broadcast_global_nobility_banner(payload: dict) -> None:
    await _broadcast_filtered_nobility_banner(payload)


def _room_royal_audience(sender_id, viewers):
    from .nobility_follow_appearance import royal_room_audience

    with Session(engine) as db:
        return royal_room_audience(
            db, sender_id, viewers
        )


def _room_wheel_identity(sender_id, viewers):
    from .staff_identity import role_for
    from .wheel_entry_identity import details_for_viewer

    with Session(engine) as db:
        target = db.get(User, sender_id)
        if not target or not target.is_active or role_for(target):
            return {}
        viewers = set(viewers)
        if not viewers:
            return {}
        setting = db.get(PrivateProfileSetting, sender_id)
        private = bool(setting and setting.is_private)
        follows = set(db.scalars(select(UserFollow.follower_id).where(
            UserFollow.following_id == sender_id,
            UserFollow.follower_id.in_(viewers),
        ))) if private else set()
        blocked = set()
        for a, b in db.execute(select(UserBlock.blocker_id, UserBlock.blocked_id).where(or_(
            and_(UserBlock.blocker_id == sender_id, UserBlock.blocked_id.in_(viewers)),
            and_(UserBlock.blocked_id == sender_id, UserBlock.blocker_id.in_(viewers)),
        ))):
            blocked.add(b if a == sender_id else a)
        privacy = db.get(UserPrivacy, sender_id)
        title = None if privacy and (privacy.hide_vip or privacy.hide_vip_title) else _welcome_key(db, target, 'title')
        return {uid: details_for_viewer(
            target, uid, private=private, following=uid in follows,
            blocked=uid in blocked, staff=False, title_key=title,
        ) for uid in viewers}


async def _broadcast_wheel_entry(room_id, payload):
    # Never put private fields in the shared websocket payload.
    sockets = list(room_chat_connections.get(room_id, set()))
    viewers = {ws: room_socket_users[ws][1] for ws in sockets
               if ws in room_socket_users and room_socket_users[ws][0] == room_id}
    try:
        identities = await run_in_threadpool(_room_wheel_identity, payload['user_id'], list(viewers.values()))
    except Exception:
        identities = {}  # No personal details on a projection failure.
    groups = {}
    for ws, uid in viewers.items():
        if room_socket_users.get(ws) != (room_id, uid) or ws not in room_chat_connections.get(room_id, set()):
            continue
        data = identities.get(uid) or {}
        key = tuple(sorted(data.items()))
        groups.setdefault(key, []).append(ws)
    await asyncio.gather(*(_send_room_sockets(group, {**payload, 'wheel_identity': dict(key)})
                           for key, group in groups.items()))


@live_socket
async def _broadcast_room_chat(room_id: str, payload: dict) -> None:
    from .wheel_entry_identity import wheel_entry
    if payload.get("type") == "room_entrance" and payload.get("user_id") and wheel_entry(payload.get("welcome_entry")):
        await _broadcast_wheel_entry(room_id, payload)
        return
    if (
        payload.get("type") != "room_chat"
        or payload.get("system")
        or not payload.get("user_id")
    ):
        await _broadcast_room_event(room_id, payload)
        return

    sockets = list(
        room_chat_connections.get(room_id, set())
    )

    viewers = {
        ws: room_socket_users[ws][1]
        for ws in sockets
        if ws in room_socket_users
        and room_socket_users[ws][0] == room_id
    }

    try:
        data, allowed = await run_in_threadpool(
            _room_royal_audience,
            payload["user_id"],
            list(viewers.values()),
        )
    except Exception:
        # Appearance failure must never block chat delivery.
        data, allowed = None, set()

    if not data or not allowed:
        await _broadcast_room_event(room_id, payload)
        return

    premium = []
    ordinary = []

    for ws in sockets:
        if ws not in room_chat_connections.get(room_id, set()):
            continue

        uid = viewers.get(ws)

        if (
            uid in allowed
            and room_socket_users.get(ws) == (room_id, uid)
        ):
            premium.append(ws)
        else:
            ordinary.append(ws)

    await asyncio.gather(
        _send_room_sockets(
            premium, {**payload, "nobility": data}
        ),
        _send_room_sockets(ordinary, payload),
    )


def _prepare_nobility_room_entry(user_id, room_id):
    from .nobility_banner_service import prepare_entry_banners

    with Session(engine) as db:
        return prepare_entry_banners(
            db, str(user_id), str(room_id)
        )


def _room_mic_allowed(room_id, user_id):
    with Session(engine) as db:
        return bool(db.scalar(
            select(RoomSeat.id).where(
                RoomSeat.room_id == room_id,
                RoomSeat.user_id == user_id,
                RoomSeat.muted.is_(False),
            )
        ))


def _room_mic_snapshot(room_id):
    now = asyncio.get_running_loop().time()
    states = []
    for ws, uid in list(
        room_rtc_users.get(room_id, {}).items()
    ):
        state = getattr(ws.state, "lidya_mic_state", None)
        if state is None:
            continue
        enabled, timestamp = state
        if now - timestamp > 65:
            continue
        states.append({
            "user_id": str(uid),
            "mic_on": enabled,
        })
    return states


async def _room_mic_update(ws, room_id, uid, value):
    if type(value) is not bool:
        return False
    peers = room_rtc_users.get(room_id, {})
    if str(peers.get(ws, "")) != str(uid):
        return False

    now = asyncio.get_running_loop().time()
    previous = getattr(ws.state, "lidya_mic_state", None)

    if value:
        checked = getattr(ws.state, "lidya_mic_checked", None)
        if checked is not None and now - checked < 0.5:
            return False
        ws.state.lidya_mic_checked = now
        value = await run_in_threadpool(
            _room_mic_allowed, room_id, uid
        )

    # Recheck ownership after the database await.
    if str(room_rtc_users.get(room_id, {}).get(ws, "")) != str(uid):
        return False

    ws.state.lidya_mic_state = (value, now)
    return previous is None or previous[0] != value


@app.websocket("/ws/rooms/{room_id}")
async def room_websocket_endpoint(room_id: str, websocket: WebSocket) -> None:
    bind_live_loop()
    token = websocket_token(websocket)
    if not token:
        await websocket.close(code=1008, reason="token gerekli")
        return
    try:
        user, room, member, internal_room_id, history_payload, entrance_asset, entrance_payload = await run_in_threadpool(
            _load_room_socket, token, room_id, True
        )
    except HTTPException as exc:
        await websocket.close(code=1008, reason=str(exc.detail))
        return
    from .room_sfu_mode import (
        voice_provider,
        client_allowed,
        legacy_signaling_allowed,
        SFU
    )

    provider = voice_provider(
        internal_room_id
    )

    protocol = websocket.query_params.get(
        "voice"
    )

    if not client_allowed(
        internal_room_id,
        user.id,
        protocol
    ):
        await websocket.close(
            code=1008,
            reason="Voice client unavailable"
        )
        return

    if provider == SFU and member.ghost:
        await websocket.close(
            code=1008,
            reason="Voice access denied"
        )
        return

    from .room_cinema_socket import (
        CinemaSocketGate,
        cinema_message,
        read_socket_state,
        sync_error,
    )

    cinema_gate = CinemaSocketGate()

    await websocket.accept(subprotocol="erischat")
    try:
        already_connected=any(room_uid==(internal_room_id,str(user.id)) for room_uid in room_socket_users.values())
        cleanup=room_seat_cleanup_tasks.pop((internal_room_id,str(user.id)),None)
        if cleanup:
            cleanup.cancel()
        stale_sockets=[ws for ws, uid in room_rtc_users.get(internal_room_id, {}).items() if str(uid)==str(user.id)]
        room_socket_users[websocket] = (internal_room_id, str(user.id))
        await run_in_threadpool(_touch_room_live_presence_v2, internal_room_id, str(user.id), bool(member.ghost))
        room_chat_connections.setdefault(internal_room_id, set()).add(websocket)
        async def announce_room_entry():
            if not member.ghost and not already_connected:
                from .nobility_banner_service import publish_banner

                try:
                    banners = await run_in_threadpool(
                        _prepare_nobility_room_entry,
                        user.id,
                        internal_room_id,
                    )

                    for banner in banners:
                        await publish_banner(banner)

                except Exception:
                    logging.getLogger(__name__).exception(
                        "Nobility room entry announcement failed"
                    )

                asset, payload = entrance_asset, entrance_payload

                if payload is None:
                    try:
                        asset, payload = await run_in_threadpool(
                            _load_deferred_room_entrance,
                            user.id,
                            internal_room_id,
                            member.id,
                        )
                    except Exception:
                        logging.getLogger(__name__).exception(
                            "Deferred room entrance unavailable"
                        )

                if (
                    payload
                    and (
                        asset
                        or payload['vip_entry_level']
                        or payload['normal_entry']
                        or payload.get('shop_entry')
                        or payload.get('welcome_entry')
                        or 'entrance' in payload.get(
                            'nobility', {}
                        ).get('privileges', [])
                    )
                ):
                    await _broadcast_room_chat(
                        internal_room_id, payload
                    )
                await _broadcast_room_chat(internal_room_id,{'type':'room_chat','system':True,'user_id':user.id,'nickname':'LidyaChat','text':user.nickname+' odaya geldi','created_at':datetime.now(timezone.utc).isoformat()})

        if provider != SFU:
            await announce_room_entry()
        existing_peers = list(set(room_rtc_users.get(internal_room_id, {}).values()) - {user.id})
        if not member.ghost:
            room_rtc_users.setdefault(internal_room_id, {})[websocket] = user.id
        # One RTC endpoint per user. Old tabs must not negotiate conflicting answers.
        for stale in stale_sockets:
            room_rtc_users.get(internal_room_id, {}).pop(stale, None)
            try:
                await _bounded_send(stale, {"type":"room_session_replaced"})
                await stale.close(code=1000, reason="Oda başka sekmede açıldı")
            except Exception:
                pass
        if provider == SFU:
            await websocket.send_json({"type":"rtc_ready","user_id":str(user.id),"room_id":internal_room_id,
                                       "voice_provider":provider,
                                       "peers":existing_peers if provider != SFU else [],
                                       "mic_states":_room_mic_snapshot(internal_room_id)})
            await websocket.send_json({"type":"room_history","messages":history_payload})
            await announce_room_entry()
        else:
            await websocket.send_json({"type":"room_history","messages":history_payload})
            await websocket.send_json({"type":"rtc_ready","user_id":str(user.id),"room_id":internal_room_id,
                                       "voice_provider":provider,
                                       "peers":existing_peers if provider != SFU else [],
                                       "mic_states":_room_mic_snapshot(internal_room_id)})
        for peer_ws in (list(room_rtc_users.get(internal_room_id, {})) if not member.ghost else []):
            if peer_ws is not websocket:
                try: await peer_ws.send_json({"type":"rtc_peer_joined","user_id":str(user.id)})
                except Exception: pass
        last_reaction_at = float("-inf")
        last_presence_touch = asyncio.get_running_loop().time()
        while True:
            try:
                data = await asyncio.wait_for(
                    websocket.receive_json(), timeout=30
                )
            except asyncio.TimeoutError:
                data = None

            if not await run_in_threadpool(websocket_session_active, token):
                await websocket.close(code=1008, reason="oturum sona erdi")
                return

            if (
                voice_provider(
                    internal_room_id
                ) != provider
                or not client_allowed(
                    internal_room_id,
                    user.id,
                    protocol
                )
            ):
                await websocket.close(
                    code=1008,
                    reason="Voice transport changed"
                )
                return

            if data is None:
                continue

            now_presence = asyncio.get_running_loop().time()
            if now_presence - last_presence_touch >= 10:
                await run_in_threadpool(_touch_room_live_presence_v2, internal_room_id, str(user.id), bool(member.ghost))
                last_presence_touch = now_presence
            try:
                room, member = await run_in_threadpool(_room_socket_access, internal_room_id, room_id, user.id)
            except HTTPException:
                await websocket.close(code=1008, reason="oda erişiminiz yok")
                break
            if member.ghost and websocket in room_rtc_users.get(internal_room_id, {}):
                room_rtc_users[internal_room_id].pop(websocket,None)
                for peer_ws in list(room_rtc_users.get(internal_room_id, {})):
                    try: await peer_ws.send_json({"type":"rtc_peer_left","user_id":str(user.id)})
                    except Exception: pass
            if not isinstance(data, dict):
                continue
            if data.get("type") == "ping":
                changed = False
                if not member.ghost and "mic_on" in data:
                    changed = await _room_mic_update(
                        websocket, internal_room_id,
                        user.id, data["mic_on"]
                    )
                states = _room_mic_snapshot(internal_room_id)
                await websocket.send_json({
                    "type": "pong",
                    "peers": list(set(room_rtc_users.get(internal_room_id, {}).values()) - {user.id}),
                    "room_id": internal_room_id,
                    "mic_states": states,
                })
                if changed:
                    await _broadcast_room_event(internal_room_id, {
                        "type": "rtc_mic_snapshot",
                        "room_id": internal_room_id,
                        "mic_states": states,
                    })
                continue
            # CINEMA_V1F4A: isolated read-only sync.
            if cinema_message(data):
                if not cinema_gate.accept(
                    data,
                    asyncio.get_running_loop().time(),
                ):
                    continue

                if member.ghost:
                    room_cinema_subscribers.discard(websocket)
                    await _bounded_send(
                        websocket,
                        sync_error("cinema_access_denied"),
                    )
                    continue

                try:
                    cinema_state = await run_in_threadpool(
                        read_socket_state,
                        internal_room_id,
                        str(user.id),
                    )

                except Exception:
                    logging.exception(
                        "Cinema socket synchronization failed"
                    )

                    cinema_state = sync_error(
                        "cinema_sync_unavailable"
                    )

                if (
                    room_socket_users.get(websocket)
                    == (internal_room_id, str(user.id))
                    and room_rtc_users.get(
                        internal_room_id, {}
                    ).get(websocket) == user.id
                ):
                    if cinema_state.get("type") == "cinema_state":
                        room_cinema_subscribers.add(websocket)
                    else:
                        room_cinema_subscribers.discard(websocket)

                    await _bounded_send(
                        websocket,
                        cinema_state,
                    )

                continue

            if data.get("type") == "rtc_mic_state":
                if not member.ghost and await _room_mic_update(
                    websocket, internal_room_id,
                    user.id, data.get("mic_on")
                ):
                    await _broadcast_room_event(internal_room_id, {
                        "type": "rtc_mic_snapshot",
                        "room_id": internal_room_id,
                        "mic_states": _room_mic_snapshot(internal_room_id),
                    })
                continue
            if member.ghost:
                await websocket.send_json({"type": "room_chat_error", "code": "ghost_mode", "message": "Bu işlem için önce Ghost Mode’u kapatın."})
                continue
            if data.get("type") == "room_reaction":
                stamp = asyncio.get_running_loop().time()
                if stamp - last_reaction_at < 2:
                    await _bounded_send(websocket, {"type": "room_reaction_error", "message": "Yeni emoji için biraz bekleyin."})
                    continue
                last_reaction_at = stamp
                result = await run_in_threadpool(_room_socket_reaction, internal_room_id, room_id, user.id, data.get("reaction_id"), data.get("target_user_id"))
                if result.get("error"):
                    await _bounded_send(websocket, result["error"])
                else:
                    await _broadcast_room_event(internal_room_id, result["payload"])
                continue
            if data.get("type") in {"rtc_offer", "rtc_answer", "rtc_ice", "rtc_leave", "rtc_reconnect"}:
                if not legacy_signaling_allowed(
                    internal_room_id
                ):
                    continue

                if websocket not in room_rtc_users.get(internal_room_id, {}):
                    continue
                target = str(data.get("to_user_id") or "").strip()
                sender_user_id = str(user.id)
                if not target or target == sender_user_id:
                    continue
                if not await run_in_threadpool(_room_socket_can_signal, internal_room_id, user.id, data["type"]):
                    continue
                if not _valid_room_rtc_payload(data["type"], data.get("payload")):
                    continue
                payload = {"type": data["type"], "from_user_id": sender_user_id, "to_user_id": target, "payload": data.get("payload")}
                for peer_ws, peer_user in list(room_rtc_users.get(internal_room_id, {}).items()):
                    if str(peer_user) == target:
                        try:
                            await _bounded_send(peer_ws, payload)
                        except Exception:
                            room_chat_connections.get(internal_room_id, set()).discard(peer_ws)
                            room_rtc_users.get(internal_room_id, {}).pop(peer_ws, None)
                continue
            if data.get("type") == "music_sync":
                music_id = data.get("music_id")
                action = data.get("action")
                position = max(0, min(86400, int(data.get("position_seconds") or 0)))
                if not isinstance(music_id, int) or action not in {"play","pause","stop","seek"}:
                    continue
                payload = await run_in_threadpool(_room_socket_music, internal_room_id, user, music_id, action, position)
                if payload is None:
                    continue
                await _broadcast_room_event(internal_room_id, payload)
                continue
            if data.get("type") == "room_chat" and not room.chat_enabled:
                await websocket.send_json({"type":"room_chat_error","code":"chat_disabled","message":"Sohbet kapalı."})
                continue
            if data.get("type") != "room_chat":
                continue
            # LIDYA_CHAT_ACK_V5: acknowledge persistence independently of broadcast fanout.
            nonce = data.get("client_nonce")
            nonce = nonce if isinstance(nonce, str) and len(nonce) <= 64 and nonce.isascii() else None
            text_value = str(data.get("text") or "").strip()
            if not text_value or len(text_value) > 500:
                continue
            result = await run_in_threadpool(_room_socket_chat, internal_room_id, room_id, user, text_value)
            if result.get("close"):
                await websocket.close(code=1008, reason="oda erişiminiz yok")
                break
            if result.get("error"):
                await websocket.send_json(result["error"])
                continue
            payload = result["payload"]
            # The ACK confirms database commit, not delivery to every listener.
            if nonce:
                await _bounded_send(websocket, {"type":"room_chat_ack","client_nonce":nonce,"message_id":payload["id"]})
            await _broadcast_room_chat(internal_room_id, payload)
    except WebSocketDisconnect:
        pass
    except Exception:
        try:
            await websocket.close(code=1011)
        except Exception:
            pass
    finally:
        room_cinema_subscribers.discard(websocket)
        visible = room_rtc_users.get(internal_room_id, {}).pop(websocket, None)
        room_socket_users.pop(websocket, None)
        connections = room_chat_connections.get(internal_room_id, set())
        connections.discard(websocket)

        # Preserve the seat briefly during a mobile network handover. Explicit
        # leave/ban paths still remove it immediately; a closed app expires here.
        has_other_room_socket = any(
            socket_room == internal_room_id and socket_user == str(user.id)
            for socket_room, socket_user in room_socket_users.values()
        )
        if not has_other_room_socket:
            # Keep presence during the short reconnect grace period.
            # Without another heartbeat, it expires from room counts.
            key=(internal_room_id,str(user.id))
            if key not in room_seat_cleanup_tasks:
                task=asyncio.create_task(_cleanup_disconnected_room_seat(*key))
                room_seat_cleanup_tasks[key]=task
                def done(completed, cleanup_key=key):
                    if room_seat_cleanup_tasks.get(cleanup_key) is completed:
                        room_seat_cleanup_tasks.pop(cleanup_key,None)
                task.add_done_callback(done)

        peers = room_rtc_users.get(internal_room_id, {})
        if visible and visible not in peers.values():
            await asyncio.gather(*(_bounded_send(ws, {"type":"rtc_peer_left", "user_id":str(visible)}) for ws in list(peers)), return_exceptions=True)
        if not connections:
            room_chat_connections.pop(internal_room_id, None)
        if not peers:
            room_rtc_users.pop(internal_room_id, None)



@app.get('/v1/rooms/{room_id}/chat-history')
def room_chat_history(room_id:str,before:int|None=Query(default=None,ge=1),limit:int=Query(default=100,ge=1,le=200),db:Session=Depends(get_db),user:User=Depends(current_user)):
    room=db.get(Room,room_id) or db.scalar(select(Room).where(Room.public_id==room_id))
    if not room:raise HTTPException(404,'Oda bulunamadı.')
    member=db.scalar(select(RoomMember.id).where(RoomMember.room_id==room.id,RoomMember.user_id==user.id))
    banned=db.scalar(select(RoomBan.id).where(RoomBan.room_id==room.id,RoomBan.user_id==user.id)) or active_room_user_ban(db,room.id,user.id)
    owner_blocked=db.scalar(select(UserBlock.id).where(UserBlock.blocker_id==room.owner_id,UserBlock.blocked_id==user.id))
    if not member or banned or owner_blocked:raise HTTPException(403,'Oda sohbetine erişiminiz yok.')
    # Oda sohbeti yalnızca canlıdır; odaya girişten önceki mesajlar gösterilmez.
    return {'messages':[],'has_more':False,'next_before':None}


static_dir = Path(__file__).resolve().parents[2] / "frontend"
if static_dir.exists():
    app.mount("/", StaticFiles(directory=str(static_dir), html=True), name="frontend")







def _welcome_key(db, user, kind):
    from .welcome_appearance import public_key
    return public_key(db, user, kind)
