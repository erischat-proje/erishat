"""V4 permanent wheel ownership and transaction history."""

from datetime import date, datetime

from fastapi import HTTPException

from sqlalchemy import (
    BigInteger,
    Integer,
    String,
    Date,
    DateTime,
    ForeignKey,
    UniqueConstraint,
    CheckConstraint,
    select,
)

from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from . import welcome_wheel as w
from . import welcome_wheel_pricing as pricing

from .welcome_wheel_rewards import find_reward


class PaidWheelSpin(Base):
    __tablename__ = "welcome_wheel_paid_spins"

    __table_args__ = (
        UniqueConstraint(
            "user_id", "request_id",
            name="uq_paid_wheel_request",
        ),
        UniqueConstraint(
            "user_id", "wheel", "spin_number",
            name="uq_paid_wheel_progress",
        ),
        UniqueConstraint(
            "user_id", "wheel", "asset_key",
            name="uq_paid_wheel_ownership",
        ),
        CheckConstraint(
            "spin_number BETWEEN 1 AND 5",
            name="ck_paid_wheel_progress",
        ),
        CheckConstraint(
            "price > 0",
            name="ck_paid_wheel_price",
        ),
        CheckConstraint(
            "balance_after >= 0",
            name="ck_paid_wheel_balance",
        ),
        CheckConstraint(
            "slot BETWEEN 0 AND 7",
            name="ck_paid_wheel_slot",
        ),
    )

    id: Mapped[str] = mapped_column(
        String(32),
        primary_key=True,
    )

    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )

    request_id: Mapped[str] = mapped_column(
        String(36),
        nullable=False,
    )

    wheel: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
    )

    week_id: Mapped[date] = mapped_column(
        Date,
        nullable=False,
    )

    revision: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    spin_number: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    price: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
    )

    balance_after: Mapped[int] = mapped_column(
        BigInteger,
        nullable=False,
    )

    slot: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    cosmetic_type: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
    )

    asset_key: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )


def rows_for_wheel(db, user_id, wheel):
    pricing.starting_price(wheel)

    return list(db.scalars(
        select(PaidWheelSpin)
        .where(
            PaidWheelSpin.user_id == user_id,
            PaidWheelSpin.wheel == wheel,
        )
        .order_by(PaidWheelSpin.spin_number)
    ).all())


def validate_history(wheel, rows):
    base_price = rows[0].price if rows else None

    for index, row in enumerate(rows, 1):
        reward = find_reward(
            row.asset_key,
            row.cosmetic_type,
        )

        if (
            row.wheel != wheel
            or row.spin_number != index
            or not reward
            or reward["wheel"] != wheel
            or not 0 <= row.slot <= 7
            or w.PREMIUM_SLOT_KINDS[row.slot]
                != row.cosmetic_type
            or row.price != pricing.price_for_count(
                wheel,index-1,base_price
            )
            or row.balance_after < 0
        ):
            raise ValueError(
                "Invalid permanent wheel history"
            )

    return pricing.owned_keys_for(
        wheel,
        [row.asset_key for row in rows],
    )


def transaction_json(row):
    reward = find_reward(
        row.asset_key,
        row.cosmetic_type,
    )

    if not reward or reward["wheel"] != row.wheel:
        raise ValueError("Invalid reward record")

    return {
        "transaction_id": row.id,
        "request_id": row.request_id,
        "wheel": row.wheel,
        "week_id": row.week_id.isoformat(),
        "spin_number": row.spin_number,
        "charged_lidya": row.price,
        "balance_after": row.balance_after,
        "created_at": w.utc(
            row.created_at
        ).isoformat(),
        "award": {
            "wheel": row.wheel,
            "slot": row.slot,
            "type": row.cosmetic_type,
            "name": reward["name"],
            "asset_key": row.asset_key,
            "asset": reward["preview_asset"],
            "source": "welcome_wheel",
            "permanent": True,
            "expires_at": None,
        },
    }


def collection_base_price(wheel, rows, config=None):
    # Existing collectors retain their first paid price.
    if rows:
        return rows[0].price

    if config is not None:
        return config.paid_start_prices.get(
            wheel,pricing.starting_price(wheel)
        )

    return pricing.starting_price(wheel)


