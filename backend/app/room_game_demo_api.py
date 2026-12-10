"""DA-only room game demo API."""

from typing import Literal, Annotated

from fastapi import (
    APIRouter, Depends, HTTPException, Response
)

from pydantic import (
    BaseModel, Field, ConfigDict, model_validator
)

from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import User
from .admin_models import AdminRole
from .room_game_demo_store import store


Tile=Annotated[int,Field(ge=0,le=105,strict=True)]
Face=Annotated[list[int],Field(min_length=2,max_length=2)]


class DemoModel(BaseModel):
    model_config=ConfigDict(extra="forbid")


class DemoCreate(DemoModel):
    scenario: Literal[
        "normal","okey_finish",
        "okey_open","okey_pairs",
        "okey_process","okey_replace",
        "okey_pair_process",
        "uno_finish","uno_draw4",
        "ludo_finish","ludo_capture"
    ]="normal"

    game: Literal["okey101","uno","ludo"]
    mode: Literal["solo","paired"]="solo"
    victory: Literal["quick","points"]="quick"
    hand_count: Literal[1,3,5,7]=3
    progressive: bool=False
    penalties: bool=True


class MeldGroup(DemoModel):
    tiles: list[Tile]=Field(min_length=2,max_length=13)
    kind: Literal["pair","run","set"]
    faces: list[Face] | None=Field(
        default=None,max_length=13
    )


class LayPlan(DemoModel):
    tile: Tile
    meld_id: str=Field(min_length=1,max_length=12)
    end: Literal["left","right"]
    face: Face | None=None


class DemoAction(DemoModel):
    action: Literal[
        "draw","return_discard","open",
        "preview_lay","auto_lay","lay",
        "replace","discard","next_hand",
        "play","pass","color","uno","catch",
        "challenge","accept4","roll","move"
    ]

    version: int=Field(ge=0,strict=True)

    source: Literal["stock","discard"]="stock"

    tile: Tile | None=None
    finish_tile: Tile | None=None

    groups: list[MeldGroup]=Field(
        default_factory=list,max_length=14
    )

    meld_id: str=Field(default="",max_length=12)
    end: Literal["left","right"]="right"
    face: Face | None=None
    index: int=Field(default=0,ge=0,le=12)

    tiles: list[Tile] | None=Field(
        default=None,max_length=22
    )

    plan: list[LayPlan] | None=Field(
        default=None,max_length=21
    )

    card: int | None=Field(
        default=None,ge=0,le=108
    )

    color: Literal[
        "red","yellow","green","blue"
    ] | None=None

    target: int | None=Field(
        default=None,ge=1,le=4
    )

    call_uno: bool=False

    token: int=Field(default=0,ge=0,le=3)

    die: int | None=Field(
        default=None,ge=1,le=6
    )


    # DEMO_VALIDATION_V14B

    @model_validator(mode="after")
    def validate_action_fields(self):

        if self.action in (
            "discard","lay","replace"
        ) and self.tile is None:
            raise ValueError("Tile required")

        if self.action in (
            "lay","replace"
        ) and not self.meld_id:
            raise ValueError("Meld required")

        if self.action=="open" and not self.groups:
            raise ValueError("Meld groups required")

        if self.action=="play" and self.card is None:
            raise ValueError("Card required")

        if self.action=="color" and self.color is None:
            raise ValueError("Color required")

        return self


class BotAction(DemoModel):
    version: int=Field(ge=0,strict=True)
    limit: int=Field(default=1,ge=1,le=4,strict=True)


def require_da(db,user):

    role=db.scalar(
        select(AdminRole)
        .where(AdminRole.user_id==user.id)
        .execution_options(populate_existing=True)
    )

    if (
        not user.is_active or
        role is None or
        role.role!="DA"
    ):
        store.revoke(user.id)

        raise HTTPException(
            403,"game_demo_forbidden"
        )


def perform(fn,*args,**kwargs):
    try:
        return fn(*args,**kwargs)

    except KeyError as exc:
        raise HTTPException(
            404,"game_demo_session_not_found"
        ) from exc

    except OverflowError as exc:
        raise HTTPException(
            503,"game_demo_capacity_reached"
        ) from exc

    except (ValueError,TypeError,IndexError) as exc:
        message=str(exc)

        raise HTTPException(
            409 if message=="Stale demo version" else 400,
            message
        ) from exc


def register_auth(current_user):

    router=APIRouter(
        prefix="/v1/admin/game-demo",
        tags=["game-demo"]
    )

    def guard(response,db,user):
        require_da(db,user)
        response.headers["Cache-Control"]="no-store"

    @router.get("/catalog")
    def catalog(
        response:Response,
        db:Session=Depends(get_db),
        user:User=Depends(current_user)
    ):
        guard(response,db,user)

        return {
            "games":["okey101","uno","ludo"],
            "demo":True,
            "real_currency":False,
            "players":4,
            "bots":3,
            "idle_timeout":1800
        }

    @router.post("/sessions")
    def create(
        payload:DemoCreate,
        response:Response,
        db:Session=Depends(get_db),
        user:User=Depends(current_user)
    ):
        guard(response,db,user)

        return perform(
            store.create,user.id,
            **payload.model_dump()
        )

    @router.get("/sessions/{demo_id}")
    def snapshot(
        demo_id:str,
        response:Response,
        db:Session=Depends(get_db),
        user:User=Depends(current_user)
    ):
        guard(response,db,user)

        return perform(
            store.snapshot,user.id,demo_id
        )

    @router.post("/sessions/{demo_id}/action")
    def action(
        demo_id:str,
        payload:DemoAction,
        response:Response,
        db:Session=Depends(get_db),
        user:User=Depends(current_user)
    ):
        guard(response,db,user)

        data=payload.model_dump()

        return perform(
            store.action,user.id,demo_id,**data
        )

    @router.post("/sessions/{demo_id}/bots")
    def bots(
        demo_id:str,
        payload:BotAction,
        response:Response,
        db:Session=Depends(get_db),
        user:User=Depends(current_user)
    ):
        guard(response,db,user)

        return perform(
            store.bots,user.id,demo_id,
            **payload.model_dump()
        )

    @router.delete("/sessions/{demo_id}")
    def close(
        demo_id:str,
        response:Response,
        db:Session=Depends(get_db),
        user:User=Depends(current_user)
    ):
        guard(response,db,user)

        return perform(
            store.close,user.id,demo_id
        )

    return router
