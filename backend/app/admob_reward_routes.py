"""LidyaChat AdMob V2: verified, idempotent rewarded ads. Disabled by default.

Only an authenticated user can create an opaque single-use claim. Google then
sends that claim via signed SSV custom_data. Client events NEVER credit wallets.
"""
from __future__ import annotations

import base64
import hmac
import os
import secrets
import time
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from threading import Lock
from urllib.parse import parse_qsl

import requests
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response
from sqlalchemy import Boolean, CheckConstraint, BigInteger, DateTime, ForeignKey, Integer, String, UniqueConstraint, func, select
from sqlalchemy.orm import Mapped, Session, mapped_column
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from .db import Base, get_db
from .models import User
from .config import settings
from .admin_models import AdminRole

router = APIRouter(prefix="/v1/admob", tags=["admob"])
AD_UNIT = "ca-app-pub-9842221080536523/8782909853"
KEYS_URL = "https://gstatic.com/admob/reward/verifier-keys.json"
REWARD_AMOUNT = 5
DAILY_LIMIT = 5
CLAIM_TTL = timedelta(minutes=20)
KEY_CACHE_SECONDS = 3600
_cache_lock = Lock()
_cached_keys = ({}, 0.0)


def _utc(value):
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def enabled():
    return os.getenv("LIDYACHAT_ADMOB_REWARDS_ENABLED", "false").lower() == "true"


def pilot_allowed(user_id):
    # Fail closed: enabling rewards without an allowlist pays nobody.
    permitted = {
        item.strip()
        for item in os.getenv(
            "LIDYACHAT_ADMOB_PILOT_USER_IDS", ""
        ).split(",")
        if item.strip()
    }
    public_enabled = os.getenv(
        "LIDYACHAT_ADMOB_ALL_USERS_ENABLED", "false"
    ).lower() == "true"

    return enabled() and (
        public_enabled or str(user_id) in permitted
    )


def preview_enabled():
    """Preview claims are disabled unless explicitly authorized."""
    return (
        not enabled()
        and os.getenv("LIDYACHAT_ADMOB_SSV_VERIFY_ONLY", "false").lower() == "true"
        and os.getenv("LIDYACHAT_ADMOB_PREVIEW_CLAIMS_ENABLED", "false").lower() == "true"
    )


def preview_allowed(user_id):
    if not preview_enabled():
        return False
    permitted = {
        item.strip()
        for item in os.getenv("LIDYACHAT_ADMOB_PREVIEW_USER_IDS", "").split(",")
        if item.strip()
    }
    return bool(permitted) and str(user_id) in permitted


class AdmobClaim(Base):
    __tablename__ = "admob_reward_claims_v2"
    nonce_digest: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    transaction_id: Mapped[str | None] = mapped_column(String(128), unique=True, nullable=True)


class AdmobReward(Base):
    __tablename__ = "admob_rewards_v2"
    transaction_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    rewarded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    __table_args__ = (UniqueConstraint("transaction_id", "user_id", name="uq_admob_tx_user_v2"),)


class AdmobRestrictedWallet(Base):
    __tablename__ = "admob_restricted_wallets_v15"

    user_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True
    )
    balance: Mapped[int] = mapped_column(
        BigInteger,
        default=0,
        server_default="0",
        nullable=False
    )
    __table_args__ = (
        CheckConstraint(
            "balance >= 0",
            name="ck_admob_wallet_nonnegative_v15"
        ),
    )


# LidyaChat Advertisement Center V1

class AdmobCenterChange(Base):
    __tablename__ = "admob_center_changes_v1"

    id: Mapped[int] = mapped_column(
        Integer, primary_key=True, autoincrement=True
    )
    actor_id: Mapped[str] = mapped_column(
        String(64), nullable=False
    )
    paused: Mapped[bool] = mapped_column(
        Boolean, nullable=False
    )
    reason: Mapped[str] = mapped_column(
        String(200), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )


class AdmobCenterUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    paused: StrictBool
    revision: int = Field(strict=True, ge=0)
    reason: str = Field(min_length=3, max_length=200)


class AdmobPassiveChange(Base):
    __tablename__ = "admob_passive_changes_v6"

    id: Mapped[int] = mapped_column(
        Integer, primary_key=True, autoincrement=True
    )
    actor_id: Mapped[str] = mapped_column(
        String(64), nullable=False
    )
    native_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False
    )
    banner_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False
    )
    reason: Mapped[str] = mapped_column(
        String(200), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )


class AdmobPassiveUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    native_enabled: StrictBool
    banner_enabled: StrictBool
    revision: int = Field(strict=True, ge=0)
    reason: str = Field(min_length=3, max_length=200)


def passive_latest(db):
    return db.scalar(
        select(AdmobPassiveChange)
        .order_by(AdmobPassiveChange.id.desc())
        .limit(1)
    )


def passive_readiness(kind, admin_enabled):
    from .admob_exemptions import threshold

    if kind not in ("native", "banner"):
        raise ValueError("Invalid advertisement kind")

    prefix = "LIDYACHAT_ADMOB_" + kind.upper()

    live = os.getenv(
        prefix + "_LIVE_ENABLED", "false"
    ).lower() == "true"

    test = os.getenv(
        prefix + "_TEST_ENABLED", "false"
    ).lower() == "true"

    allowlist = {
        value.strip()
        for value in os.getenv(
            prefix + "_TEST_USER_IDS", ""
        ).split(",")
        if value.strip()
    }

    vip_min = threshold(
        "LIDYACHAT_ADMOB_VIP_EXEMPT_MIN", 12
    )

    noble_min = threshold(
        "LIDYACHAT_ADMOB_NOBILITY_EXEMPT_MIN", 4
    )

    valid = vip_min is not None and noble_min is not None

    blockers = []

    if not center_enabled():
        blockers.append("center_disabled")

    if not admin_enabled:
        blockers.append("center_paused")

    if not live:
        blockers.append("live_environment_disabled")

    if not valid:
        blockers.append("configuration_invalid")

    return {
        "live_server_ready": not blockers,
        "test_server_ready": bool(
            center_enabled()
            and admin_enabled
            and test
            and allowlist
            and valid
        ),
        "test_allowlist_configured": bool(allowlist),
        "vip_exempt_min": vip_min,
        "nobility_exempt_min": noble_min,
        "blockers": blockers,
        "device_verification_required": True,
    }


def passive_snapshot(db):
    row = passive_latest(db)

    return {
        "readiness": {
            kind: passive_readiness(
                kind,
                bool(row and getattr(row, kind + "_enabled"))
            )
            for kind in ("native", "banner")
        },
        "revision": row.id if row else 0,
        "native_enabled": bool(row and row.native_enabled),
        "banner_enabled": bool(row and row.banner_enabled),
        "mode": "live_available" if any(
            os.getenv(
                "LIDYACHAT_ADMOB_" + kind + "_LIVE_ENABLED",
                "false"
            ).lower() == "true"
            for kind in ("NATIVE", "BANNER")
        ) else "test_only",
        "native_live_environment_enabled": os.getenv(
            "LIDYACHAT_ADMOB_NATIVE_LIVE_ENABLED", "false"
        ).lower() == "true",
        "banner_live_environment_enabled": os.getenv(
            "LIDYACHAT_ADMOB_BANNER_LIVE_ENABLED", "false"
        ).lower() == "true",
        "native_environment_enabled": os.getenv(
            "LIDYACHAT_ADMOB_NATIVE_TEST_ENABLED", "false"
        ).lower() == "true",
        "banner_environment_enabled": os.getenv(
            "LIDYACHAT_ADMOB_BANNER_TEST_ENABLED", "false"
        ).lower() == "true",
    }


