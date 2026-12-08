"""Authenticated room versus API."""

from fastapi import (
    APIRouter, Depends, HTTPException, Query,
    BackgroundTasks,
)
from pydantic import (
    BaseModel, ConfigDict, Field, StrictInt, StrictBool,
)
from sqlalchemy import select, or_
from sqlalchemy.orm import Session

from .db import get_db
from .models import User
from .room_models import Room
from .room_versus_flags import enabled
from .room_versus_policy import VersusError, utc
from .room_versus_models import (
    RoomVersusBattle, RoomVersusReservation,
)
from .room_versus_locks import lock_rooms
from . import room_versus_service as v
from . import room_versus_access as access
from .room_versus_events import notify_rooms


class PermissionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: StrictBool



class InviteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rival_room_id: str = Field(min_length=1,max_length=64)
    duration: StrictInt


class DecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    accept: StrictBool


def room_for(db, identifier, user):
    from .room_routes import lookup_room_or_404

    if not enabled(db):
        raise HTTPException(404,"room_versus_disabled")

    room = lookup_room_or_404(db,identifier)

    access.actor_access(db,room,user)

    return room


def execute(db, fn):
    try:
        result = fn()
        db.commit()
        return result

    except VersusError as exc:
        db.rollback()

        status = (
            403 if str(exc) in (
                "versus_forbidden",
                "owner_required",
                "independent_approval_required",
            ) else 409
        )

        raise HTTPException(status,str(exc)) from exc

    except Exception:
        db.rollback()
        raise


def stamp(value):
    return utc(value).isoformat() if value else None


def battle_view(row):
    if row is None:
        return None

    return {
        "id":row.id,
        "left_room_id":row.left_room_id,
        "right_room_id":row.right_room_id,
        "status":row.status,
        "duration_seconds":row.duration_seconds,
        "invite_expires_at":stamp(row.invite_expires_at),
        "starts_at":stamp(row.starts_at),
        "ends_at":stamp(row.ends_at),
        "left_score":str(row.left_score),
        "right_score":str(row.right_score),
        "result":row.result,
    }


def state_view(db, room, user):
    manager = v.can_manage(db,room,user.id)

    row = db.scalar(
        select(RoomVersusBattle)
        .where(or_(
            RoomVersusBattle.left_room_id == room.id,
            RoomVersusBattle.right_room_id == room.id,
        ))
        .order_by(
            RoomVersusBattle.created_at.desc(),
            RoomVersusBattle.id.desc(),
        )
        .limit(1)
    )

    if row and not manager and row.status not in (
        "running","finished"
    ):
        row = None

    data = battle_view(row)

    if data:
        for side in ("left","right"):
            other = db.get(Room,data[side+"_room_id"])

            try:
                if other and other.id == room.id:
                    access.check_room(db,other,user.id)
                else:
                    access.public_room(db,other,user.id)
                data[side+"_name"] = other.name

            except HTTPException:
                data[side+"_name"] = None
                data[side+"_room_id"] = None

    return {
        "enabled":True,
        "room_id":room.id,
        "server_time":stamp(v.now()),
        "can_manage":manager,
        "can_manage_permissions":room.owner_id == user.id,
        "battle":data,
    }


def require_battle_side(db,battle_id,room_id,side):
    column = (
        RoomVersusBattle.left_room_id
        if side == "left"
        else RoomVersusBattle.right_room_id
    )

    found = db.scalar(
        select(RoomVersusBattle.id).where(
            RoomVersusBattle.id == battle_id,
            column == room_id,
        )
    )

    if found is None:
        raise VersusError("versus_forbidden")


