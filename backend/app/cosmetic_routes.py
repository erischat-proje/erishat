from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import text

from .db import get_db
from . import staff_identity
from .cosmetics import catalog, find_asset, PRICE, VIP_PRICE
from .schemas import CosmeticApply, CosmeticPurchase
from .session import get_user_from_token
from .models import UserCosmetic, User
from sqlalchemy import select
from .platform_models import VipStatus, VipRewardClaim
from .wallpapers import catalog as wallpaper_catalog, find as find_wallpaper
from .vip_presentation import presentation_rewards, entry_style, entry_selection, entrance_inventory

from .cosmetic_leases import CosmeticLease, MONTHS, PRICES, add_months, active as lease_active, get as get_lease, permanent as permanent_cosmetic
from datetime import datetime, timezone
from pydantic import BaseModel, Field

router = APIRouter(prefix="/v1", tags=["cosmetics"])


def current_cosmetic_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Bearer token gerekli")
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Bearer token gerekli")
    user = get_user_from_token(db, token)
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="Geçersiz veya süresi dolmuş oturum")
    from .vip_membership import sync
    sync(db,user.id)
    from .welcome_appearance import cleanup_if_selected
    cleanup_if_selected(db, user)
    db.commit()
    return user


from .vip_membership import THRESHOLDS as VIP_SPEND_THRESHOLDS

def vip_level(db: Session, user_id: str) -> int:
    row = db.get(VipStatus, user_id)
    return int(row.level) if row else 0


def vip_level_rewards(user) -> list[dict]:
    gender = user.gender if user.gender in {"female", "male"} else None
    by_level: dict[int, list[dict]] = {}
    for item in catalog():
        if not item.get("vip"):
            continue
        if item["type"] in {"avatar", "frame"} and item.get("gender") != entry_style(user):
            continue
        by_level.setdefault(int(item["vip_level"]), []).append({
            "cosmetic_type": item["type"], "asset_key": item["asset_key"], "gender": item.get("gender"),
            "asset_url": item.get("asset_url", item["asset_key"]), "name": item.get("name")
        })
    for item in wallpaper_catalog(entry_style(user)):
        if item["tier"] == "vip":
            by_level.setdefault(item["vip_level"], []).append({
                "cosmetic_type": "wallpaper", "asset_key": item["key"], "asset_url": item["asset"]
            })
    return [{"level": level, "rewards": by_level.get(level, []),
             "presentation_rewards": presentation_rewards(level, entry_style(user))} for level in range(1, 13)]


@router.get("/cosmetics")
def list_cosmetics(kind: str | None = None, gender: str | None = None):
    items = catalog()
    if kind:
        items = [item for item in items if item["type"] == kind]
    if gender:
        items = [item for item in items if item["gender"] in (None, gender)]
    return {"items": items, "price": PRICE, "vip_price": VIP_PRICE, "rental_prices": {k:dict(zip(MONTHS,v)) for k,v in PRICES.items()}}


@router.get("/me/cosmetics")
def owned_cosmetics(user=Depends(current_cosmetic_user), db: Session = Depends(get_db)):
    rows = db.execute(
        text("SELECT cosmetic_type, asset_key FROM user_cosmetics WHERE user_id=:uid ORDER BY id"),
        {"uid": user.id},
    ).mappings().all()
    active = {(i['type'], i['asset_key']) for i in catalog()}
    walls = {i['key'] for i in wallpaper_catalog()}
    permanent_items=[dict(row) for row in rows if (row['cosmetic_type'] not in ('frame', 'wallpaper') or (row['cosmetic_type'], row['asset_key']) in active or row['asset_key'] in walls)]
    from .welcome_inventory import is_welcome_key
    permanent_items = [
        item for item in permanent_items
        if not is_welcome_key(item["asset_key"])
    ]
    rentals=[]
    for lease in db.scalars(select(CosmeticLease).where(CosmeticLease.user_id==user.id)):
        if is_welcome_key(lease.asset_key):
            continue
        if lease_active(lease):rentals.append({'cosmetic_type':lease.cosmetic_type,'asset_key':lease.asset_key,'expires_at':lease.expires_at.isoformat(),'rental':True})
    keys={(i['cosmetic_type'],i['asset_key']) for i in permanent_items}
    return {'items':permanent_items+[i for i in rentals if (i['cosmetic_type'],i['asset_key']) not in keys], 'vip_level':vip_level(db,user.id)}