def collection_state(db, user, wheel, config=None):
    if (
        not user.is_active
        or wheel not in pricing.wheels_for_gender(
            user.gender
        )
    ):
        raise HTTPException(
            403, "Bu koleksiyona erişilemez"
        )

    return recorded_collection_state(
        db,user, wheel, config
    )


def recorded_collection_state(db, user, wheel, config=None):
    # Internal projection. Public callers enforce ownership/gender.
    rows = rows_for_wheel(
        db,user.id,wheel
    )

    owned = validate_history(wheel,rows)

    quote = pricing.collection_quote(
        wheel,owned,
        collection_base_price(wheel,rows,config),
    )

    return {
        **quote,
        "name": w.NAMES[wheel],
        "theme": w.THEMES[wheel],
        "wheel_asset":
            f"welcome-wheel-v3/wheels/{wheel}.webp",
        "last_paid": (
            rows[-1].price if rows else 0
        ),
        "total_spent": sum(
            row.price for row in rows
        ),
        "transactions": [
            transaction_json(row)
            for row in rows
        ],
    }


def collections_for_user(db, user, config=None):
    if not user.is_active:
        return []

    return [
        collection_state(db, user, wheel, config)
        for wheel in pricing.wheels_for_gender(
            user.gender
        )
    ]


# === V4.2.2 ATOMIC PAID SPINS ===

import os
import json
import secrets

from uuid import uuid4

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    UUID4,
)

from sqlalchemy import update

from .models import User
from . import staff_identity


class PaidSpinRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: UUID4
    wheel: str = Field(max_length=32)
    week_id: date

    revision: int = Field(
        ge=1, strict=True
    )

    expected_spins: int = Field(
        ge=0, le=4, strict=True
    )

    expected_price: int = Field(
        gt=0,
        le=pricing.MAX_PRICE,
        strict=True,
    )


def enabled():
    return (
        w.enabled()
        and os.getenv(
            "LIDYACHAT_WELCOME_WHEEL_PAID_ENABLED",
            "false",
        ).strip().lower() == "true"
    )


def pilot_mode():
    return bool(os.getenv(
        "LIDYACHAT_WELCOME_WHEEL_PILOT_PUBLIC_IDS",
        "",
    ))


def pilot_ids():
    raw = os.getenv(
        "LIDYACHAT_WELCOME_WHEEL_PILOT_PUBLIC_IDS",
        "",
    )

    values = [x.strip() for x in raw.split(",")]

    if not all(
        len(x)==10 and x.isascii() and x.isdigit()
        for x in values
    ):
        return set()

    return set(values)


def pilot_allowed(user):
    return bool(
        user is not None
        and str(user.public_id) in pilot_ids()
    )


def sales_allowed(user):
    if not w.enabled():
        return False

    if pilot_mode():
        return pilot_allowed(user)

    return enabled()


def paid_eligible(user):
    return bool(
        user is not None
        and w.appearance_allowed(user)
        and user.profile_completed
    )


def spin_receipt(row, replay=False):
    return {
        **transaction_json(row),
        "already_used": replay,
        "next_price_at_purchase":
            row.price * 2 if row.spin_number < 5 else None,
        "completed": row.spin_number == 5,
    }


def record_debit(db, spin):
    from .system_data import LidyaLedger

    db.execute(
        LidyaLedger.__table__.insert().values(
            user_id=spin.user_id,
            delta=-spin.price,
            balance_after=spin.balance_after,
            operation="welcome_wheel_paid",
            actor_id=spin.user_id,
            reference_id=spin.id,
            details=json.dumps({
                "wheel":spin.wheel,
                "spin_number":spin.spin_number,
                "asset_key":spin.asset_key,
                "request_id":spin.request_id,
                "permanent":True,
            },ensure_ascii=False),
        )
    )


