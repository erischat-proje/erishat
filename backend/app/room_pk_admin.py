"""DA-only inspection and audited cancellation; never mutate a wallet or score."""
import json
import os
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select, func
from sqlalchemy.orm import Session
from .db import get_db
from .models import User
from .admin_models import AdminRole, AdminAuditLog
from .room_pk_models import RoomPKBattle as B, RoomPKCredit as C
from .room_pk_policy import utc, OPEN_STATES
from . import room_pk_service as pk


def require_da(db, user):
    role = db.scalar(select(AdminRole).where(AdminRole.user_id == user.id)
                     .execution_options(populate_existing=True))
    if not user.is_active or role is None or role.role != 'DA':
        raise HTTPException(403, 'pk_admin_forbidden')


def guard(db, user):
    require_da(db, user)
    if os.getenv('ROOM_PK_ADMIN_ENABLED', '').lower() != 'true' or db.get_bind().dialect.name != 'postgresql':
        raise HTTPException(404, 'pk_admin_disabled')


def describe(row):
    def stamp(v):
        return utc(v).isoformat() if v else None
    return dict(id=row.id, room_id=row.room_id, left_id=row.left_id, right_id=row.right_id,
                status=row.status, result=row.result, left_score_exact=str(row.left_score),
                right_score_exact=str(row.right_score), created_at=stamp(row.created_at),
                starts_at=stamp(row.starts_at), ends_at=stamp(row.ends_at))


def inspect_credits(db, row):
    totals = {'left': 0, 'right': 0}
    events = 0
    for side, points, count in db.execute(select(C.side, func.sum(C.points), func.count())
                                           .where(C.battle_id == row.id).group_by(C.side)):
        totals[side] = int(points)
        events += count
    return {'credit_events': events, 'left_credit_exact': str(totals['left']),
            'right_credit_exact': str(totals['right']),
            'consistent': totals['left'] == row.left_score and totals['right'] == row.right_score}


def cancellation_history(db, row):
    """Bounded audit trail for this battle only; DA route guards access."""
    records = db.scalars(select(AdminAuditLog).where(
        AdminAuditLog.action == 'room_pk_cancel',
        AdminAuditLog.target_id == row.id,
        AdminAuditLog.target_room_id == row.room_id,
    ).order_by(AdminAuditLog.id.desc()).limit(20)).all()
    result = []
    for item in records:
        try:
            data = json.loads(item.details)
            if not isinstance(data, dict):
                data = {}
        except (TypeError, ValueError):
            data = {}
        result.append({'admin_id': item.admin_id,
                       'created_at': utc(item.created_at).isoformat(),
                       'reason': str(data.get('reason', ''))[:500],
                       'previous_status': data.get('previous_status')})
    return result


def cancel(db, user, battle_id, reason):
    require_da(db, user)
    reason = reason.strip()
    if not 10 <= len(reason) <= 500:
        raise HTTPException(422, 'pk_admin_reason_required')
    rid = db.scalar(select(B.room_id).where(B.id == battle_id))
    if rid is None:
        raise HTTPException(404, 'pk_not_found')
    try:
        pk._lock_room(db, rid)
    except pk.PKError as exc:
        raise HTTPException(404, 'pk_not_found') from exc
    require_da(db, user)
    row = db.scalar(select(B).where(B.id == battle_id, B.room_id == rid)
                    .with_for_update().execution_options(populate_existing=True))
    if row is None or row.status not in OPEN_STATES:
        raise HTTPException(409, 'pk_not_open')
    now = pk._now()
    # A delayed admin request must not overturn an already-earned result.
    deadline = row.ends_at if row.status == 'running' else row.invite_expires_at
    if deadline is None or utc(deadline) <= now:
        raise HTTPException(409, 'pk_deadline_passed')
    previous = row.status
    row.status = 'cancelled'
    row.result = None
    db.add(AdminAuditLog(admin_id=user.id, action='room_pk_cancel', target_room_id=rid,
                         target_id=row.id, details=json.dumps({'reason': reason, 'previous_status': previous,
                         'left_score_exact': str(row.left_score), 'right_score_exact': str(row.right_score)}, ensure_ascii=False)))
    db.flush()
    return row


class CancelRequest(BaseModel):
    reason: str = Field(min_length=10, max_length=500)


def register_auth(current_user):
    router = APIRouter(prefix='/v1/admin/room-pk', tags=['room-pk-admin'])

    @router.get('/battles')
    def battles(status: str = 'open', limit: int = Query(30, ge=1, le=50),
                offset: int = Query(0, ge=0, le=10000), db: Session = Depends(get_db),
                user: User = Depends(current_user)):
        guard(db, user)
        q = select(B)
        if status == 'open':
            q = q.where(B.status.in_(OPEN_STATES))
        elif status in ('finished', 'cancelled', 'expired', 'declined'):
            q = q.where(B.status == status)
        elif status != 'all':
            raise HTTPException(400, 'pk_invalid_status')
        rows = db.scalars(q.order_by(B.created_at.desc(), B.id.desc()).offset(offset).limit(limit+1)).all()
        return {'items': [describe(x) for x in rows[:limit]], 'next_offset': offset+limit if len(rows)>limit and offset+limit<=10000 else None}

    @router.get('/battles/{battle_id}/audit')
    def audit(battle_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
        guard(db, user)
        rid = db.scalar(select(B.room_id).where(B.id == battle_id))
        if rid is None:
            raise HTTPException(404, 'pk_not_found')
        try:
            pk._lock_room(db, rid)
        except pk.PKError as exc:
            raise HTTPException(404, 'pk_not_found') from exc
        row = db.get(B, battle_id, populate_existing=True)
        if row is None:
            raise HTTPException(404, 'pk_not_found')
        return {**describe(row), **inspect_credits(db, row),
                'admin_actions': cancellation_history(db, row)}

    @router.post('/battles/{battle_id}/cancel')
    def stop(battle_id: str, payload: CancelRequest, db: Session = Depends(get_db), user: User = Depends(current_user)):
        guard(db, user)
        try:
            row = cancel(db, user, battle_id, payload.reason)
            result = describe(row)
            db.commit()
            return result
        except Exception:
            db.rollback()
            raise

    return router