def ensure_vip_rewards(db, user, owned, claimed):
    current_vip = vip_level(db, user.id)
    for level in vip_level_rewards(user):
        if level['level'] > current_vip:
            continue
        if level['level'] not in claimed:
            db.add(VipRewardClaim(
                user_id=user.id,
                level=level['level'],
            ))
            claimed.add(level['level'])
        for reward in level['rewards']:
            pair = (reward['cosmetic_type'], reward['asset_key'])
            if pair not in owned:
                db.add(UserCosmetic(user_id=user.id, cosmetic_type=pair[0], asset_key=pair[1]))
                owned.add(pair)
    db.flush()
    return current_vip


@router.get("/me/appearance-inventory")
def appearance_inventory(user=Depends(current_cosmetic_user), db: Session = Depends(get_db)):
    """One ownership-authoritative inventory for every appearance category."""
    from sqlalchemy import select
    from .models import User
    from .relationship_models import Couple, CoupleRing
    from .relationship_routes import owned_house, ring_asset
    from . import relationship_rewards
    # Serialize automatic entitlements and legacy claim repairs with purchases/equips.
    house = relationship_rewards.house_for(db, user.id)
    if house:
        house = owned_house(db, user.id, lock=True)
        relationship_rewards.ensure_rewards(db, house)
    else:
        db.scalar(select(User).where(User.id == user.id).with_for_update().execution_options(populate_existing=True))
    owned = {(r.cosmetic_type, r.asset_key) for r in db.scalars(select(UserCosmetic).where(UserCosmetic.user_id == user.id))}
    leases={(r.cosmetic_type,r.asset_key):r for r in db.scalars(select(CosmeticLease).where(CosmeticLease.user_id==user.id))}
    # Rental assets participate in collection but are never made permanently owned.
    owned |= {pair for pair,lease in leases.items() if lease_active(lease)}
    claimed = {r.level for r in db.scalars(select(VipRewardClaim).where(VipRewardClaim.user_id == user.id))}
    # Presentation entrances and the new wallpapers are level entitlements,
    # independent of historical avatar/frame reward claim records.
    for item in wallpaper_catalog(entry_style(user)):
        if not item.get('gender') or not (item.get('free') or item['vip_level'] <= vip_level(db, user.id)):
            continue
        pair = ('wallpaper', item['key'])
        if pair not in owned:
            db.add(UserCosmetic(user_id=user.id, cosmetic_type=pair[0], asset_key=pair[1]))
            owned.add(pair)
    from .cosmetics import frame_catalog
    for item in frame_catalog():
        if item['gender'] != entry_style(user) or item['vip_level'] > vip_level(db, user.id): continue
        pair = ('frame', item['asset_key'])
        if pair not in owned:
            db.add(UserCosmetic(user_id=user.id, cosmetic_type='frame', asset_key=pair[1]))
            owned.add(pair)
    current_vip = ensure_vip_rewards(
        db, user, owned, claimed
    )
    db.flush()
    normal = {(i['type'], i['asset_key']): i for i in catalog()}
    wallpapers = {i['key']: i for i in wallpaper_catalog()}
    result = entrance_inventory(db, user)
    entry_mode, _ = entry_selection(db, user.id)
    labels = {'avatar':'Avatar', 'frame':'Çerçeve', 'wallpaper':'Duvar kağıdı', 'bubble':'Sohbet balonu',
              'profile':'Profil görünümü', 'room_wallpaper':'Oda duvar kâğıdı', 'title':'Ünvan', 'entrance':'Oda girişi', 'ring':'Yüzük', 'relationship_status':'İlişki düzeyi ünvanı'}
    from .welcome_inventory import (
        inventory as welcome_inventory,
        is_welcome_key,
    )
    for kind, key in sorted(owned):
        if is_welcome_key(key):
            continue
        if kind not in labels or kind == 'ring': continue
        if kind=='entrance' and key.startswith('shop-expansion/'):continue
        if kind in ('avatar','bubble','title','profile') and normal.get((kind,key),{}).get('gender') not in (None,entry_style(user)):continue
        if kind == 'frame' and ((kind, key) not in normal or normal[(kind, key)].get('gender') != entry_style(user) or normal[(kind, key)].get('vip_level', 0) > vip_level(db, user.id)): continue
        if kind == 'wallpaper' and key not in wallpapers: continue
        if kind == 'wallpaper' and wallpapers.get(key, {}).get('gender') not in (None, entry_style(user)): continue
        if kind == 'wallpaper' and wallpapers.get(key, {}).get('gender') and wallpapers[key]['vip_level'] > vip_level(db, user.id): continue
        relation = key.startswith(relationship_rewards.PREFIX)
        if relation and not house: continue
        item = normal.get((kind, key), {})
        wall = wallpapers.get(key, {}) if kind == 'wallpaper' else {}
        required_vip = int(
            item.get('vip_level', 0)
            or wall.get('vip_level', 0)
            or 0
        )
        if required_vip > current_vip:
            continue
        if kind == 'relationship_status':
            status=next((k for k in relationship_rewards.STATUS_NAMES if relationship_rewards.status_asset(k)==key),None)
            if not house or status not in relationship_rewards.status_unlocked(db,house):continue
            result.append({'type':kind,'asset_key':key,'asset':key,'name':relationship_rewards.STATUS_NAMES[status],
                'source':'relationship','level':0,'equip_key':key,
                'equipped':relationship_rewards.status_for(db,house,user.id)==status,
                'compatible':relationship_rewards.status_compatible(house,status)})
            continue
        reward = next((r for r in relationship_rewards.items(user.gender) if r['type'] == kind and r['asset_key'] == key), {}) if relation else {}
        if relation:
            equipped = relationship_rewards.selected(db, user.id, kind) == key
            if kind in ('bubble','title') and getattr(user,kind+'_asset',None):equipped=False
            if kind == 'entrance':
                equipped = equipped and entry_mode == 'relationship'
        else:
            equipped = (
                user._avatar_asset
                if kind == 'avatar'
                else getattr(user, kind + '_asset', None)
            ) == key
        lease=leases.get((kind,key))
        rented=bool(lease and not permanent_cosmetic(db,user.id,kind,key))
        result.append({'type':kind, 'asset_key':key, 'asset':wall.get('asset', key),
                       'name':reward.get('name', wall.get('name', item.get('name', labels[kind]))), 'source':'relationship' if relation else 'vip' if item.get('vip') or wall.get('tier') == 'vip' else 'task' if item.get('task_only') else 'shop' if item.get('expansion') else 'standard',
                       'level':reward.get('level', item.get('vip_level', wall.get('vip_level', 0))) or 0,
                'equipped':equipped, 'equip_key':key, 'expires_at':lease.expires_at.isoformat() if rented else None, 'expired':False, 'source':'rental' if rented else ('relationship' if relation else 'vip' if item.get('vip') or wall.get('tier') == 'vip' else 'task' if item.get('task_only') else 'shop' if item.get('expansion') else 'standard')})
    if house:
        for ring in db.scalars(select(CoupleRing).where(CoupleRing.couple_id == house.id)):
            result.append({'type':'ring', 'asset_key':ring_asset(ring.ring), 'asset':ring_asset(ring.ring),
                           'name':'Yüzük', 'source':'relationship', 'level':0, 'equip_key':ring.ring, 'equipped':house.ring == ring.ring})
    from .shop_expansion import room_inventory
    result.extend(room_inventory(db,user))
    result.extend(welcome_inventory(db,user))

    from .nobility_collection import (
        inventory as nobility_inventory,
    )
    result.extend(nobility_inventory(db, user))

    labels.update({
        'nobility_badge': 'Asalet Rozeti',
        'nobility_banner': 'Hediye Afişi',
        'nobility_room_frame': 'Oda Kartı Çerçevesi',
    })

    if staff_identity.role_for(user):
        result = [item for item in result if item['type'] not in ('avatar','frame')] + staff_identity.inventory()
    db.commit()
    return {'items':result, 'categories':list(labels), 'vip_level':vip_level(db, user.id), 'management_locked':bool(staff_identity.role_for(user))}