def passive_gate(db, kind, policy):
    if not policy.get("enabled"):
        return policy

    if kind not in ("native", "banner"):
        raise ValueError("Invalid advertisement kind")

    if not center_enabled():
        return {
            **policy, "enabled": False,
            "mode": "disabled",
            "reason": "center_disabled",
        }

    state = passive_snapshot(db)

    if not state[kind + "_enabled"]:
        return {
            **policy, "enabled": False,
            "mode": "disabled",
            "reason": "center_paused",
        }

    return policy


def passive_update(db, user, payload):
    require_center_owner(db, user, lock=True)

    state = passive_snapshot(db)

    if payload.revision != state["revision"]:
        raise HTTPException(409, "Ayar degisti")

    reason = payload.reason.strip()

    if len(reason) < 3:
        raise HTTPException(422, "Gecersiz neden")

    if (
        payload.native_enabled != state["native_enabled"]
        or payload.banner_enabled != state["banner_enabled"]
    ):
        db.add(AdmobPassiveChange(
            actor_id=user.id,
            native_enabled=payload.native_enabled,
            banner_enabled=payload.banner_enabled,
            reason=reason,
            created_at=datetime.now(timezone.utc),
        ))

        db.commit()

    return passive_snapshot(db)


def center_enabled():
    return os.getenv(
        "LIDYACHAT_ADMOB_CENTER_ENABLED", "false"
    ).lower() == "true"


def center_latest(db):
    return db.scalar(
        select(AdmobCenterChange)
        .order_by(AdmobCenterChange.id.desc())
        .limit(1)
    )


def new_claims_paused(db):
    if not center_enabled():
        return False

    row = center_latest(db)
    return bool(row and row.paused)


def require_center_owner(db, user, lock=False):
    if not center_enabled():
        raise HTTPException(503, "Reklam merkezi pasif")

    owner = settings.security_owner_public_id

    if (
        not owner
        or not user.is_active
        or not hmac.compare_digest(
            str(user.public_id), str(owner)
        )
    ):
        raise HTTPException(403, "Reklam merkezi yetkisi yok")

    query = select(AdminRole).where(
        AdminRole.user_id == user.id
    ).execution_options(populate_existing=True)

    if lock:
        query = query.with_for_update()

    role = db.scalar(query)

    if not role or role.role != "DA":
        raise HTTPException(403, "DA yetkisi gerekli")


def center_snapshot(db):
    latest = center_latest(db)
    now = datetime.now(timezone.utc)
    today = now.replace(
        hour=0, minute=0, second=0, microsecond=0
    )

    periods = {}

    for label, offset in [
        ("today", 0),
        ("seven_days", 6),
        ("thirty_days", 29),
    ]:
        start = today - timedelta(days=offset)

        count, amount, users = db.execute(
            select(
                func.count(AdmobReward.transaction_id),
                func.coalesce(func.sum(AdmobReward.amount), 0),
                func.count(func.distinct(AdmobReward.user_id)),
            ).where(
                AdmobReward.rewarded_at >= start,
                AdmobReward.rewarded_at <= now,
            )
        ).one()

        periods[label] = {
            "verified_rewards": int(count),
            "reward_lidya": int(amount),
            "unique_users": int(users),
        }

    history = db.scalars(
        select(AdmobCenterChange)
        .order_by(AdmobCenterChange.id.desc())
        .limit(20)
    ).all()

    return {
        "revision": latest.id if latest else 0,
        "paused": bool(latest and latest.paused),
        "environment_enabled": enabled(),
        "public_enabled": os.getenv(
            "LIDYACHAT_ADMOB_ALL_USERS_ENABLED", "false"
        ).lower() == "true",
        "reward_amount": REWARD_AMOUNT,
        "daily_limit": DAILY_LIMIT,
        "timezone": "UTC",
        "periods": periods,
        "history": [
            {
                "revision": row.id,
                "paused": row.paused,
                "reason": row.reason,
                "created_at": _utc(row.created_at).isoformat(),
            }
            for row in history
        ],
    }


