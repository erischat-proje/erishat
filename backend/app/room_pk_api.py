"""Feature-gated PK API; only the gift transaction can credit points."""
import os
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, StrictBool, StrictInt
from sqlalchemy import select
from sqlalchemy.orm import Session
from .db import get_db
from .models import User
from .platform_models import UserBlock
from .moderation import require_feature
from .room_pk_models import RoomPKBattle
from .room_models import RoomModerator
from . import room_pk_service as pk
from . import room_pk_pair as pair
from .room_pk_policy import utc
from . import room_pk_stats as stats
from .admin_models import AdminRole


def enabled(db):
    return (os.getenv('ROOM_PK_ENABLED', '').lower() == 'true'
            and db.get_bind().dialect.name == 'postgresql')


class Invite(BaseModel):
    rival_id: str = Field(min_length=1, max_length=64)
    duration: StrictInt


class PairInvite(BaseModel):
    left_id: str = Field(min_length=1, max_length=64)
    right_id: str = Field(min_length=1, max_length=64)
    duration: StrictInt


def pair_enabled():
    return os.getenv('ROOM_PK_PAIR_ENABLED', '').lower() == 'true'


def require_pair_enabled():
    if not pair_enabled():
        raise HTTPException(404, 'pk_pair_disabled')


class Rematch(BaseModel):
    duration: StrictInt


class Decision(BaseModel):
    accept: StrictBool


def room_for(db, identifier, user):
    from .room_routes import lookup_room_or_404, is_member, reject_ghost, couple_gifts
    if not enabled(db):
        raise HTTPException(404, 'room_pk_disabled')
    room = lookup_room_or_404(db, identifier)
    pk.lock_for_gift(db, room.id)
    if not room.is_active:
        raise HTTPException(409, 'pk_room_inactive')
    require_feature(db, user.id)
    if not is_member(db, room.id, user.id) or not pk._member(db, room.id, user.id):
        raise HTTPException(403, 'not_room_member')
    reject_ghost(db, user, 'PK')
    if couple_gifts.room_house(db, room.id):
        raise HTTPException(409, 'pk_couple_room_not_supported')
    return room


def can_manage_pk(db, room, user):
    # room_for has already verified membership, restrictions and Ghost Mode.
    # Global staff roles and client-provided permission flags are NOT sufficient.
    if not user.is_active:
        return False
    if room.owner_id == user.id:
        return True
    return db.scalar(select(RoomModerator.id).where(
        RoomModerator.room_id == room.id,
        RoomModerator.user_id == user.id,
    ).limit(1)) is not None


def require_pk_manager(db, room, user):
    if not can_manage_pk(db, room, user):
        raise HTTPException(403, 'pk_room_staff_required')


def validate_rival(db, room, actor, rival_id):
    from .room_routes import is_member, ghost_active
    actor_user = db.get(User, actor)
    if actor_user is None or not actor_user.is_active:
        raise HTTPException(403, 'pk_rival_unavailable')
    rival = db.get(User, rival_id)
    if rival is None or not rival.is_active or not is_member(db, room.id, rival_id) or ghost_active(db, rival_id):
        raise HTTPException(403, 'pk_rival_unavailable')
    require_feature(db, actor, [rival_id])
    from .room_rain_live import member as live_member
    live_member(db, room.id, db.get(User, actor))
    live_member(db, room.id, rival)
    if db.scalar(select(UserBlock.id).where(
        ((UserBlock.blocker_id == actor) & (UserBlock.blocked_id == rival_id)) |
        ((UserBlock.blocker_id == rival_id) & (UserBlock.blocked_id == actor))
    ).limit(1)) is not None:
        raise HTTPException(403, 'pk_rival_unavailable')


def validate_organizer_pair(db, room, organizer, left, right):
    # All three accounts must be live and allowed to interact at invitation creation.
    validate_rival(db, room, organizer, left)
    validate_rival(db, room, organizer, right)
    validate_rival(db, room, left, right)


def person(db, uid):
    u = db.get(User, uid)
    return {'user_id': uid, 'nickname': u.nickname if u else '', 'avatar': u.avatar if u else None,
            'avatar_asset': u.avatar_asset if u else None}


