"""Shared paid-winnings view for the thirteen non-room custom games."""
from fastapi import HTTPException
from sqlalchemy import select,func
from .models import User
from .staff_identity import STAFF, ROLES
from .platform_models import GameRound,GameBet
from .wheel_rules import period_bounds
CUSTOM_GAMES=frozenset(('dede','seker','balikci','prenses','dogparty','candy','kovboy','bastet','altin','kure','firavun','aztek','ares'))
def leaderboard(db,user,game,period='hour'):
    if game not in CUSTOM_GAMES:raise HTTPException(404,'Oyun bulunamadı')
    start,end=period_bounds(period)
    scores=(select(GameBet.user_id,func.sum(GameBet.payout).label('winnings')).join(GameRound,GameRound.id==GameBet.round_id).where(GameRound.game_type==game,GameRound.status=='finished',GameBet.payout>0,GameRound.ends_at>=start,GameRound.ends_at<end).group_by(GameBet.user_id).subquery())
    rows=db.execute(select(User,scores.c.winnings).join(scores,scores.c.user_id==User.id).where(User.is_active.is_(True), ~select(STAFF.c.user_id).where(STAFF.c.user_id == User.id, STAFF.c.role.in_(ROLES)).correlate(User).exists()).order_by(scores.c.winnings.desc(),User.public_id.asc()).limit(50)).all()
    mine=db.scalar(select(scores.c.winnings).where(scores.c.user_id==user.id)) or 0
    return dict(game=game,period=period,timezone='Europe/Istanbul',metric='paid_winnings',limit=50,starts_at=start,ends_at=end,my_winnings=int(mine),items=[dict(rank=i+1,user_id=u.id,public_id=u.public_id,nickname=u.nickname,avatar=u.avatar,avatar_asset=u.avatar_asset,frame_asset=_welcome_key(db, u, "frame"),winnings=int(amount)) for i,(u,amount) in enumerate(rows)])


def _welcome_key(db, user, kind):
    from .welcome_appearance import public_key
    return public_key(db, user, kind)
