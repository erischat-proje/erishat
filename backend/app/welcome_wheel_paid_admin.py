"""DA-only permanent collection oversight and pricing."""

from fastapi import (
    APIRouter, Depends, HTTPException,
    Query, Response,
)

from pydantic import (
    BaseModel, ConfigDict, Field, StrictInt,
)

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from .db import get_db
from .models import User
from .welcome_admin import require_da

from . import welcome_wheel as w
from . import welcome_wheel_paid as p
from . import welcome_wheel_pricing as pricing


class PriceUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: int = Field(
        ge=0, strict=True
    )

    prices: dict[str, StrictInt]


def price_settings(db, user):
    require_da(db,user)

    row,config = w.read_config(db)

    return {
        "revision":row.revision if row else 0,
        "prices":{
            wheel:config.paid_start_prices.get(
                wheel,pricing.starting_price(wheel)
            )
            for wheel in w.WHEELS
        },
        "names":w.NAMES,
        "default_prices":dict(pricing.START_PRICES),
        "multiplier":2,
        "minimum":pricing.MIN_START_PRICE,
        "maximum":pricing.MAX_START_PRICE,
        "existing_collectors_preserved":True,
    }


def update_prices(db,user,payload):
    require_da(db,user)

    if set(payload.prices) != set(w.WHEELS):
        raise HTTPException(
            422,"10 çarkın fiyatı gerekli"
        )

    try:
        for wheel,price in payload.prices.items():
            pricing.price_for_count(wheel,0,price)

    except ValueError as exc:
        raise HTTPException(
            422,"Geçersiz başlangıç fiyatı"
        ) from exc

    row,config = w.read_config(
        db,lock=True
    )

    current_revision = row.revision if row else 0

    if payload.revision != current_revision:
        raise HTTPException(
            409,"Fiyat ayarları değişti; yenile"
        )

    before = dict(config.paid_start_prices)

    config.paid_start_prices = dict(payload.prices)

    data = config.model_dump(mode="json")

    if row is None:
        row = w.WheelConfig(
            id=1,
            revision=1,
            payload=data,
        )

        db.add(row)

    else:
        row.revision+=1
        row.payload=data

    db.add(w.WheelAudit(
        actor=user.id,
        created_at=w.now_utc(),
        payload={
            "action":"paid_prices_update",
            "revision":row.revision,
            "previous_prices":before,
            "settings":data,
        },
    ))

    db.flush()

    return price_settings(db,user)


def account_history(db, actor, public_id):
    require_da(db,actor)

    target = db.scalar(
        select(User)
        .where(User.public_id==public_id)
    )

    if target is None:
        raise HTTPException(
            404,"Kullanıcı bulunamadı"
        )

    _,config = w.read_config(db)

    compatible = set(
        pricing.wheels_for_gender(target.gender)
    )

    collections = []

    for wheel in w.WHEELS:
        state = p.recorded_collection_state(
            db,target,wheel,config
        )

        # Include old collections if gender has changed.
        if wheel not in compatible and not state["owned_count"]:
            continue

        collections.append({
            **state,
            "compatible":wheel in compatible,
        })

    return {
        "public_id":target.public_id,
        "nickname":target.nickname,
        "gender":target.gender,
        "is_active":target.is_active,
        "collection_count":len(collections),
        "owned_count":sum(
            c["owned_count"] for c in collections
        ),
        "total_spent":sum(
            c["total_spent"] for c in collections
        ),
        "completed_collections":sum(
            c["completed"] for c in collections
        ),
        "collections":collections,
        "read_only":True,
        "wallet_changed":False,
    }


def register_auth(current_user):
    router = APIRouter(
        prefix="/v1/admin/welcome-wheel/paid",
        tags=["DA permanent wheel management"],
    )

    def no_cache(response):
        response.headers["Cache-Control"] = (
            "private, no-store"
        )
        response.headers["Vary"] = "Authorization"

    @router.get("/prices")
    def get_prices(
        response:Response,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        no_cache(response)
        return price_settings(db,user)

    @router.put("/prices")
    def save_prices(
        payload:PriceUpdate,
        response:Response,
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        no_cache(response)

        try:
            result = update_prices(db,user,payload)
            db.commit()
            return result

        except IntegrityError:
            db.rollback()
            raise HTTPException(409,"Ayar çakışması")

        except Exception:
            db.rollback()
            raise

    @router.get("/account")
    def get_account(
        response:Response,
        public_id:str=Query(
            min_length=10,
            max_length=10,
            pattern=r"^[0-9]{10}$",
        ),
        user=Depends(current_user),
        db=Depends(get_db),
    ):
        no_cache(response)
        return account_history(
            db,user,public_id
        )

    return router