def draw_paid(db, user_id, payload, now=None):
    """Atomic paid spin. Caller commits or rolls back."""

    if not w.enabled() or not (
        paid_mode() or pilot_mode()
    ):
        raise HTTPException(
            503,
            "Ücretli çark sistemi kapalı",
        )

    # Same lock order as the original wheel:
    # configuration first, then account.
    row, config = w.read_config(
        db, lock=True
    )

    db.info.pop(
        staff_identity.CACHE,None
    )

    user = db.scalar(
        select(User)
        .where(User.id==user_id)
        .with_for_update()
        .execution_options(
            populate_existing=True
        )
    )

    now = now or w.now_utc()

    if not paid_eligible(user):
        raise HTTPException(
            403,
            "Çark kullanımına uygun hesap gerekli",
        )

    if not sales_allowed(user):
        raise HTTPException(
            403,
            "Pilot çark erişimi bulunmuyor",
        )

    previous = db.scalar(
        select(PaidWheelSpin)
        .where(
            PaidWheelSpin.user_id==user_id,
            PaidWheelSpin.request_id==
                str(payload.request_id),
        )
    )

    # Retry returns the original receipt.
    if previous is not None:
        if (
            previous.wheel != payload.wheel
            or previous.week_id != payload.week_id
            or previous.revision != payload.revision
            or previous.price != payload.expected_price
            or previous.spin_number !=
                payload.expected_spins+1
        ):
            raise HTTPException(
                409,
                "İşlem anahtarı başka isteğe ait",
            )

        return spin_receipt(
            previous,replay=True
        )

    if not row or not config.premium_rewards:
        raise HTTPException(
            503,
            "Premium çark etkin değil",
        )

    week = w.resolve(
        config.rotation(),now
    )

    active = week["selected"].get(
        user.gender
    )

    if (
        not active
        or active != payload.wheel
        or active not in pricing.wheels_for_gender(
            user.gender
        )
        or payload.week_id.isoformat()
            != week["week_id"]
        or payload.revision != row.revision
    ):
        raise HTTPException(
            409,
            "Çark değişti; ekranı yenile",
        )

    history = rows_for_wheel(
        db,user.id,active
    )

    owned = validate_history(
        active,history
    )

    quote = pricing.collection_quote(
        active,owned,
        collection_base_price(active,history,config),
    )

    if quote["completed"]:
        raise HTTPException(
            409,
            "Bu koleksiyon tamamlandı",
        )

    price = quote["current_price"]

    if (
        price is None
        or payload.expected_price != price
        or payload.expected_spins
            != quote["completed_spins"]
    ):
        raise HTTPException(
            409,
            "Çevirme ücreti değişti; yenile",
        )

    if int(user.lidya or 0) < price:
        raise HTTPException(
            402,"Yetersiz Lidya"
        )

    slots = pricing.paid_slots_for(
        active,config,owned
    )

    if not slots:
        raise HTTPException(
            409,
            "Kazanılabilecek nesne kalmadı",
        )

    point = secrets.randbelow(
        sum(s["weight"] for s in slots)
    )

    for slot in slots:
        point -= slot["weight"]

        if point < 0:
            break

    # Conditional debit, with actual resulting balance.
    users = User.__table__

    balance_after = db.execute(
        update(users)
        .where(
            users.c.id==user_id,
            users.c.lidya>=price,
        )
        .values(
            lidya=users.c.lidya-price
        )
        .returning(users.c.lidya)
    ).scalar_one_or_none()

    if balance_after is None:
        raise HTTPException(
            402,"Yetersiz Lidya"
        )

    db.expire(user,["lidya"])

    spin = PaidWheelSpin(
        id=uuid4().hex,
        user_id=user_id,
        request_id=str(payload.request_id),
        wheel=active,
        week_id=payload.week_id,
        revision=row.revision,
        spin_number=len(history)+1,
        price=price,
        balance_after=int(balance_after),
        slot=slot["slot"],
        cosmetic_type=slot["type"],
        asset_key=slot["asset_key"],
        created_at=now,
    )

    db.add(spin)
    db.flush()

    # One explicit ledger entry. Core UPDATE avoids
    # duplicating the ORM balance-history listener.
    record_debit(db,spin)

    return spin_receipt(spin)


# === V4.3.1 PERMANENT INVENTORY ===

