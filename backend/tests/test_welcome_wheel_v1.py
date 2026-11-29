from datetime import datetime, timedelta, timezone, date
from uuid import uuid4
import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, select, func
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from backend.app.models import User
from backend.app.admin_models import AdminRole
from backend.app import welcome_wheel as w

NOW = datetime(2026, 11, 29, 21, tzinfo=timezone.utc)

@pytest.fixture
def db(monkeypatch):
    monkeypatch.setenv('LIDYACHAT_WELCOME_WHEEL_ENABLED','true')
    engine=create_engine('sqlite://')
    for t in (User,AdminRole,w.WheelConfig,w.WheelAudit,w.WheelAward): t.__table__.create(engine)
    with Session(engine,expire_on_commit=False) as db:
        yield db
    engine.dispose()

def account(db,gender='male',age=0,role=None):
    u=User(id=uuid4().hex,public_id=str(uuid4().int%9000000000+1000000000),nickname='Wheel Test',gender=gender,profile_completed=True,is_active=True,created_at=NOW-timedelta(days=age),lidya=500,lidya_gem=7)
    db.add(u);db.flush()
    if role: db.add(AdminRole(user_id=u.id,role=role))
    db.commit();return u

def auto(db):
    da=account(db,role='DA');w.update(db,da,w.Update(revision=0,mode='auto',anchor_monday=date(2026,11,30)));db.commit();return da

def payload(s):
    return w.Spin(**{k:s[k] for k in ('wheel','week_id','revision','local_day')})

def test_default_off(db):
    u=account(db);assert not w.status(db,u,NOW)['available']

@pytest.mark.parametrize('gender,wheel',[('male','male_bronze'),('female','female_bronze')])
def test_free_award_and_idempotency(db,gender,wheel):
    auto(db);u=account(db,gender);s=w.status(db,u,NOW);assert s['wheel']==wheel
    a=w.draw(db,u.id,payload(s),NOW);db.commit()
    b=w.draw(db,u.id,payload(s),NOW);db.commit()
    assert a['award']==b['award'] and b['already_used']
    assert u.lidya==500 and u.lidya_gem==7
    assert w.status(db,u,NOW)['remaining']==0
    assert db.scalar(select(func.count()).select_from(w.WheelAward))==1

@pytest.mark.parametrize('role,age,gender', [('DA',0,'male'),(None,7,'male'),(None,0,'unspecified')])
def test_ineligible(db,role,age,gender):
    auto(db);u=account(db,gender,age,role);assert not w.status(db,u,NOW)['available']

def test_manual_switch_does_not_reset_daily(db):
    da=auto(db);u=account(db);s=w.status(db,u,NOW);w.draw(db,u.id,payload(s),NOW);db.commit()
    w.update(db,da,w.Update(revision=1,mode='manual',manual_male='male_gold'));db.commit()
    new=w.status(db,u,NOW);assert new['wheel']=='male_gold' and new['remaining']==0
    assert w.draw(db,u.id,payload(new),NOW)['already_used']
    next_day=NOW+timedelta(days=1);new=w.status(db,u,next_day);assert new['remaining']==1
    w.draw(db,u.id,payload(new),next_day);db.commit();assert db.scalar(select(func.count()).select_from(w.WheelAward))==2

def test_stale_revision_and_non_da(db):
    da=auto(db);u=account(db);old=w.status(db,u,NOW)
    with pytest.raises(HTTPException) as err: w.update(db,u,w.Update(revision=1))
    assert err.value.status_code==403
    w.update(db,da,w.Update(revision=1,mode='manual',manual_male='male_gold'));db.commit()
    with pytest.raises(HTTPException) as err: w.draw(db,u.id,payload(old),NOW)
    assert err.value.status_code==409

def test_kill_switch(db,monkeypatch):
    auto(db);u=account(db);s=w.status(db,u,NOW);monkeypatch.setenv('LIDYACHAT_WELCOME_WHEEL_ENABLED','false')
    assert not w.status(db,u,NOW)['available']
    with pytest.raises(HTTPException): w.draw(db,u.id,payload(s),NOW)
    assert u.lidya==500

def test_unique_daily_constraint(db):
    auto(db);u=account(db);s=w.status(db,u,NOW);w.draw(db,u.id,payload(s),NOW);db.commit()
    old=db.scalar(select(w.WheelAward));d={c.name:getattr(old,c.name) for c in w.WheelAward.__table__.columns if c.name!='id'};db.add(w.WheelAward(**d))
    with pytest.raises(IntegrityError): db.flush()
    db.rollback()

def test_weights_and_reward_registry():
    for key in w.WHEELS:
        slots=w.slots_for(key,w.Settings());assert len(slots)==8
        assert sum(s['weight'] for s in slots)==100
        assert all(s['gender']==w.WHEELS[key] and s['duration_days'] in (1,3) for s in slots)
    with pytest.raises(ValueError): w.Settings(weights={'male_gold':[1]*7}).validate_policy()

def test_wheel_entitlement_and_expiry(db,monkeypatch):
    from backend.app.cosmetic_leases import CosmeticLease
    from backend.app import welcome_appearance as appearance
    from backend.app.welcome_inventory import inventory
    # Exercise actual appearance and inventory, without a paid purchase or lease.
    CosmeticLease.__table__.create(db.bind)
    monkeypatch.setenv('LIDYACHAT_WELCOME_APPEARANCE_ENABLED','false')
    monkeypatch.setattr(w.secrets,'randbelow',lambda n:24) # bronze bubble, one day
    auto(db);u=account(db);s=w.status(db,u,NOW);result=w.draw(db,u.id,payload(s),NOW);db.commit()
    key=result['award']['asset_key'];assert result['award']['type']=='bubble'
    records=inventory(db,u,NOW);assert len(records)==1 and records[0]['source']=='welcome_wheel'
    assert records[0]['activation_enabled'] and not appearance.pilot_allowed(u)
    appearance.set_preference(db,u.id,'bubble',key,True,NOW);db.commit()
    assert appearance.public_key(db,u,'bubble',NOW)==key
    with pytest.raises(HTTPException): appearance.set_preference(db,u.id,'bubble','welcome_male_gold_bubble_v1',True,NOW)
    assert appearance.public_key(db,u,'bubble',NOW+timedelta(days=1)) is None
    assert db.scalar(select(func.count()).select_from(CosmeticLease))==0
    assert u.lidya==500


def test_premium_preview_catalog():
    config = w.Settings()
    previews = w.preview_catalog(config)
    assert len(previews) == 10
    assert set(previews) == set(w.WHEELS)
    assert len({p["theme"] for p in previews.values()}) == 10

    for key, item in previews.items():
        assert item["wheel"] == key
        assert item["name"] == w.NAMES[key]
        assert item["slots"] == w.slots_for(key, config)
        assert len(item["slots"]) == 8
        assert abs(sum(
            s["probability"] for s in item["slots"]
        ) - 1) < 0.000001


def test_premium_preview_custom_weights():
    config = w.Settings(
        weights={"male_dragon": [1,2,3,4,5,6,7,8]}
    ).validate_policy()

    slots = w.preview_catalog(config)["male_dragon"]["slots"]

    assert [s["weight"] for s in slots] == [1,2,3,4,5,6,7,8]
    assert slots[7]["probability"] == 8 / 36
