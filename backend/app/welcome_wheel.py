"""Free welcome campaign. No balance, purchase, or paid lease mutations."""
import os
import secrets
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from sqlalchemy import Date, DateTime, ForeignKey, Integer, JSON, String, UniqueConstraint, select
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.exc import IntegrityError
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, StrictInt
from typing import Literal
from .db import Base, get_db
from .models import User
from . import staff_identity
from .welcome_admin import require_da
from .welcome_packages import offer_status
from .welcome_cosmetics import rewards_for, find_reward, entitlement_valid, utc
from .welcome_wheel_rewards import rewards_for_wheel, find_reward as find_premium_reward
from .welcome_wheel_rotation import ISTANBUL, WHEELS, Rotation, resolve

NAMES = dict(zip(WHEELS, ('Bronz Savaşçı','Bronz Zarafet','Gümüş Hükümdar','Gümüş Prenses','Altın İmparator','Altın Kraliçe','Ejderha Efsanesi','Anka Tanrıçası','Lidya Fatihi','Lidya İmparatoriçesi')))
THEMES = dict(zip(WHEELS, ('bronze','rose','silver','pearl','gold','queen','dragon','phoenix','conqueror','empress')))
DEFAULT_WEIGHTS = [24, 20, 16, 12, 10, 8, 6, 4]

class WheelConfig(Base):
    __tablename__ = 'welcome_wheel_config'
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    payload: Mapped[dict] = mapped_column(JSON, nullable=False)

class WheelAudit(Base):
    __tablename__ = 'welcome_wheel_audit'
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    actor: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    payload: Mapped[dict] = mapped_column(JSON, nullable=False)

