import unicodedata
from datetime import datetime, timedelta, timezone
from secrets import choice
from string import ascii_uppercase, digits
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from .db import get_db
from .models import User
from .admin_models import AdminRole, AdminAuditLog
from .platform_models import Family, FamilyMember, Notification
from .referral_models import ReferralCode, ReferralRedemption, FamilyReferralClaim, FamilyReferralReceipt, CustomReferralReward, REFERRAL_CODE_LIMIT


from .referral_models import (
    ReferralAssignmentV15,
    ReferralAssignmentUseV15,
)

router = APIRouter(prefix='/v1', tags=['referrals'])
_current_user = None

def register_referral_auth(dependency):
    global _current_user
    _current_user = dependency

def auth_user():
    from fastapi import Request
    # Resolved via Depends after register_referral_auth in main.py.
    if _current_user is None:
        raise RuntimeError('Referral auth not registered')

def normalize_referral_code(value):
    # Keep historical case-insensitive uppercase semantics, including old ASCII codes.
    raw = unicodedata.normalize('NFC', value or '').strip()
    code = unicodedata.normalize('NFC', raw.upper())
    if not code or len(raw) > REFERRAL_CODE_LIMIT or len(code) > REFERRAL_CODE_LIMIT:
        raise HTTPException(422, 'Referans kodu 1-256 karakter olmalı.')
    # Reject non-storable/control characters, allow emoji joiners and all visible symbols.
    if any(unicodedata.category(ch) in {'Cc', 'Cs', 'Zl', 'Zp'} or
           (unicodedata.category(ch) == 'Cf' and ch not in ('\u200c', '\u200d'))
           for ch in code):
        raise HTTPException(422, 'Referans kodunda kontrol veya görünmez yönlendirme karakteri kullanılamaz.')
    if all(unicodedata.category(ch) in {'Cf', 'Mn', 'Me'} or ch.isspace() for ch in code):
        raise HTTPException(422, 'Referans kodu görünür en az bir karakter içermeli.')
    return code


def referral_audit_target(row):
    # admin_audit_logs.target_id is limited to 128 characters; keep full code in audit details.
    return row.code if len(row.code) <= 128 else str(row.id)


class NewCode(BaseModel):
    kind: str = Field(pattern='^(USER|TANIDIK|CUSTOM)$')
    max_uses: int = Field(ge=1, le=100000, strict=True)
    code: str | None = Field(default=None, max_length=REFERRAL_CODE_LIMIT)
    reward: int | None = Field(default=None, ge=1, le=1000000, strict=True)
    active: bool = Field(default=True, strict=True)


class CodeState(BaseModel):
    active: bool = Field(strict=True)


def reward_amount(db, row):
    if row.kind == 'USER': return 2500
    if row.kind == 'TANIDIK': return 12500
    if row.kind == 'CUSTOM':
        custom = db.get(CustomReferralReward, row.id)
        if custom and 1 <= custom.amount <= 1000000:
            return int(custom.amount)
    raise HTTPException(409, 'Kod ödülü geçersiz; yönetim ile iletişime geçin.')

class Redeem(BaseModel):
    code: str = Field(min_length=1, max_length=REFERRAL_CODE_LIMIT)

def utc(value):
    if not value: return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)

def require_da(db, user):
    role = db.get(AdminRole, user.id)
    if not role or role.role != 'DA':
        raise HTTPException(403, 'Yalnızca DA yetkilidir')


# REFERRAL_ASSIGNMENT_V15

class ReferralAssignmentBodyV15(BaseModel):
    public_id: str | None = Field(
        default=None, min_length=1, max_length=64
    )
    owner_kind: str | None = Field(
        default=None, pattern="^(dealer|support)$"
    )
    expected_assignment_id: int | None = Field(
        ..., strict=True, ge=1
    )