def snapshot(db, row):
    if row is None:
        return None
    def stamp(t):
        return utc(t).isoformat() if t else None
    data = {'id': row.id, 'room_id': row.room_id, 'status': row.status,
            'left': person(db, row.left_id), 'right': person(db, row.right_id),
            'left_score': row.left_score, 'right_score': row.right_score,
            'left_score_exact': str(row.left_score), 'right_score_exact': str(row.right_score),
            'duration_seconds': row.duration_seconds, 'invite_expires_at': stamp(row.invite_expires_at),
            'starts_at': stamp(row.starts_at), 'ends_at': stamp(row.ends_at), 'result': row.result}
    data.update(pair.view(db, row))
    if row.status == 'finished':
        ranks = pk.result_supporters(db, row)
        def entry(item):
            uid, points = item
            return {**person(db, uid), 'points_exact': str(points)}
        data['supporters'] = {side: [entry(item) for item in ranks[side]] for side in ('left', 'right')}
        data['mvp'] = entry(ranks['mvp']) if ranks['mvp'] else None
    return data


def call(db, fn, *args):
    try:
        row = fn(db, *args)
        result = snapshot(db, row)
        db.commit()
        return {'battle': result, 'server_time': pk._now().isoformat()}
    except pk.PKError as exc:
        db.rollback()
        raise HTTPException(409, str(exc)) from exc