def register_auth(current_user):
    router = APIRouter(
        prefix="/v1/rooms/{room_id}/versus",
        tags=["room-versus"],
    )

    @router.get("")
    def state(
        room_id:str,
        db:Session=Depends(get_db),
        user:User=Depends(current_user),
    ):
        if not enabled(db):
            return {
                "enabled":False,
                "can_manage":False,
                "battle":None,
            }

        room = room_for(db,room_id,user)
        return state_view(db,room,user)

    @router.get("/candidates")
    def candidates(
        room_id:str,
        q:str=Query("",max_length=64),
        offset:int=Query(0,ge=0,le=10000),
        db:Session=Depends(get_db),
        user:User=Depends(current_user),
    ):
        room = room_for(db,room_id,user)

        if not v.can_manage(db,room,user.id):
            raise HTTPException(403,"versus_forbidden")

        access.public_room(db,room,user.id)

        return access.candidates(
            db,room,user.id,q,offset
        )

    @router.post("/invite")
    def invite(
        room_id:str,
        payload:InviteRequest,
        background:BackgroundTasks,
        db:Session=Depends(get_db),
        user:User=Depends(current_user),
    ):
        room = room_for(db,room_id,user)

        def action():
            v.require_manager(db,room,user.id)

            rival = db.get(Room,payload.rival_room_id)

            if rival is None:
                raise VersusError("room_not_found")

            lock_rooms(db,room.id,rival.id)

            db.refresh(room)
            db.refresh(rival)

            access.actor_access(db,room,user)
            access.public_room(db,room,user.id)
            access.public_room(db,rival,user.id)

            v.require_manager(db,room,user.id)

            if not access.available_manager(
                db,rival,exclude=user.id
            ):
                raise VersusError("rival_manager_unavailable")

            row = v.invite(
                db,room.id,rival.id,
                user.id,payload.duration
            )

            return battle_view(row)

        result = execute(db,action)

        background.add_task(
            notify_rooms,
            result["left_room_id"],
            result["right_room_id"],
        )

        return result

    @router.post("/{battle_id}/decision")
    def decision(
        room_id:str,
        battle_id:str,
        payload:DecisionRequest,
        background:BackgroundTasks,
        db:Session=Depends(get_db),
        user:User=Depends(current_user),
    ):
        room = room_for(db,room_id,user)

        def action():
            v.require_manager(db,room,user.id)

            require_battle_side(
                db,battle_id,room.id,"right"
            )

            row,_ = v.locked_battle(db,battle_id)

            if row.right_room_id != room.id:
                raise VersusError("versus_forbidden")

            db.refresh(room)
            access.actor_access(db,room,user)

            if payload.accept:
                rival = db.get(
                    Room,row.left_room_id,
                    populate_existing=True
                )

                access.public_room(db,room,user.id)
                access.public_room(db,rival,user.id)

                inviter = (
                    db.get(User,row.invited_by)
                    if row.invited_by else None
                )

                access.actor_access(db,rival,inviter)
                access.public_room(db,room,inviter.id)

                if access.actors_blocked(
                    db,user.id,inviter.id
                ):
                    raise VersusError("versus_forbidden")

            return battle_view(v.decide(
                db,battle_id,room.id,
                user.id,payload.accept
            ))

        result = execute(db,action)

        background.add_task(
            notify_rooms,
            result["left_room_id"],
            result["right_room_id"],
        )

        return result

    @router.post("/{battle_id}/cancel")
    def cancel(
        room_id:str,
        battle_id:str,
        background:BackgroundTasks,
        db:Session=Depends(get_db),
        user:User=Depends(current_user),
    ):
        room = room_for(db,room_id,user)

        def action():
            v.require_manager(db,room,user.id)

            require_battle_side(
                db,battle_id,room.id,"left"
            )

            row,_ = v.locked_battle(db,battle_id)

            if row.left_room_id != room.id:
                raise VersusError("versus_forbidden")

            db.refresh(room)
            access.actor_access(db,room,user)

            return battle_view(v.cancel(
                db,battle_id,room.id,user.id
            ))

        result = execute(db,action)

        background.add_task(
            notify_rooms,
            result["left_room_id"],
            result["right_room_id"],
        )

        return result


    @router.get("/permissions")
    def permissions(
        room_id:str,
        db:Session=Depends(get_db),
        user:User=Depends(current_user),
    ):
        room = room_for(db,room_id,user)

        return execute(db,lambda:{
            "permissions":v.permissions(
                db,room.id,user.id
            )
        })

    @router.put("/permissions/{target_id}")
    def set_permission(
        room_id:str,
        target_id:str,
        payload:PermissionRequest,
        background:BackgroundTasks,
        db:Session=Depends(get_db),
        user:User=Depends(current_user),
    ):
        room = room_for(db,room_id,user)

        def action():
            v.lock_permission_owner(
                db,room.id,user.id
            )

            db.refresh(room)
            access.actor_access(db,room,user)

            result = v.set_permission(
                db,room.id,user.id,
                target_id,payload.enabled,
            )

            return {
                "user_id":target_id,
                "enabled":result,
            }

        result = execute(db,action)

        background.add_task(
            notify_rooms,room.id
        )

        return result

    return router