def center_update(db, user, payload):
    require_center_owner(db, user, lock=True)

    reason = payload.reason.strip()
    if len(reason) < 3:
        raise HTTPException(422, "Gecerli neden gerekli")

    latest = center_latest(db)
    revision = latest.id if latest else 0

    if revision != payload.revision:
        raise HTTPException(409, "Ayar degisti, yeniden yukleyin")

    if bool(latest and latest.paused) != payload.paused:
        db.add(AdmobCenterChange(
            actor_id=user.id,
            paused=payload.paused,
            reason=reason,
            created_at=datetime.now(timezone.utc),
        ))
        db.commit()

    return center_snapshot(db)


def total_lidya(db, user):
    wallet = db.get(AdmobRestrictedWallet, user.id)
    return int(user.lidya or 0) + (
        int(wallet.balance) if wallet else 0
    )


class ClaimOut(BaseModel):
    custom_data: str
    expires_at: datetime
    max_daily: int = DAILY_LIMIT
    reward: int = REWARD_AMOUNT


def _keyset():
    global _cached_keys
    with _cache_lock:
        if _cached_keys[0] and time.monotonic() < _cached_keys[1]:
            return _cached_keys[0]
        try:
            response = requests.get(KEYS_URL, timeout=5)
            response.raise_for_status()
            payload = response.json()
            keyset = {}
            for item in payload["keys"]:
                key = serialization.load_pem_public_key(item["pem"].encode("ascii"))
                if isinstance(key, ec.EllipticCurvePublicKey):
                    keyset[str(item["keyId"])] = key
            if not keyset:
                raise ValueError("No valid public keys")
            _cached_keys = (keyset, time.monotonic() + KEY_CACHE_SECONDS)
            return keyset
        except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
            raise HTTPException(503, "SSV anahtar servisi gecici olarak kullanilamiyor") from exc


def verified_fields(raw_query: bytes, keys=None):
    """Strictly preserve Google's signed parameter order and raw encoding."""
    if not raw_query or len(raw_query) > 4096:
        raise HTTPException(400, "Gecersiz SSV istegi")
    try:
        query = raw_query.decode("ascii")
        parts = query.split("&")
        if len(parts) < 7 or not parts[-2].startswith("signature=") or not parts[-1].startswith("key_id="):
            raise ValueError("invalid SSV signature location")
        signed = "&".join(parts[:-2])
        pairs = parse_qsl(query, keep_blank_values=True, strict_parsing=True)
        fields = dict(pairs)
        if len(fields) != len(pairs):
            raise ValueError("duplicate fields")
        signature = fields["signature"]
        key_id = fields["key_id"]
        if not key_id.isdecimal():
            raise ValueError("bad key id")
        sig_bytes = base64.urlsafe_b64decode(signature + "=" * (-len(signature) % 4))
        key = (keys if keys is not None else _keyset()).get(key_id)
        if key is None:
            raise ValueError("unknown key id")
        key.verify(sig_bytes, signed.encode("ascii"), ec.ECDSA(hashes.SHA256()))
        return fields
    except (InvalidSignature, ValueError, KeyError, UnicodeError, TypeError) as exc:
        raise HTTPException(403, "SSV imza dogrulamasi basarisiz") from exc


class ClaimStatusIn(BaseModel):
    custom_data: str