def permanent_allowed(user):
    """Ownership is independent of the sales switch."""

    return bool(
        user is not None
        and user.is_active
        and user.gender in ("male", "female")
        and not staff_identity.role_for(user)
    )


def permanent_items(db, user, now=None):
    """Project permanent ownership without expiry or debit."""

    if not permanent_allowed(user):
        return []

    from .welcome_appearance import selected_key
    from .dealer_routes import require_role_cosmetics_unlocked

    wheels = pricing.wheels_for_gender(
        user.gender
    )

    rows = db.scalars(
        select(PaidWheelSpin)
        .where(
            PaidWheelSpin.user_id == user.id,
            PaidWheelSpin.wheel.in_(wheels),
        )
        .order_by(
            PaidWheelSpin.wheel,
            PaidWheelSpin.spin_number,
        )
    ).all()

    grouped = {
        wheel: [] for wheel in wheels
    }

    for row in rows:
        grouped[row.wheel].append(row)

    result = []

    for wheel in wheels:
        records = grouped[wheel]

        validate_history(wheel, records)

        for row in records:
            reward = find_reward(
                row.asset_key,
                row.cosmetic_type,
            )

            allowed = True

            if reward["type"] == "frame":
                try:
                    require_role_cosmetics_unlocked(
                        db, user.id
                    )
                except HTTPException as exc:
                    if exc.status_code != 403:
                        raise

                    allowed = False

            result.append({
                "type": reward["type"],
                "asset_key": reward["asset_key"],
                "asset": reward["preview_asset"],
                "equip_key": reward["asset_key"],
                "name": reward["name"] + " · Kalıcı",
                "source": "welcome_wheel",
                "ownership": "permanent",
                "wheel": wheel,
                "tier": reward["tier"],
                "level": 0,
                "permanent": True,
                "expires_at": None,
                "duration_days": None,
                "expired": False,
                "exclusive": True,
                "shop_available": False,
                "earned_at": w.utc(
                    row.created_at
                ).isoformat(),
                "transaction_id": row.id,
                "equipped": bool(
                    allowed
                    and selected_key(
                        db,user,reward["type"]
                    ) == row.asset_key
                ),
                "locked": not allowed,
                "compatible": True,
                "activation_enabled": allowed,
            })

    return result


def permanent_keys(db, user, now=None):
    return {
        (item["type"], item["asset_key"])
        for item in permanent_items(
            db,user,now
        )
        if item["activation_enabled"]
    }


# === V4.4.1 PAID WHEEL HTTP API ===

from fastapi import APIRouter, Depends, Response
from sqlalchemy.exc import IntegrityError
from .db import get_db


def paid_mode():
    return os.getenv(
        "LIDYACHAT_WELCOME_WHEEL_PAID_ENABLED",
        "false",
    ).strip().lower() == "true"


def legacy_blocked():
    return paid_mode() or pilot_mode() or os.getenv(
        "LIDYACHAT_WELCOME_WHEEL_LEGACY_DISABLED",
        "false",
    ).strip().lower() == "true"


def visible_slots(wheel, config, owned_keys):
    owned = pricing.owned_keys_for(
        wheel, owned_keys
    )

    remaining = {
        slot["slot"]: slot
        for slot in pricing.paid_slots_for(
            wheel, config, owned
        )
    }

    result = []

    for slot in w.premium_slots_for(
        wheel, config
    ):
        item = remaining.get(slot["slot"])

        result.append({
            **slot,
            "weight": item["weight"] if item else 0,
            "probability":
                item["probability"] if item else 0,
            "owned": slot["asset_key"] in owned,
            "win_available": item is not None,
            "permanent": True,
            "duration_days": None,
        })

    return result