class WheelAward(Base):
    __tablename__ = 'welcome_wheel_awards'
    __table_args__ = (UniqueConstraint('user_id','local_day',name='uq_welcome_wheel_daily'),)
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey('users.id',ondelete='CASCADE'), index=True)
    local_day: Mapped[date] = mapped_column(Date, nullable=False)
    wheel: Mapped[str] = mapped_column(String(32), nullable=False)
    slot: Mapped[int] = mapped_column(Integer, nullable=False)
    cosmetic_type: Mapped[str] = mapped_column(String(32), nullable=False)
    asset_key: Mapped[str] = mapped_column(String(255), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

class Settings(BaseModel):
    model_config = ConfigDict(extra='forbid')
    mode: Literal['off','manual','auto'] = 'off'
    anchor_monday: date | None = None
    order: list[int] = Field(default_factory=lambda:[0,1,2,3,4])
    manual_male: str | None = None
    manual_female: str | None = None
    weights: dict[str,list[int]] = Field(default_factory=dict)
    premium_rewards: bool = Field(default=False, strict=True)
    paid_start_prices: dict[str, StrictInt] = Field(default_factory=dict)

    def rotation(self):
        return Rotation(self.mode,self.anchor_monday,tuple(self.order),self.manual_male,self.manual_female)

    def validate_policy(self):
        self.rotation()

        from .welcome_wheel_pricing import price_for_count

        for wheel, price in self.paid_start_prices.items():
            price_for_count(wheel, 0, price)
        for key, weights in self.weights.items():
            if key not in WHEELS or len(weights)!=8 or any(type(w) is not int or w<1 or w>10000 for w in weights):
                raise ValueError('Her çark için sekiz pozitif ağırlık gerekli')
        return self

class Update(Settings):
    revision: int = Field(ge=0)

class Spin(BaseModel):
    model_config = ConfigDict(extra='forbid')
    wheel: str = Field(max_length=32)
    week_id: date
    revision: int = Field(ge=0)
    local_day: date


def enabled():
    return os.getenv('LIDYACHAT_WELCOME_WHEEL_ENABLED','false').strip().lower()=='true'


def appearance_allowed(user):
    return bool(enabled() and user.is_active and user.gender in ('male','female') and not staff_identity.role_for(user))


def now_utc():
    return datetime.now(timezone.utc)


def read_config(db, lock=False):
    stmt = select(WheelConfig).where(WheelConfig.id==1)
    if lock: stmt=stmt.with_for_update().execution_options(populate_existing=True)
    row=db.scalar(stmt)
    return row, Settings.model_validate(row.payload).validate_policy() if row else Settings()


def slots_for(wheel, config):
    if config.premium_rewards:
        return premium_slots_for(wheel, config)

    return legacy_slots_for(wheel, config)


def legacy_slots_for(wheel, config):
    gender=WHEELS[wheel]
    tier=wheel.split('_',1)[1]
    if tier not in ('bronze','silver','gold'): tier='gold'
    rewards=rewards_for(gender,tier)
    weights=config.weights.get(wheel,DEFAULT_WEIGHTS)
    total=sum(weights)
    return [{**rewards[i%len(rewards)],'slot':i,'duration_days':1 if i<4 else 3,'weight':w,'probability':w/total} for i,w in enumerate(weights)]


PREMIUM_SLOT_KINDS = (
    'frame', 'bubble', 'profile', 'entrance',
    'frame', 'bubble', 'profile', 'title',
)


def premium_slots_for(wheel, config):
    rewards = {
        item['type']: item
        for item in rewards_for_wheel(wheel)
    }

    if set(rewards) != set(PREMIUM_SLOT_KINDS):
        raise ValueError('Invalid premium collection')

    weights = config.weights.get(wheel, DEFAULT_WEIGHTS)
    total = sum(weights)

    return [
        {
            **rewards[kind],
            'slot': i,
            'duration_days': 1 if i < 4 else 3,
            'weight': weights[i],
            'probability': weights[i] / total,
            'preview_ready': True,
        }
        for i, kind in enumerate(PREMIUM_SLOT_KINDS)
    ]


def premium_preview_catalog(config):
    return {
        key: {
            'wheel': key,
            'name': NAMES[key],
            'theme': THEMES[key],
            'wheel_asset': f'welcome-wheel-v3/wheels/{key}.webp',
            'slots': premium_slots_for(key, config),
        }
        for key in WHEELS
    }


def wheel_artwork(wheel, config):
    if not config.premium_rewards:
        return {}

    return {
        'wheel_asset':
            f'welcome-wheel-v3/wheels/{wheel}.webp'
    }


def preview_catalog(config):
    return {
        key: {
            'wheel': key,
            'name': NAMES[key],
            'theme': THEMES[key],
            'slots': slots_for(key, config),
            **wheel_artwork(key, config),
        }
        for key in WHEELS
    }


def wheel_reward(award):
    premium = find_premium_reward(
        award.asset_key, award.cosmetic_type
    )

    if premium:
        if premium['wheel'] != award.wheel:
            return None
        return {
            **premium,
            'preview_ready': True,
        }

    return find_reward(
        award.asset_key, award.cosmetic_type
    )


def wheel_entitlement_valid(user, award, now=None):
    if not award or not getattr(user, 'is_active', False):
        return False

    item = wheel_reward(award)

    if not item:
        return False

    if item['source'] != 'welcome_wheel':
        return entitlement_valid(user, award, now)

    if award.user_id != user.id:
        return False

    if item['gender'] != getattr(user, 'gender', None):
        return False

    if award.expires_at is None:
        return False

    return utc(award.expires_at) > utc(now or now_utc())


def award_json(a):
    reward=wheel_reward(a)
    return {'wheel':a.wheel,'slot':a.slot,'asset_key':a.asset_key,'name':reward['name'] if reward else a.asset_key,'type':a.cosmetic_type,'expires_at':utc(a.expires_at).isoformat(),'local_day':a.local_day.isoformat()}


def status(db,user,now=None):
    from .welcome_wheel_paid import legacy_blocked

    if legacy_blocked():
        return {
            'available': False,
            'paid_only': True,
        }

    now=now or now_utc()
    if not appearance_allowed(user) or not offer_status(user,now)['eligible_for_offer']:
        return {'available':False}
    row,config=read_config(db)
    week=resolve(config.rotation(),now)
    wheel=week['selected'].get(user.gender)
    if not wheel: return {'available':False}
    day=now.astimezone(ISTANBUL).date()
    previous=db.scalar(select(WheelAward).where(WheelAward.user_id==user.id,WheelAward.local_day==day))
    return {'available':True,'wheel':wheel,'name':NAMES[wheel],'theme':THEMES[wheel], 'revision':row.revision,'week_id':week['week_id'],'ends_at':week['ends_at'],'local_day':day.isoformat(),'remaining':0 if previous else 1,'slots':slots_for(wheel,config),**wheel_artwork(wheel,config),'last_award':award_json(previous) if previous else None}


def draw(db,user_id,payload,now=None):
    from .welcome_wheel_paid import legacy_blocked

    if legacy_blocked():
        raise HTTPException(
            403, 'Ücretsiz çark kaldırıldı'
        )

    # Always lock configuration then user. No debit or purchase endpoint.
    row,config=read_config(db,lock=True)
    user=db.scalar(select(User).where(User.id==user_id).with_for_update().execution_options(populate_existing=True))
    now=now or now_utc()
    if user is None or not appearance_allowed(user) or not offer_status(user,now)['eligible_for_offer']:
        raise HTTPException(403,'Kampanyaya uygun hesap gerekli')
    day=now.astimezone(ISTANBUL).date()
    previous=db.scalar(select(WheelAward).where(WheelAward.user_id==user.id,WheelAward.local_day==day))
    if previous: return {'award':award_json(previous),'already_used':True}
    week=resolve(config.rotation(),now)
    wheel=week['selected'].get(user.gender)
    if not row or not wheel or payload.wheel!=wheel or payload.week_id.isoformat()!=week['week_id'] or payload.revision!=row.revision or payload.local_day!=day:
        raise HTTPException(409,'Çark değişti; yenile')
    slots=slots_for(wheel,config)
    point=secrets.randbelow(sum(x['weight'] for x in slots))
    for slot in slots:
        point-=slot['weight']
        if point<0: break
    a=WheelAward(user_id=user.id,local_day=day,wheel=wheel,slot=slot['slot'],cosmetic_type=slot['type'],asset_key=slot['asset_key'],created_at=now,expires_at=now+timedelta(days=slot['duration_days']))
    db.add(a)
    db.flush()
    return {'award':award_json(a),'already_used':False}


def update(db,user,payload):
    require_da(db,user)
    try:
        config=Settings.model_validate(payload.model_dump(exclude={'revision'})).validate_policy()
    except ValueError as e:
        raise HTTPException(422,str(e)) from e
    if config.mode!='off' and not enabled():
        raise HTTPException(503,'Çark altyapısı kapalı')
    row,previous=read_config(db,lock=True)

    # Older admin clients must not reset paid prices.
    if 'paid_start_prices' not in payload.model_fields_set:
        config.paid_start_prices = dict(previous.paid_start_prices)
    if payload.revision!=(row.revision if row else 0): raise HTTPException(409,'Ayar değişti; yenile')
    data=config.model_dump(mode='json')
    if row is None:
        row=WheelConfig(id=1,revision=1,payload=data);db.add(row)
    else:
        row.revision+=1;row.payload=data
    db.add(WheelAudit(actor=user.id,created_at=now_utc(),payload={'revision':row.revision,'settings':data}))
    db.flush()
    return {'revision':row.revision,'settings':data}


def items(db,user,now=None):
    if not appearance_allowed(user): return []
    now=now or now_utc()
    from .welcome_appearance import selected_key
    awards=db.scalars(select(WheelAward).where(WheelAward.user_id==user.id,WheelAward.expires_at>now).order_by(WheelAward.expires_at.desc())).all()
    result=[];seen=set()
    for a in awards:
        if a.asset_key in seen or not wheel_entitlement_valid(user,a,now): continue
        seen.add(a.asset_key)
        item=wheel_reward(a)
        allowed=True
        if item['type']=='frame':
            from .dealer_routes import require_role_cosmetics_unlocked
            try: require_role_cosmetics_unlocked(db,user.id)
            except HTTPException as e:
                if e.status_code!=403: raise
                allowed=False
        result.append({'type':item['type'],'asset_key':item['asset_key'],'asset':item['preview_asset'],'equip_key':item['asset_key'],'name':item['name']+' · Çark','source':'welcome_wheel','tier':item['tier'],'level':0,'expires_at':award_json(a)['expires_at'],'expired':False,'equipped':bool(allowed and selected_key(db,user,item['type'])==a.asset_key),'locked':not allowed,'compatible':True,'activation_enabled':allowed})
    return result


def register_auth(current_user):
    router=APIRouter(prefix='/v1',tags=['Welcome wheel'])
    def no_cache(response): response.headers['Cache-Control']='private, no-store';response.headers['Vary']='Authorization'
    @router.get('/welcome-wheel/status')
    def get_status(response:Response,user=Depends(current_user),db=Depends(get_db)):
        no_cache(response);return status(db,user)
    @router.post('/welcome-wheel/spin')
    def spin(payload:Spin,response:Response,user=Depends(current_user),db=Depends(get_db)):
        no_cache(response)
        try:
            result=draw(db,user.id,payload);db.commit();return result
        except IntegrityError:
            db.rollback();raise HTTPException(409,'Günlük hak kullanıldı veya ayar değişti; yenile')
        except Exception:
            db.rollback();raise
    @router.get('/admin/welcome-wheel')
    def admin(response:Response,user=Depends(current_user),db=Depends(get_db)):
        no_cache(response);require_da(db,user);row,config=read_config(db)
        return {'enabled':enabled(),'revision':row.revision if row else 0,'settings':config.model_dump(mode='json'),'names':NAMES,'previews':preview_catalog(config),'premium_previews':premium_preview_catalog(config),'default_weights':DEFAULT_WEIGHTS,'current':resolve(config.rotation(),now_utc()),'recent':[{**award_json(a),'public_id':pid} for a,pid in db.execute(select(WheelAward,User.public_id).join(User,User.id==WheelAward.user_id).order_by(WheelAward.id.desc()).limit(50)).all()]}
    @router.put('/admin/welcome-wheel')
    def save(payload:Update,response:Response,user=Depends(current_user),db=Depends(get_db)):
        no_cache(response)
        try:
            result=update(db,user,payload);db.commit();return result
        except IntegrityError:
            db.rollback();raise HTTPException(409,'Ayar değişti; yenile')
        except Exception:
            db.rollback();raise
    return router