def register_auth(current_user):
    router = APIRouter(prefix='/v1/rooms', tags=['room-pk'])

    @router.get('/{room_id}/pk')
    def state(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
        room = room_for(db, room_id, user)
        manager = can_manage_pk(db, room, user)
        result = call(db, pk.settle_room, room.id)
        return {**result, 'can_manage_pk': manager, 'pair_enabled': pair_enabled()}

    @router.get('/{room_id}/pk/candidates')
    def candidates(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
        room = room_for(db, room_id, user)
        require_pk_manager(db, room, user)
        ids = pk.candidates(db, room.id, user.id)
        result = []
        for uid in ids:
            try:
                validate_rival(db, room, user.id, uid)
            except HTTPException as exc:
                if exc.status_code != 403:
                    raise
                continue
            result.append(person(db, uid))
        return {'candidates': result}

    @router.post('/{room_id}/pk/invite')
    def invite(room_id: str, payload: Invite, db: Session = Depends(get_db), user: User = Depends(current_user)):
        room = room_for(db, room_id, user)
        require_pk_manager(db, room, user)
        validate_rival(db, room, user.id, payload.rival_id)
        return call(db, pk.invite, room.id, user.id, payload.rival_id, payload.duration)

    @router.get('/{room_id}/pk/pair-candidates')
    def pair_candidates(room_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
        room = room_for(db, room_id, user)
        require_pk_manager(db, room, user)
        require_pair_enabled()
        from .room_rain_live import member as live_member
        live_member(db, room.id, user)
        result = []
        for uid in pair.candidates(db, room.id, user.id):
            try:
                validate_rival(db, room, user.id, uid)
            except HTTPException as exc:
                if exc.status_code != 403:
                    raise
                continue
            result.append(person(db, uid))
        return {'candidates': result}

    @router.post('/{room_id}/pk/pair-invite')
    def pair_invite(room_id: str, payload: PairInvite, db: Session = Depends(get_db), user: User = Depends(current_user)):
        room = room_for(db, room_id, user)
        require_pk_manager(db, room, user)
        require_pair_enabled()
        if payload.left_id == payload.right_id:
            raise HTTPException(409, 'invalid_pair')
        validate_organizer_pair(db, room, user.id, payload.left_id, payload.right_id)
        return call(db, pair.invite, room.id, user.id, payload.left_id, payload.right_id, payload.duration)

    @router.post('/{room_id}/pk/{battle_id}/pair-rematch')
    def pair_rematch(room_id: str, battle_id: str, payload: Rematch, db: Session = Depends(get_db), user: User = Depends(current_user)):
        room = room_for(db, room_id, user)
        require_pk_manager(db, room, user)
        require_pair_enabled()
        try:
            left, right = pair.rematch_pair(db, room.id, battle_id, user.id)
        except pk.PKError as exc:
            db.rollback()
            raise HTTPException(409, str(exc)) from exc
        validate_organizer_pair(db, room, user.id, left, right)
        return call(db, pair.rematch, room.id, battle_id, user.id, payload.duration)

    @router.post('/{room_id}/pk/{battle_id}/decision')
    def decision(room_id: str, battle_id: str, payload: Decision, db: Session = Depends(get_db), user: User = Depends(current_user)):
        room = room_for(db, room_id, user)
        row = pair.locked_battle(db, room.id, battle_id)
        if row is None:
            raise HTTPException(404, 'invite_not_found')
        if pair.invitation(db, row.id) is not None:
            if user.id not in (row.left_id, row.right_id):
                raise HTTPException(404, 'invite_not_found')
            return call(db, pair.decide, room.id, battle_id, user.id, payload.accept,
                        lambda left, right: validate_rival(db, room, left, right))
        if row.right_id != user.id:
            raise HTTPException(404, 'invite_not_found')
        if payload.accept:
            validate_rival(db, room, user.id, row.left_id)
        return call(db, pk.decide, room.id, battle_id, user.id, payload.accept)

    @router.post('/{room_id}/pk/{battle_id}/cancel')
    def cancel(room_id: str, battle_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
        room = room_for(db, room_id, user)
        row = pair.locked_battle(db, room.id, battle_id)
        if row is not None and pair.invitation(db, row.id) is not None:
            return call(db, pair.cancel, room.id, battle_id, user.id)
        return call(db, pk.cancel_invite, room.id, battle_id, user.id)

    @router.post('/{room_id}/pk/{battle_id}/rematch')
    def rematch(room_id: str, battle_id: str, payload: Rematch, db: Session = Depends(get_db), user: User = Depends(current_user)):
        room = room_for(db, room_id, user)
        require_pk_manager(db, room, user)
        row = pair.locked_battle(db, room.id, battle_id)
        if row is not None and pair.invitation(db, row.id) is not None:
            require_pair_enabled()
            try:
                left, right = pair.rematch_pair(db, room.id, battle_id, user.id)
            except pk.PKError as exc:
                db.rollback()
                raise HTTPException(409, str(exc)) from exc
            validate_organizer_pair(db, room, user.id, left, right)
            return call(db, pair.rematch, room.id, battle_id, user.id, payload.duration)
        try:
            rival = pk.rematch_rival(db, room.id, battle_id, user.id)
        except pk.PKError as exc:
            db.rollback()
            raise HTTPException(409, str(exc)) from exc
        validate_rival(db, room, user.id, rival)
        return call(db, pk.rematch, room.id, battle_id, user.id, payload.duration)

    @router.get('/{room_id}/pk/rankings')
    def rankings(room_id: str, period: str = 'daily', db: Session = Depends(get_db), user: User = Depends(current_user)):
        room = room_for(db, room_id, user)
        if period not in stats.PERIODS:
            raise HTTPException(400, 'invalid_pk_period')
        pk.settle_room(db, room.id)
        blocked = select(UserBlock.blocked_id).where(UserBlock.blocker_id == user.id)
        blockers = select(UserBlock.blocker_id).where(UserBlock.blocked_id == user.id)
        ghosts = select(AdminRole.user_id).where(AdminRole.role == 'DA', AdminRole.ghost_mode.is_(True))
        eligible = select(User.id).where(User.is_active.is_(True), User.id.not_in(blocked),
                                       User.id.not_in(blockers), User.id.not_in(ghosts))
        data = stats.room_rankings(db, room.id, period, pk._now(), eligible)
        for key in ('players', 'supporters'):
            data[key] = [{**person(db, row['user_id']), **row} for row in data[key]]
        db.commit()
        return data

    @router.get('/pk/me/stats')
    def my_stats(offset: int = 0, db: Session = Depends(get_db), user: User = Depends(current_user)):
        from .room_routes import reject_ghost
        if not enabled(db):
            raise HTTPException(404, 'room_pk_disabled')
        reject_ghost(db, user, 'PK')
        if not 0 <= offset <= 10000:
            raise HTTPException(400, 'invalid_pk_offset')
        return stats.personal_stats(db, user.id, pk._now(), offset)

    return router