def paid_status(db, user, now=None):
    now = now or w.now_utc()

    if not sales_allowed(user):
        return {
            "available": False,
            "reason": (
                "pilot_only" if pilot_mode()
                else "disabled"
            ),
        }

    if not paid_eligible(user):
        return {
            "available": False,
            "reason": "ineligible",
        }

    row, config = w.read_config(db)

    if not row or not config.premium_rewards:
        return {
            "available": False,
            "reason": "premium_disabled",
        }

    week = w.resolve(
        config.rotation(), now
    )

    wheel = week["selected"].get(
        user.gender
    )

    if wheel not in pricing.wheels_for_gender(
        user.gender
    ):
        return {
            "available": False,
            "reason": "no_active_wheel",
            "pilot_access": (
                pilot_mode() and pilot_allowed(user)
            ),
        }

    state = collection_state(
        db,user,wheel,config
    )

    balance = int(user.lidya or 0)

    price = state["current_price"]

    affordable = bool(
        price is not None
        and balance >= price
    )

    return {
        **state,
        "available": True,
        "paid": True,
        "revision": row.revision,
        "week_id": week["week_id"],
        "starts_at": week["starts_at"],
        "ends_at": week["ends_at"],
        "balance": balance,
        "affordable": affordable,
        "can_spin": (
            affordable
            and not state["completed"]
        ),
        "slots": visible_slots(
            wheel,
            config,
            state["owned_assets"],
        ),
    }


def collection_overview(db, user):
    if not permanent_allowed(user):
        raise HTTPException(
            403,
            "Koleksiyona erişilemez",
        )

    _,config = w.read_config(db)

    collections = collections_for_user(
        db,user,config
    )

    return {
        "gender": user.gender,
        "collection_count": len(collections),
        "total_rewards": 25,
        "owned_count": sum(
            item["owned_count"]
            for item in collections
        ),
        "total_spent": sum(
            item["total_spent"]
            for item in collections
        ),
        "completed_collections": sum(
            item["completed"]
            for item in collections
        ),
        "collections": collections,
    }


def register_auth(current_user):
    router = APIRouter(
        prefix="/v1/welcome-wheel/paid",
        tags=["Permanent premium wheel"],
    )

    def no_cache(response):
        response.headers["Cache-Control"] = (
            "private, no-store"
        )

        response.headers["Vary"] = (
            "Authorization"
        )

    @router.get("/status")
    def status_route(
        response: Response,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        no_cache(response)

        return {
            **paid_status(db,user),
            "account_public_id":str(user.public_id),
        }

    @router.get("/collections")
    def collections_route(
        response: Response,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        no_cache(response)

        return collection_overview(
            db, user
        )

    @router.get("/history")
    def history_route(
        response: Response,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        no_cache(response)

        overview = collection_overview(
            db, user
        )

        records = [
            transaction
            for collection in overview["collections"]
            for transaction in collection["transactions"]
        ]

        records.sort(
            key=lambda item: (
                item["created_at"],
                item["transaction_id"],
            ),
            reverse=True,
        )

        return {
            "count": len(records),
            "total_spent":
                overview["total_spent"],
            "transactions": records,
        }

    @router.get("/receipt/{request_id}")
    def receipt_route(
        request_id: UUID4,
        response: Response,
        allow_missing: bool = False,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        no_cache(response)

        # Recovery never creates a payment or a reward.
        # Only the authenticated owner can read a receipt.

        record = db.scalar(
            select(PaidWheelSpin)
            .where(
                PaidWheelSpin.user_id == user.id,
                PaidWheelSpin.request_id == str(request_id),
            )
        )

        if record is None:
            if allow_missing:
                return {
                    "found":False,
                    "request_id":str(request_id),
                    "read_only":True,
                    "wallet_changed":False,
                }

            raise HTTPException(
                404,
                "Tamamlanmış işlem bulunamadı",
                headers={
                    "Cache-Control":"private, no-store",
                    "Vary":"Authorization",
                },
            )

        return {
            **spin_receipt(record,replay=True),
            "recovered":True,
            "found":True,
            "read_only":True,
            "wallet_changed":False,
        }

    @router.post("/spin")
    def spin_route(
        payload: PaidSpinRequest,
        response: Response,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        no_cache(response)

        try:
            result = draw_paid(
                db, user.id, payload
            )

            db.commit()

            return result

        except IntegrityError:
            db.rollback()

            raise HTTPException(
                409,
                "İşlem çakıştı; ekranı yenile",
            )

        except Exception:
            db.rollback()
            raise

    return router