def claim_status_for(db, user_id, nonce):
    import re

    if not re.fullmatch(r"[A-Za-z0-9_-]{24,128}", nonce):
        raise HTTPException(422, "Gecersiz odul kodu")

    claim = db.get(
        AdmobClaim,
        sha256(nonce.encode()).hexdigest()
    )

    if claim is None or claim.user_id != user_id:
        raise HTTPException(404, "Odul istegi bulunamadi")

    if claim.consumed_at is not None:
        reward = (
            db.get(AdmobReward, claim.transaction_id)
            if claim.transaction_id else None
        )

        if reward is not None and reward.user_id == user_id:
            return {
                "status": "credited",
                "reward": int(reward.amount)
            }

        return {
            "status": "no_credit",
            "reward": 0
        }

    if _utc(claim.expires_at) < datetime.now(timezone.utc):
        return {
            "status": "expired",
            "reward": 0
        }

    return {
        "status": "pending",
        "reward": 0
    }


# V3.2: Native placement preview.
# Production advertising remains disabled.
def native_placement_policy(user_id):
    permitted = {
        value.strip()
        for value in os.getenv(
            "LIDYACHAT_ADMOB_NATIVE_TEST_USER_IDS", ""
        ).split(",")
        if value.strip()
    }

    active = (
        os.getenv(
            "LIDYACHAT_ADMOB_NATIVE_TEST_ENABLED", "false"
        ).lower() == "true"
        and str(user_id) in permitted
    )

    return {
        "enabled": active,
        "mode": "test" if active else "disabled",
        "placement": "explore",
        "interval": 8,
        "max_slots": 3,
    }


def banner_placement_policy(user_id):
    permitted = {
        value.strip()
        for value in os.getenv(
            "LIDYACHAT_ADMOB_BANNER_TEST_USER_IDS", ""
        ).split(",")
        if value.strip()
    }

    active = (
        os.getenv(
            "LIDYACHAT_ADMOB_BANNER_TEST_ENABLED", "false"
        ).lower() == "true"
        and str(user_id) in permitted
    )

    return {
        "enabled": active,
        "mode": "test" if active else "disabled",
        "placement": "explore",
        "max_session_seconds": 60,
    }



# V11: Independent production policies.
# Legacy clients retain their test-only endpoints.
def production_passive_policy(kind, user_id):
    if kind not in ("native", "banner"):
        raise ValueError("Invalid advertisement kind")

    prefix = "LIDYACHAT_ADMOB_" + kind.upper()

    test_users = {
        value.strip()
        for value in os.getenv(
            prefix + "_TEST_USER_IDS", ""
        ).split(",")
        if value.strip()
    }

    policy = (
        native_placement_policy(user_id)
        if kind == "native"
        else banner_placement_policy(user_id)
    )

    # Never expose live ads to designated test users.
    if str(user_id) in test_users:
        return policy

    live_enabled = os.getenv(
        prefix + "_LIVE_ENABLED", "false"
    ).lower() == "true"

    return {
        **policy,
        "enabled": live_enabled,
        "mode": "live" if live_enabled else "disabled",
        **({"max_session_seconds": 1800}
           if kind == "banner" and live_enabled else {}),
    }


