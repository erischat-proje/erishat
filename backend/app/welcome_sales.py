from typing import Literal
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictBool
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from .welcome_purchase_models import WelcomeSalesConfig, WelcomeSalesAudit


class SalesUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=0, strict=True)
    enabled: StrictBool
    bronze: StrictBool
    silver: StrictBool
    gold: StrictBool
    mode: Literal["pilot", "general"]


def read_sales(db, lock=False):
    row = db.get(WelcomeSalesConfig, 1, populate_existing=True, with_for_update=lock)
    if row is None:
        return dict(revision=0, enabled=False, bronze=False,
                    silver=False, gold=False, mode="pilot")
    return {k: getattr(row, k) for k in SalesUpdate.model_fields}


def update_sales(db, user, payload):
    from .welcome_admin import require_da
    require_da(db, user)
    before = read_sales(db)
    if payload.revision != before["revision"]:
        raise HTTPException(409, "Ayarlar degisti, yenileyin")

    data = payload.model_dump()
    data["revision"] += 1

    if before["revision"] == 0:
        try:
            with db.begin_nested():
                db.add(WelcomeSalesConfig(id=1, **data))
                db.flush()
        except IntegrityError:
            raise HTTPException(409, "Ayarlar degisti, yenileyin")
    else:
        result = db.execute(update(WelcomeSalesConfig).where(
            WelcomeSalesConfig.id == 1,
            WelcomeSalesConfig.revision == payload.revision
        ).values(**data))
        if result.rowcount != 1:
            raise HTTPException(409, "Ayarlar degisti, yenileyin")

    db.add(WelcomeSalesAudit(actor=str(user.id), payload={
        "action": "sales_update",
        "before": before,
        "after": data
    }))
    db.flush()
    return data