@router.get("/me/vip/rewards")
def list_vip_rewards(user=Depends(current_cosmetic_user), db: Session = Depends(get_db)):
    db.scalar(
        select(User).where(User.id == user.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    from .vip_membership import sync
    sync(db, user.id, force_lock=True)

    claimed = {
        r.level for r in db.scalars(
            select(VipRewardClaim).where(
                VipRewardClaim.user_id == user.id
            )
        )
    }
    owned = {
        (r.cosmetic_type, r.asset_key)
        for r in db.scalars(
            select(UserCosmetic).where(
                UserCosmetic.user_id == user.id
            )
        )
    }

    current = ensure_vip_rewards(db, user, owned, claimed)

    result = [
        {
            **row,
            "unlocked": row["level"] <= current,
            "claimed": row["level"] in claimed,
            "complete": all(
                (r["cosmetic_type"], r["asset_key"]) in owned
                for r in row["rewards"]
            ),
        }
        for row in vip_level_rewards(user)
    ]
    db.commit()
    return result


@router.post("/me/vip/rewards/{level}/claim")
def claim_vip_level_rewards(level: int, user=Depends(current_cosmetic_user), db: Session = Depends(get_db)):
    if level < 1 or level > 12:
        raise HTTPException(status_code=404, detail="VIP ödülü bulunamadı")
    db.execute(text("SELECT id FROM users WHERE id=:uid FOR UPDATE"), {"uid": user.id}).first()
    if vip_level(db, user.id) < level:
        raise HTTPException(status_code=403, detail=f"VIP {level} seviyesi gerekli")
    already_claimed = db.get(VipRewardClaim, (user.id, level)) is not None
    rewards = next((item["rewards"] for item in vip_level_rewards(user) if item["level"] == level), [])
    if not already_claimed:
        db.add(VipRewardClaim(user_id=user.id, level=level))
    # Older claims only contained avatars/frames. Repair missing inventory items
    # under the same user lock; never pay currency or duplicate existing rewards.
    for reward in rewards:
        owned = db.query(UserCosmetic.id).filter(
            UserCosmetic.user_id == user.id,
            UserCosmetic.cosmetic_type == reward["cosmetic_type"],
            UserCosmetic.asset_key == reward["asset_key"],
        ).first()
        if not owned:
            db.add(UserCosmetic(user_id=user.id, cosmetic_type=reward["cosmetic_type"], asset_key=reward["asset_key"]))
    db.commit()
    return {"level": level, "claimed": True, "already_claimed": already_claimed, "rewards": rewards,
            "presentation_rewards": presentation_rewards(level, entry_style(user))}


@router.post("/me/vip/entrance/equip")
def equip_vip_entrance(payload: dict, user=Depends(current_cosmetic_user), db: Session = Depends(get_db)):
    from sqlalchemy import select
    from .models import User
    db.scalar(select(User).where(User.id == user.id).with_for_update().execution_options(populate_existing=True))
    key = payload.get("asset_key")
    current = max(0, min(12, vip_level(db, user.id)))
    from .shop_expansion import find as shop_find,owns
    shop=shop_find(key,'entrance') if isinstance(key,str) else None
    if shop:
        if shop['gender']!=entry_style(user) or not owns(db,user.id,key,'entrance'):raise HTTPException(403,'Önce bu oda girişini satın almalısınız.')
    elif key not in ("normal", "auto"):
        allowed = {f"vip-entrance-{n}" for n in range(1, current + 1)}
        if not isinstance(key, str) or key not in allowed:
            raise HTTPException(403, "Bu VIP oda girişi henüz kazanılmadı.")
    status = db.get(VipStatus, user.id)
    if status is None:
        status = VipStatus(user_id=user.id, level=0, total_spent=0)
        db.add(status)
    status.entry_effect = None if key == "auto" else key
    db.commit()
    return {"ok": True, "entry_effect": status.entry_effect}


class CosmeticRent(BaseModel):
    cosmetic_type:str
    asset_key:str=Field(min_length=1,max_length=255)
    months:int
    expected_price:int|None=Field(default=None,gt=0)
    ad_reward_spend:int=Field(default=0,ge=0,strict=True)

@router.post('/me/cosmetics/rent')
def rent_cosmetic(payload:CosmeticRent,user=Depends(current_cosmetic_user),db:Session=Depends(get_db)):
    kind,key,months=payload.cosmetic_type,payload.asset_key,payload.months
    if kind not in PRICES or months not in MONTHS:raise HTTPException(422,'Geçersiz kiralama seçeneği.')
    if kind in ('avatar','frame'):
        from .dealer_routes import require_role_cosmetics_unlocked
        require_role_cosmetics_unlocked(db, user.id)
        staff_identity.require_editable(user)
    try:asset=find_asset(key,kind)
    except ValueError:raise HTTPException(422,'Geçersiz görünüm anahtarı.')
    if not asset:raise HTTPException(404,'Görünüm bulunamadı.')
    if asset.get('gender') not in (None,entry_style(user)):raise HTTPException(403,'Bu görünüm profilinize uygun değil.')
    if asset.get('vip') or asset.get('free') or asset.get('task_only') or asset.get('relationship'):
        raise HTTPException(403,'Bu ürün kiralama için uygun değil.')
    locked=db.scalar(select(User).where(User.id==user.id).with_for_update().execution_options(populate_existing=True))
    if permanent_cosmetic(db,user.id,kind,key):raise HTTPException(409,'Bu ürüne süresiz erişiminiz zaten var.')
    from .vip_privileges import coupon_price
    original_price=PRICES[kind][MONTHS.index(months)]
    price=coupon_price(db,user.id,original_price)
    if payload.expected_price is not None and payload.expected_price != price:
        raise HTTPException(
            409,
            'Kiralama fiyatı değişti. Güncel fiyatı kontrol edip yeniden onaylayın.'
        )
    if locked is None:
        raise HTTPException(404, 'Kullanıcı bulunamadı.')

    # V15.2: Explicit use of restricted advertising rewards.
    # Only personal cosmetic rental may consume this wallet.
    ad_spent = payload.ad_reward_spend
    normal_spent = price - ad_spent
    ad_wallet = None

    if ad_spent:
        if payload.expected_price is None or ad_spent > price:
            raise HTTPException(
                422, 'Reklam Lidya tutarını kontrol edin.'
            )

        from .admob_reward_routes import AdmobRestrictedWallet

        ad_wallet = db.get(
            AdmobRestrictedWallet,
            user.id,
            populate_existing=True
        )

        if ad_wallet is None or ad_wallet.balance < ad_spent:
            raise HTTPException(
                400, 'Yeterli Reklam Lidya yok.'
            )

    if int(locked.lidya or 0) < normal_spent:
        raise HTTPException(400, 'Yeterli Lidya yok.')
    if coupon_price(db,user.id,original_price,consume=True)!=price:
        raise HTTPException(409,'Kupon durumu değişti. Tekrar deneyin.')
    now=datetime.now(timezone.utc)
    lease=get_lease(db,user.id,kind,key)
    until=add_months(max(now,lease.expires_at.replace(tzinfo=timezone.utc) if lease and lease.expires_at.tzinfo is None else lease.expires_at if lease else now),months)
    if lease:lease.expires_at=until
    else:db.add(CosmeticLease(user_id=user.id,cosmetic_type=kind,asset_key=key,expires_at=until))
    locked.lidya -= normal_spent

    if ad_wallet is not None:
        ad_wallet.balance -= ad_spent

    # Advertising rewards never count toward VIP spending.
    from .vip_spending import record_spend
    if normal_spent:
        record_spend(db, user.id, normal_spent, 'cosmetic')

    db.commit()

    result = {
        'ok': True,
        'spent': price,
        'expires_at': until.isoformat(),
        'months': months,
        'asset_key': key,
        'cosmetic_type': kind
    }

    if ad_spent:
        result.update({
            'normal_spent': normal_spent,
            'ad_reward_spent': ad_spent,
            'ad_reward_balance': ad_wallet.balance
        })

    return result

@router.post("/me/cosmetics/purchase")
def purchase_cosmetic(payload: CosmeticPurchase, user=Depends(current_cosmetic_user), db: Session = Depends(get_db)):
    kind = payload.cosmetic_type
    key = payload.asset_key
    if kind in ('avatar','frame'):
        from .dealer_routes import require_role_cosmetics_unlocked
        require_role_cosmetics_unlocked(db, user.id)
        staff_identity.require_editable(user)
    try:asset=find_asset(key,kind)
    except ValueError:raise HTTPException(422,'Geçersiz görünüm anahtarı.')
    if not asset:
        raise HTTPException(status_code=404, detail="Görünüm bulunamadı")
    if asset.get('gender') not in (None,entry_style(user)):raise HTTPException(403,'Bu görünüm profilinin cinsiyetine uygun değil.')
    if asset.get('task_only'):raise HTTPException(403,'Bu ünvan görev ödülü olarak kazanılır.')
    if asset.get('relationship'):raise HTTPException(403,'Bu görünüm ilişki seviyesinde kazanılır.')
    if asset.get("vip"):
        raise HTTPException(status_code=403, detail=f"Bu VIP görünüm mağazadan satın alınamaz; VIP {asset.get('vip_level', 1)} seviyesinde açılır")
    if asset.get('free'):
        return {'ok': True, 'spent': 0, 'asset_key': key, 'cosmetic_type': kind, 'vip': False}
    if kind in PRICES:raise HTTPException(409,'Bu ürün yalnızca süreli kiralanabilir.')
    price = int(asset.get("price", PRICE))

    # Lock the balance row before checking ownership/balance so concurrent purchases
    # cannot spend the same Lidya twice or race the unique cosmetic constraint.
    locked_user=db.scalar(select(User).where(User.id==user.id).with_for_update().execution_options(populate_existing=True))
    if not locked_user:
        raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı")

    exists = db.execute(
        text("SELECT 1 FROM user_cosmetics WHERE user_id=:uid AND cosmetic_type=:kind AND asset_key=:key"),
        {"uid": user.id, "kind": kind, "key": key},
    ).first()
    if exists:
        raise HTTPException(status_code=409, detail="Bu görünüm zaten satın alınmış")
    from .vip_privileges import coupon_price
    original_price=price
    price=coupon_price(db,user.id,price)
    if int(locked_user.lidya or 0) < price:
        raise HTTPException(status_code=400, detail="Yeterli Lidya yok")

    coupon_price(db,user.id,original_price,consume=True)
    locked_user.lidya-=price
    db.add(UserCosmetic(user_id=user.id,cosmetic_type=kind,asset_key=key))
    from .vip_spending import record_spend
    vip=record_spend(db,user.id,price,"cosmetic",key)
    db.commit()
    return {"ok": True, "spent": price, "total_spent": vip.total_spent, "level": vip.level, "asset_key": key, "cosmetic_type": kind, "vip": False}


@router.post("/me/cosmetics/apply")
def apply_cosmetic(payload: CosmeticApply, user=Depends(current_cosmetic_user), db: Session = Depends(get_db)):
    kind = payload.cosmetic_type
    key = payload.asset_key
    if kind in ('avatar','frame'):
        from .dealer_routes import require_role_cosmetics_unlocked
        require_role_cosmetics_unlocked(db, user.id)
        staff_identity.require_editable(user)
    try:asset=find_asset(key,kind)
    except ValueError:raise HTTPException(422,'Geçersiz görünüm anahtarı.')
    if not asset:
        raise HTTPException(status_code=404, detail="Görünüm bulunamadı")

    if asset.get('gender') not in (None, entry_style(user)):
        raise HTTPException(403, 'Bu görünüm profilinin cinsiyetine uygun değil.')
    if asset.get("vip"):
        required = int(asset.get("vip_level") or 1)
        current = vip_level(db, user.id)
        if current < required:
            raise HTTPException(status_code=403, detail=f"VIP {required} seviyesi gerekli")
    elif not asset.get("free"):
        owned = db.execute(
            text("SELECT 1 FROM user_cosmetics WHERE user_id=:uid AND cosmetic_type=:kind AND asset_key=:key"),
            {"uid": user.id, "kind": kind, "key": key},
        ).first()
        if not owned and not lease_active(get_lease(db,user.id,kind,key)):
            raise HTTPException(status_code=403, detail="Önce bu görünümü kiralamalısınız")

    if asset.get('relationship'):
        from .relationship_rewards import house_for, items
        house=house_for(db,user.id)
        if not house or not any(r['asset_key']==key and r['level']<=house.level for r in items(user.gender)):
            raise HTTPException(403,'Aktif ilişki ödülü gerekli.')
    if kind=='entrance':return equip_vip_entrance({'asset_key':key},user,db)
    column={'avatar':'avatar_asset','frame':'frame_asset','bubble':'bubble_asset','title':'title_asset','profile':'profile_asset'}.get(kind)
    if not column:
        raise HTTPException(status_code=400, detail="Geçersiz görünüm türü")

    setattr(user,column,key)
    db.commit()
    return {"ok": True, "cosmetic_type": kind, "asset_key": key, "vip": bool(asset.get("vip")), "vip_level": asset.get("vip_level")}


@router.get("/wallpapers")
def list_wallpapers():
    return {"items": wallpaper_catalog()}


@router.get("/me/wallpaper")
def current_wallpaper(user=Depends(current_cosmetic_user)):
    return {"asset_key": user.wallpaper_asset}


@router.post("/me/wallpaper/purchase")
def purchase_wallpaper(payload: dict, user=Depends(current_cosmetic_user), db: Session = Depends(get_db)):
    key = str(payload.get("asset_key") or "").strip()
    item = find_wallpaper(key)
    if not item:
        raise HTTPException(status_code=404, detail="Duvar kağıdı bulunamadı")
    if item.get('room_only'):raise HTTPException(403,'Bu duvar kâğıdı oda içinden süreli kiralanır.')
    if item['tier']=='relationship':raise HTTPException(403,'Bu duvar kağıdı ilişki seviyesinde kazanılır.')
    if item["tier"] == "vip":
        raise HTTPException(status_code=403, detail=f"Bu duvar kağıdı VIP {item['vip_level']} seviyesinde açılır")
    price = int(item["price"])
    locked = db.execute(text("SELECT lidya FROM users WHERE id=:uid FOR UPDATE"), {"uid": user.id}).first()
    if not locked or int(locked[0]) < price:
        raise HTTPException(status_code=400, detail="Yeterli Lidya yok")
    owned = db.execute(text("SELECT 1 FROM user_cosmetics WHERE user_id=:uid AND cosmetic_type='wallpaper' AND asset_key=:key"), {"uid": user.id, "key": key}).first()
    if owned:
        raise HTTPException(status_code=409, detail="Bu duvar kağıdı zaten satın alınmış")
    db.execute(text("UPDATE users SET lidya=lidya-:price WHERE id=:uid"), {"price": price, "uid": user.id})
    db.execute(text("INSERT INTO user_cosmetics (user_id, cosmetic_type, asset_key) VALUES (:uid,'wallpaper',:key)"), {"uid": user.id, "key": key})
    db.commit()
    return {"ok": True, "asset_key": key, "spent": price}


@router.post("/me/vip/claims/wallpaper")
def claim_vip_wallpaper(user=Depends(current_cosmetic_user), db: Session = Depends(get_db)):
    db.execute(text("SELECT id FROM users WHERE id=:uid FOR UPDATE"), {"uid": user.id}).first()
    current = vip_level(db, user.id)
    if current < 10:
        raise HTTPException(status_code=403, detail="VIP 10 seviyesi gerekli")
    vip = db.get(VipStatus, user.id)
    if not vip:
        vip = VipStatus(user_id=user.id, level=current, total_spent=0)
        db.add(vip)
        db.flush()
    key = f"vip_wallpaper_{entry_style(user)}_10"
    already_claimed = bool(vip.wallpaper_claimed)
    owned = db.execute(text("SELECT 1 FROM user_cosmetics WHERE user_id=:uid AND cosmetic_type='wallpaper' AND asset_key=:key"), {"uid": user.id, "key": key}).first()
    if not owned:
        db.execute(text("INSERT INTO user_cosmetics (user_id, cosmetic_type, asset_key) VALUES (:uid,'wallpaper',:key)"), {"uid": user.id, "key": key})
    vip.wallpaper_claimed = True
    db.commit()
    return {"ok": True, "claimed": True, "asset_key": key, "vip_level": current, "already_claimed": already_claimed}


@router.post("/me/wallpaper/apply")
def apply_wallpaper(payload: dict, user=Depends(current_cosmetic_user), db: Session = Depends(get_db)):
    key = str(payload.get("asset_key") or "").strip()
    item = find_wallpaper(key)
    if not item:
        raise HTTPException(status_code=404, detail="Duvar kağıdı bulunamadı")
    if item.get('room_only'):raise HTTPException(403,'Bu duvar kâğıdı ilgili odada kullanılır.')
    if item['tier']=='relationship':
        from .relationship_rewards import selected
        if selected(db,user.id,'wallpaper')!=item['asset']:raise HTTPException(403,'Aktif ilişki duvar kağıdı gerekli.')
    if item.get("gender") not in (None, entry_style(user)):
        raise HTTPException(403, "Bu duvar kağıdı profilinin cinsiyetine uygun değil.")
    if item["tier"] == "vip":
        current = vip_level(db, user.id)
        required = int(item["vip_level"])
        if current < required:
            raise HTTPException(status_code=403, detail=f"VIP {required} seviyesi gerekli")
    elif not item.get("free"):
        owned = db.execute(text("SELECT 1 FROM user_cosmetics WHERE user_id=:uid AND cosmetic_type='wallpaper' AND asset_key=:key"), {"uid": user.id, "key": item["asset"] if item["tier"]=="relationship" else key}).first()
        if not owned:
            raise HTTPException(status_code=403, detail="Önce bu duvar kağıdını satın almalısınız")
    db.execute(text("UPDATE users SET wallpaper_asset=:key WHERE id=:uid"), {"key": key, "uid": user.id})
    db.commit()
    return {"ok": True, "asset_key": key, "tier": item["tier"], "vip_level": item["vip_level"]}

@router.post('/me/cosmetics/reset')
def reset_cosmetic(payload:dict,user=Depends(current_cosmetic_user),db:Session=Depends(get_db)):
    kind=payload.get('cosmetic_type')
    if kind not in ('bubble','title','profile'):raise HTTPException(422,'Geçersiz görünüm türü.')
    user=db.scalar(select(User).where(User.id==user.id).with_for_update().execution_options(populate_existing=True))
    setattr(user,kind+'_asset',None);db.commit()
    return {'ok':True,'cosmetic_type':kind}