def register_auth(current_user):

    @router.get("/banner/policy/v11")
    def banner_policy_v11(
        response: Response,
        user: User = Depends(current_user),
        db: Session = Depends(get_db),
    ):
        from .admob_exemptions import apply_passive_exemptions

        response.headers["Cache-Control"] = "no-store"

        policy = production_passive_policy(
            "banner", user.id
        )

        policy = apply_passive_exemptions(
            db, user, policy
        )

        return passive_gate(db, "banner", policy)

    @router.get("/native/policy/v11")
    def native_policy_v11(
        response: Response,
        user: User = Depends(current_user),
        db: Session = Depends(get_db),
    ):
        from .admob_exemptions import apply_passive_exemptions

        response.headers["Cache-Control"] = "no-store"

        policy = production_passive_policy(
            "native", user.id
        )

        policy = apply_passive_exemptions(
            db, user, policy
        )

        return passive_gate(db, "native", policy)


    @router.get("/banner/policy")
    def banner_policy(
        response: Response,
        user: User = Depends(current_user),
        db: Session = Depends(get_db),
    ):
        from .admob_exemptions import (
            apply_passive_exemptions,
        )

        response.headers["Cache-Control"] = "no-store"

        policy = apply_passive_exemptions(
            db,
            user,
            banner_placement_policy(user.id)
        )

        return passive_gate(db, "banner", policy)


    @router.get("/native/policy")
    def native_policy(
        response: Response,
        user: User = Depends(current_user),
        db: Session = Depends(get_db),
    ):
        from .admob_exemptions import (
            apply_passive_exemptions,
        )

        response.headers["Cache-Control"] = "no-store"

        policy = apply_passive_exemptions(
            db,
            user,
            native_placement_policy(user.id)
        )

        return passive_gate(db, "native", policy)


    @router.get("/admin/passive")
    def get_passive_settings(
        response: Response,
        user: User = Depends(current_user),
        db: Session = Depends(get_db),
    ):
        require_center_owner(db, user)
        response.headers["Cache-Control"] = "no-store"
        return passive_snapshot(db)

    @router.put("/admin/passive")
    def update_passive_settings(
        payload: AdmobPassiveUpdate,
        response: Response,
        user: User = Depends(current_user),
        db: Session = Depends(get_db),
    ):
        response.headers["Cache-Control"] = "no-store"
        return passive_update(db, user, payload)

    @router.get("/admin/report")
    def get_admin_report(
        response: Response,
        days: int = 7,
        user: User = Depends(current_user),
        db: Session = Depends(get_db),
    ):
        from .admob_reporting import get_report

        require_center_owner(db, user)

        response.headers["Cache-Control"] = "no-store"

        if days not in (7, 30):
            raise HTTPException(
                422, "Gecersiz rapor donemi"
            )

        return get_report(days)

    @router.get("/admin/center")
    def get_center(
        user: User = Depends(current_user),
        db: Session = Depends(get_db),
    ):
        require_center_owner(db, user)
        return center_snapshot(db)

    @router.put("/admin/center")
    def update_center(
        payload: AdmobCenterUpdate,
        user: User = Depends(current_user),
        db: Session = Depends(get_db),
    ):
        return center_update(db, user, payload)

    @router.post("/claim/status")
    def get_claim_status(
        payload: ClaimStatusIn,
        user: User = Depends(current_user),
        db: Session = Depends(get_db)
    ):
        return claim_status_for(
            db, user.id, payload.custom_data
        )


    @router.get("/status")
    def reward_status(
        user: User = Depends(current_user),
        db: Session = Depends(get_db),
    ):
        paused = new_claims_paused(db)
        live = not paused and pilot_allowed(user.id)
        preview = not paused and preview_allowed(user.id)

        now = datetime.now(timezone.utc)
        day_start = now.replace(
            hour=0, minute=0, second=0, microsecond=0
        )
        daily_count = db.execute(
            select(func.count()).select_from(AdmobReward).where(
                AdmobReward.user_id == user.id,
                AdmobReward.rewarded_at >= day_start,
                AdmobReward.rewarded_at < day_start + timedelta(days=1),
            )
        ).scalar_one()

        daily_count = min(int(daily_count), DAILY_LIMIT)
        daily_remaining = max(0, DAILY_LIMIT - daily_count)

        wallet = db.get(
            AdmobRestrictedWallet, user.id
        )

        return {
            "ad_reward_balance": (
                int(wallet.balance) if wallet else 0
            ),
            "reward_transferable": False,
            "mode": (
                "live" if live else
                "preview" if preview else
                "disabled"
            ),
            "preview_allowed": preview,
            "rewards_enabled": live,
            "reward_amount": REWARD_AMOUNT,
            "daily_limit": DAILY_LIMIT,
            "daily_used": daily_count,
            "daily_remaining": daily_remaining,
            "daily_reward_remaining": daily_remaining * REWARD_AMOUNT,
            "message": (
                "Reklam odulleri aktif" if live else
                "Test onizlemesi kullanilabilir" if preview else
                "Reklam odulleri henuz aktif degil"
            )
        }

    @router.post("/claim", response_model=ClaimOut)
    def create_claim(db: Session = Depends(get_db), user: User = Depends(current_user)):
        if new_claims_paused(db):
            raise HTTPException(503, "Reklam odulleri duraklatildi")

        if not pilot_allowed(user.id) and not preview_allowed(user.id):
            raise HTTPException(503, "Reklam odulleri henuz acilmadi")
        now = datetime.now(timezone.utc)

        if enabled():
            day_start = now.replace(
                hour=0, minute=0, second=0, microsecond=0
            )
            daily_count = db.execute(
                select(func.count()).select_from(AdmobReward).where(
                    AdmobReward.user_id == user.id,
                    AdmobReward.rewarded_at >= day_start,
                    AdmobReward.rewarded_at < day_start + timedelta(days=1),
                )
            ).scalar_one()

            if daily_count >= DAILY_LIMIT:
                raise HTTPException(
                    409, "Gunluk 5 reklam odulu siniri doldu"
                )

        nonce = secrets.token_urlsafe(32)
        db.add(AdmobClaim(nonce_digest=sha256(nonce.encode()).hexdigest(), user_id=user.id,
                           created_at=now, expires_at=now + CLAIM_TTL))
        db.commit()
        return ClaimOut(custom_data=nonce, expires_at=now + CLAIM_TTL)

    return router