def current_assignment_v15(db, code_id):
    return db.scalar(
        select(ReferralAssignmentV15).where(
            ReferralAssignmentV15.code_id == code_id,
            ReferralAssignmentV15.closed_at.is_(None)
        )
    )


def assignment_view_v15(db, row):
    if row is None:
        return None

    owner = db.get(User, row.owner_id)

    return {
        "assignment_id": row.id,
        "public_id": owner.public_id if owner else None,
        "nickname": owner.nickname if owner else None,
        "owner_kind": row.owner_kind,
        "assigned_at": utc(row.assigned_at).isoformat()
    }



# REFERRAL_DEALER_TRACKING_V15

from zoneinfo import ZoneInfo
from fastapi import Query, Response
from sqlalchemy import func, case, or_


def require_referral_owner_v15(db, user):
    from .dealer_routes import require_dealer

    if not user.is_active:
        raise HTTPException(403, "Hesap aktif degil")

    require_dealer(db, user)


def referral_periods_v15():
    now = datetime.now(timezone.utc).astimezone(
        ZoneInfo("Europe/Istanbul")
    )

    today = now.replace(
        hour=0, minute=0, second=0, microsecond=0
    )

    week = today - timedelta(days=today.weekday())
    month = today.replace(day=1)

    return {
        "today": today.astimezone(timezone.utc),
        "week": week.astimezone(timezone.utc),
        "month": month.astimezone(timezone.utc)
    }


def owned_codes_v15(user_id):
    return select(
        ReferralAssignmentV15.code_id
    ).where(
        ReferralAssignmentV15.owner_id == user_id
    ).distinct()


def owned_redemptions_v15(query, user_id):
    return query.select_from(
        ReferralRedemption
    ).join(
        ReferralAssignmentUseV15,
        ReferralAssignmentUseV15.redemption_id ==
        ReferralRedemption.id
    ).join(
        ReferralAssignmentV15,
        ReferralAssignmentV15.id ==
        ReferralAssignmentUseV15.assignment_id
    ).where(
        ReferralAssignmentV15.owner_id == user_id,
        ReferralAssignmentV15.code_id ==
        ReferralRedemption.code_id
    )