@router.get("/ssv", include_in_schema=False)
def ssv_callback(request: Request, db: Session = Depends(get_db)):
    rewards_active = enabled()
    verify_only = os.getenv(
        "LIDYACHAT_ADMOB_SSV_VERIFY_ONLY", "false"
    ).lower() == "true"

    if not rewards_active and not verify_only:
        raise HTTPException(503, "AdMob SSV pasif")

    fields = verified_fields(request.scope.get("query_string", b""))

    try:
        tx = fields["transaction_id"]
        nonce = fields.get("custom_data", "")
        stamp = int(fields["timestamp"])
        if not (8 <= len(tx) <= 128 and all(ch in "0123456789abcdefABCDEF" for ch in tx)):
            raise ValueError("transaction")
        # Google URL test uses a signed sample ad unit and transaction ID.
        # Accept it only in verification-only mode; never award Lidya.
        google_url_test = (
            verify_only and not rewards_active
            and fields["ad_unit"] == "1234567890"
            and tx == "123456789"
        )
        if not google_url_test and fields["ad_unit"] not in (AD_UNIT.split("/")[-1], AD_UNIT):
            raise ValueError("ad unit")
        if fields["reward_item"] != "Lidya" or int(fields["reward_amount"]) != REWARD_AMOUNT:
            raise ValueError("reward")
        event_at = datetime.fromtimestamp(stamp / 1000, tz=timezone.utc)
        now = datetime.now(timezone.utc)
        if abs((now - event_at).total_seconds()) > 1200:
            raise ValueError("timestamp")
        if rewards_active and not (24 <= len(nonce) <= 128):
            raise ValueError("nonce")
        if not rewards_active and nonce and len(nonce) > 128:
            raise ValueError("nonce")
    except (KeyError, ValueError, OverflowError, OSError) as exc:
        raise HTTPException(400, "SSV alanlari gecersiz") from exc

    # Google dashboard URL test has no user claim.
    # Keep its signed verification compatible with preview mode.
    if not rewards_active:
        if not preview_enabled() or google_url_test:
            return {"ok": True, "verification_only": True}

        if not nonce or not (24 <= len(nonce) <= 128):
            raise HTTPException(400, "Preview odul kodu gerekli")

        claim = db.get(
            AdmobClaim, sha256(nonce.encode()).hexdigest()
        )
        if claim is None:
            raise HTTPException(404, "Preview odul kodu bulunamadi")

        if not preview_allowed(claim.user_id):
            raise HTTPException(403, "Preview kullanicisi yetkisiz")

        user = db.execute(
            select(User).where(User.id == claim.user_id).with_for_update()
        ).scalar_one_or_none()

        if user is None or not user.is_active:
            raise HTTPException(403, "Kullanici uygun degil")

        db.refresh(claim)

        # Prevent a Google transaction from being assigned to a second claim.
        existing = db.execute(
            select(AdmobClaim).where(AdmobClaim.transaction_id == tx)
        ).scalar_one_or_none()
        if existing is not None and existing.nonce_digest != claim.nonce_digest:
            raise HTTPException(409, "Google islemi zaten kullanilmis")

        if claim.consumed_at is not None:
            if claim.transaction_id == tx:
                return {
                    "ok": True,
                    "verification_only": True,
                    "duplicate": True
                }
            raise HTTPException(409, "Preview kodu kullanilmis")

        if (_utc(claim.expires_at) < now
                or event_at < _utc(claim.created_at) - timedelta(seconds=30)):
            raise HTTPException(409, "Preview kodunun suresi dolmus")

        if "user_id" in fields and fields["user_id"] != user.id:
            raise HTTPException(403, "Kullanici uyusmuyor")

        claim.consumed_at = now
        claim.transaction_id = tx
        db.commit()

        # CRITICAL: No AdmobReward entry and no Lidya balance change.
        return {
            "ok": True,
            "verification_only": True,
            "preview_claim_consumed": True
        }

    # Database transaction and row lock serialize claims of the same user.
    claim = db.get(AdmobClaim, sha256(nonce.encode()).hexdigest())
    if claim is None:
        raise HTTPException(404, "Gecerli odul istegi bulunamadi")
    user = db.execute(select(User).where(User.id == claim.user_id).with_for_update()).scalar_one_or_none()
    if user is None or not user.is_active:
        raise HTTPException(403, "Kullanici uygun degil")
    if not pilot_allowed(user.id):
        raise HTTPException(403, "Gercek reklam odulu icin yetki yok")
    # Re-read claim once user lock has been obtained to observe concurrent claims.
    db.refresh(claim)
    previous = db.get(AdmobReward, tx)
    if previous is not None:
        if claim.transaction_id == tx and previous.user_id == user.id:
            return {"ok": True, "duplicate": True}
        raise HTTPException(409, "Islem daha once kullanilmis")
    if claim.consumed_at is not None or _utc(claim.expires_at) < now or event_at < _utc(claim.created_at) - timedelta(seconds=30):
        raise HTTPException(409, "Odul istegi kullanilmis veya suresi dolmus")
    if "user_id" in fields and fields["user_id"] != user.id:
        raise HTTPException(403, "Kullanici uyusmuyor")
    day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    count = db.execute(select(func.count()).select_from(AdmobReward).where(
        AdmobReward.user_id == user.id, AdmobReward.rewarded_at >= day_start,
        AdmobReward.rewarded_at < day_start + timedelta(days=1))).scalar_one()
    if count >= DAILY_LIMIT:
        raise HTTPException(409, "Gunluk odul siniri doldu")
    claim.consumed_at = now
    claim.transaction_id = tx
    db.add(AdmobReward(transaction_id=tx, user_id=user.id, amount=REWARD_AMOUNT, rewarded_at=now))
    # V15: Never credit the transferable wallet.
    # The existing user row lock serializes rewards.
    wallet = db.get(AdmobRestrictedWallet, user.id)

    if wallet is None:
        wallet = AdmobRestrictedWallet(
            user_id=user.id,
            balance=REWARD_AMOUNT
        )
        db.add(wallet)
    else:
        wallet.balance += REWARD_AMOUNT
    db.commit()
    return {"ok": True, "reward": REWARD_AMOUNT}