def install_routes(current_user):
    # Register once before app.include_router.

    @router.get('/admin/referrals/{code_id}/assignment')
    def get_assignment_v15(
        code_id: int,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        require_da(db, user)

        code = db.get(ReferralCode, code_id)

        if not code:
            raise HTTPException(404, 'Kod bulunamadi')

        if code.kind != 'CUSTOM':
            raise HTTPException(409, 'Yalnizca ozel kodlar')

        return {
            "code_id": code.id,
            "assignment": assignment_view_v15(
                db, current_assignment_v15(db, code.id)
            )
        }


    @router.put('/admin/referrals/{code_id}/assignment')
    def set_assignment_v15(
        code_id: int,
        payload: ReferralAssignmentBodyV15,
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        from .dealer_routes import (
            target_by_public_id,
            require_dealer,
            designation
        )

        require_da(db, user)

        # Same lock used by referral redemption.
        code = db.get(
            ReferralCode, code_id,
            with_for_update=True
        )

        if not code:
            raise HTTPException(404, 'Kod bulunamadi')

        if code.kind != 'CUSTOM':
            raise HTTPException(409, 'Yalnizca ozel kodlar')

        old = current_assignment_v15(db, code.id)

        current_id = old.id if old else None

        if payload.expected_assignment_id != current_id:
            raise HTTPException(
                409, 'Atama degisti. Listeyi yenileyin.'
            )

        if (payload.public_id is None) != (
            payload.owner_kind is None
        ):
            raise HTTPException(
                422, 'Hesap ID ve hesap turu birlikte gerekli'
            )

        target = None

        if payload.public_id is not None:
            target = target_by_public_id(
                db, payload.public_id
            )

            require_dealer(db, target, lock=True)

            actual_kind = designation(db, target.id)

            if actual_kind != payload.owner_kind:
                raise HTTPException(
                    409, 'Hesap turu uyusmuyor'
                )

            if (
                old and
                old.owner_id == target.id and
                old.owner_kind == actual_kind
            ):
                return {
                    "ok": True,
                    "assignment": assignment_view_v15(
                        db, old
                    )
                }

        if old is None and target is None:
            return {"ok": True, "assignment": None}

        now = datetime.now(timezone.utc)

        try:
            if old:
                old.closed_at = now
                old.closed_by = user.id

                # Close previous owner before inserting new.
                db.flush()

            new = None

            if target is not None:
                new = ReferralAssignmentV15(
                    code_id=code.id,
                    owner_id=target.id,
                    owner_kind=payload.owner_kind,
                    assigned_by=user.id,
                    assigned_at=now
                )

                db.add(new)
                db.flush()

            db.add(AdminAuditLog(
                admin_id=user.id,
                action='referral_assignment_v15',
                target_id=str(code.id),
                details=(
                    f'old={current_id};'
                    f'new={new.id if new else None};'
                    f'owner={target.id if target else None};'
                    f'kind={payload.owner_kind}'
                )
            ))

            result = assignment_view_v15(db, new)

            db.commit()

        except IntegrityError:
            db.rollback()
            raise HTTPException(
                409, 'Atama cakismasi. Tekrar deneyin.'
            )

        return {
            "ok": True,
            "assignment": result
        }



    @router.get('/referrals/assigned/me')
    def my_assigned_codes_v15(
        response: Response,
        before: int | None = Query(None, ge=1),
        limit: int = Query(30, ge=1, le=50),
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        require_referral_owner_v15(db, user)

        response.headers["Cache-Control"] = "no-store"

        periods = referral_periods_v15()

        query = select(ReferralCode).where(
            ReferralCode.id.in_(owned_codes_v15(user.id)),
            ReferralCode.kind == "CUSTOM"
        )

        if before is not None:
            query = query.where(
                ReferralCode.id < before
            )

        rows = list(db.scalars(
            query.order_by(
                ReferralCode.id.desc()
            ).limit(limit + 1)
        ))

        more = len(rows) > limit
        rows = rows[:limit]

        ids = [row.id for row in rows]

        counts = {}
        assigned_ids = set()

        if ids:
            stats = owned_redemptions_v15(
                select(
                    ReferralRedemption.code_id,
                    func.count(ReferralRedemption.id),
                    func.sum(case(
                        (
                            ReferralRedemption.created_at >=
                            periods["today"], 1
                        ), else_=0
                    )),
                    func.sum(case(
                        (
                            ReferralRedemption.created_at >=
                            periods["week"], 1
                        ), else_=0
                    )),
                    func.sum(case(
                        (
                            ReferralRedemption.created_at >=
                            periods["month"], 1
                        ), else_=0
                    ))
                ),
                user.id
            ).where(
                ReferralRedemption.code_id.in_(ids)
            ).group_by(
                ReferralRedemption.code_id
            )

            for cid, total, today, week, month in db.execute(stats):
                counts[cid] = {
                    "total": int(total or 0),
                    "today": int(today or 0),
                    "week": int(week or 0),
                    "month": int(month or 0)
                }

            assigned_ids = set(db.scalars(
                select(ReferralAssignmentV15.code_id).where(
                    ReferralAssignmentV15.owner_id == user.id,
                    ReferralAssignmentV15.code_id.in_(ids),
                    ReferralAssignmentV15.closed_at.is_(None)
                )
            ))

        items = []

        for row in rows:
            assigned = row.id in assigned_ids

            active = bool(
                assigned and
                row.active and
                row.uses < row.max_uses
            )

            items.append({
                "id": row.id,
                "code": row.code,
                "assigned": assigned,
                "active": active,
                "state": (
                    "historical" if not assigned else
                    "exhausted" if row.uses >= row.max_uses else
                    "active" if active else
                    "cancelled"
                ),
                "counts": counts.get(row.id, {
                    "total": 0,
                    "today": 0,
                    "week": 0,
                    "month": 0
                })
            })

        return {
            "items": items,
            "timezone": "Europe/Istanbul",
            "next_before": (
                rows[-1].id if more and rows else None
            )
        }


    @router.get('/referrals/assigned/me/{code_id}/uses')
    def my_assigned_code_uses_v15(
        code_id: int,
        response: Response,
        period: str = Query(
            "all",
            pattern="^(all|today|week|month)$"
        ),
        q: str = Query("", max_length=100),
        before: int | None = Query(None, ge=1),
        limit: int = Query(30, ge=1, le=50),
        db: Session = Depends(get_db),
        user: User = Depends(current_user)
    ):
        require_referral_owner_v15(db, user)

        response.headers["Cache-Control"] = "no-store"

        owned = db.scalar(
            select(ReferralAssignmentV15.id).where(
                ReferralAssignmentV15.code_id == code_id,
                ReferralAssignmentV15.owner_id == user.id
            ).limit(1)
        )

        if owned is None:
            raise HTTPException(
                404, "Referans kaydi bulunamadi"
            )

        query = owned_redemptions_v15(
            select(ReferralRedemption, User),
            user.id
        ).join(
            User,
            User.id == ReferralRedemption.user_id
        ).where(
            ReferralRedemption.code_id == code_id
        )

        if period != "all":
            query = query.where(
                ReferralRedemption.created_at >=
                referral_periods_v15()[period]
            )

        keyword = q.strip()

        if keyword:
            query = query.where(or_(
                User.public_id.contains(
                    keyword, autoescape=True
                ),
                User.nickname.icontains(
                    keyword, autoescape=True
                )
            ))

        if before is not None:
            query = query.where(
                ReferralRedemption.id < before
            )

        rows = list(db.execute(
            query.order_by(
                ReferralRedemption.id.desc()
            ).limit(limit + 1)
        ))

        more = len(rows) > limit
        rows = rows[:limit]

        return {
            "items": [{
                "id": redemption.id,
                "public_id": person.public_id,
                "nickname": person.nickname,
                "used_at": utc(
                    redemption.created_at
                ).isoformat()
            } for redemption, person in rows],
            "timezone": "Europe/Istanbul",
            "next_before": (
                rows[-1][0].id if more and rows else None
            )
        }


    @router.post('/admin/referrals')
    def create_code(payload: NewCode, db: Session = Depends(get_db), user: User = Depends(current_user)):
        require_da(db, user)
        if payload.kind == 'CUSTOM':
            code = normalize_referral_code(payload.code)
            amount = payload.reward
            if amount is None:
                raise HTTPException(422, 'Ödül miktarı gerekli.')
            if amount * payload.max_uses > 100000000:
                raise HTTPException(422, 'Bir kodun toplam ödül bütçesi 100.000.000 Lidya sınırını aşamaz.')
        else:
            if payload.code is not None or payload.reward is not None:
                raise HTTPException(422, 'Özel kod ve ödül için CUSTOM seçin.')
            code = ''.join(choice('ABCDEFGHJKLMNPQRSTUVWXYZ23456789') for _ in range(14))
            amount = 2500 if payload.kind == 'USER' else 12500
        obj = ReferralCode(code=code, kind=payload.kind, max_uses=payload.max_uses,
                           created_by=user.id, active=payload.active)
        try:
            db.add(obj)
            db.flush()
            if payload.kind == 'CUSTOM':
                db.add(CustomReferralReward(code_id=obj.id, amount=amount))
            db.add(AdminAuditLog(admin_id=user.id, action='referral_create', target_id=referral_audit_target(obj),
                details=f'{payload.kind}:{payload.max_uses}:reward={amount}:active={payload.active}:code={code}'))
            db.commit()
        except IntegrityError:
            db.rollback()
            raise HTTPException(409, 'Bu referans kodu zaten mevcut veya kayıt oluşturulamadı.')
        return {'id':obj.id, 'code': code, 'kind': payload.kind, 'max_uses': payload.max_uses,
                'reward': amount, 'active': obj.active}

    @router.get('/admin/referrals')
    def list_codes(db: Session = Depends(get_db), user: User = Depends(current_user)):
        require_da(db, user)
        rows = db.scalars(select(ReferralCode).order_by(ReferralCode.created_at.desc(), ReferralCode.id.desc()).limit(200)).all()
        result = []
        for r in rows:
            try:
                amount = reward_amount(db, r)
            except HTTPException:
                amount = None
            result.append({'id': r.id, 'code': r.code, 'kind': r.kind, 'uses': r.uses,
                'max_uses': r.max_uses, 'active': r.active and r.uses < r.max_uses and amount is not None,
                'reward': amount, 'remaining': max(0, r.max_uses-r.uses)})
        return result

    @router.patch('/admin/referrals/{code_id}/state')
    def set_code_state(code_id: int, payload: CodeState, db: Session = Depends(get_db), user: User = Depends(current_user)):
        require_da(db, user)
        row = db.get(ReferralCode, code_id, with_for_update=True)
        if not row: raise HTTPException(404, 'Kod bulunamadı')
        if row.kind != 'CUSTOM': raise HTTPException(409, 'Yeniden aktifleştirme yalnızca özel kodlara açıktır.')
        if payload.active:
            if row.uses >= row.max_uses: raise HTTPException(409, 'Kullanım limiti doldu.')
            reward_amount(db, row)
        row.active = payload.active
        db.add(AdminAuditLog(admin_id=user.id, action='referral_state', target_id=referral_audit_target(row),
            details=f'active={payload.active}:code={row.code}'))
        db.commit()
        return {'ok': True, 'active': row.active}

    @router.delete('/admin/referrals/{code_id}')
    def cancel_code(code_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
        require_da(db, user)
        row = db.get(ReferralCode, code_id, with_for_update=True)
        if not row: raise HTTPException(404, 'Kod bulunamadı')
        row.active = False
        db.add(AdminAuditLog(admin_id=user.id, action='referral_cancel', target_id=referral_audit_target(row), details=f'Kod iptal edildi; ödüller korundu: {row.code}'))
        db.commit()
        return {'ok': True}

    @router.post('/referrals/redeem')
    def redeem(payload: Redeem, db: Session = Depends(get_db), user: User = Depends(current_user)):
        # Lock code first to serialize usage count and prevent exceeding quota.
        code = db.scalar(select(ReferralCode).where(ReferralCode.code == normalize_referral_code(payload.code)).with_for_update())
        if not code: raise HTTPException(404, 'Geçersiz referans kodu')
        if db.scalar(select(ReferralRedemption.id).where(ReferralRedemption.code_id == code.id, ReferralRedemption.user_id == user.id)):
            raise HTTPException(409, 'Bu kodu daha önce kullandınız')
        if code.uses >= code.max_uses: raise HTTPException(409, 'Bu kod için maksimum limite ulaşılmıştır.')
        if not code.active: raise HTTPException(409, 'Bu kod artık aktif değil')
        wallet = db.scalar(select(User).where(User.id == user.id).with_for_update().execution_options(populate_existing=True))
        if not wallet: raise HTTPException(404, 'Kullanıcı bulunamadı')
        amount = reward_amount(db, code)
        if not wallet.is_active: raise HTTPException(403, 'Hesap aktif değil.')
        if int(wallet.lidya or 0) > 9223372036854775807 - amount:
            raise HTTPException(409, 'Bakiye sınırı aşılıyor.')
        db.info.update(lidya_operation='referral_reward', lidya_reference_id=str(code.id),
                       lidya_actor_id=code.created_by, lidya_details=code.kind)
        wallet.lidya = int(wallet.lidya or 0) + amount
        code.uses += 1
        if code.uses >= code.max_uses: code.active = False
        redemption = ReferralRedemption(
            code_id=code.id,
            user_id=user.id,
            amount=amount
        )
        db.add(redemption)

        # REFERRAL_ASSIGNMENT_ATTRIBUTION_V15
        # Keep attribution in the existing reward transaction.
        if code.kind == 'CUSTOM':
            assignment = current_assignment_v15(db, code.id)

            if assignment is not None:
                db.flush()

                db.add(ReferralAssignmentUseV15(
                    redemption_id=redemption.id,
                    assignment_id=assignment.id
                ))

        db.commit()
        return {'ok': True, 'code': code.code, 'amount': amount, 'balance': wallet.lidya}

    @router.get('/families/{family_id}/referral-reward')
    def family_status(family_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
        family = db.get(Family, family_id)
        if not family or family.closed: raise HTTPException(404, 'Aile bulunamadı')
        if family.owner_id != user.id: raise HTTPException(403, 'Yalnızca aile sahibi')
        last = db.scalar(select(FamilyReferralClaim).where(FamilyReferralClaim.family_id == family_id).order_by(FamilyReferralClaim.created_at.desc(), FamilyReferralClaim.id.desc()).limit(1))
        next_at = utc(last.created_at) + timedelta(days=30) if last else None
        count = len(db.scalars(select(FamilyMember.user_id).where(FamilyMember.family_id == family_id)).all())
        return {'family_id': family_id, 'member_count': count, 'next_claim_at': next_at.isoformat() if next_at else None, 'eligible': not next_at or datetime.now(timezone.utc) >= next_at}

    @router.post('/families/{family_id}/referral-reward')
    def family_claim(family_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)):
        family = db.scalar(select(Family).where(Family.id == family_id).with_for_update())
        if not family or family.closed: raise HTTPException(404, 'Aile bulunamadı')
        if family.owner_id != user.id: raise HTTPException(403, 'Yalnızca aile sahibi')
        last = db.scalar(select(FamilyReferralClaim).where(FamilyReferralClaim.family_id == family_id).order_by(FamilyReferralClaim.created_at.desc(), FamilyReferralClaim.id.desc()).limit(1))
        if last and datetime.now(timezone.utc) < utc(last.created_at) + timedelta(days=30):
            raise HTTPException(409, '30 günlük bekleme süresi henüz dolmadı')
        member_ids = list(dict.fromkeys(db.scalars(select(FamilyMember.user_id).where(FamilyMember.family_id == family_id)).all()))
        if not member_ids: raise HTTPException(409, 'Aile üyesi bulunamadı')
        if user.id not in member_ids: raise HTTPException(409, 'Aile sahibi üye listesinde bulunamadı')
        # Fail the whole transaction rather than silently paying only some members.
        member_users = list(db.scalars(select(User).where(User.id.in_(member_ids)).order_by(User.id).with_for_update().execution_options(populate_existing=True)))
        if len(member_users) != len(member_ids): raise HTTPException(409, 'Aile üye kayıtları tutarsız')
        claim = FamilyReferralClaim(family_id=family_id, owner_id=user.id, member_count=len(member_ids))
        db.add(claim); db.flush()
        owner_name = user.nickname
        for target in member_users:
            uid = target.id
            target.lidya = int(target.lidya or 0) + 1000
            db.add(FamilyReferralReceipt(claim_id=claim.id, user_id=uid, amount=1000))
            db.add(Notification(user_id=uid, kind='family_referral_reward', title='Aile Lidya ikramiyesi', body=f'Aile sahibiniz {owner_name} tarafından 1000 Lidya ikramiye dağıtıldı. 1000 Lidya hesabınıza tanımlanmıştır.'))
        db.commit()
        return {'ok': True, 'member_count': len(member_ids), 'amount_each': 1000, 'next_claim_at': (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()}
