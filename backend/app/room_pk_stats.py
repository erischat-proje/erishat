"""Read-only PK statistics, derived exclusively from settled battles."""
from datetime import timedelta
from zoneinfo import ZoneInfo
from sqlalchemy import select, case, func, union_all
from .room_pk_models import RoomPKBattle as B, RoomPKCredit as C
from .room_pk_policy import utc

PERIODS = ('hourly', 'daily', 'weekly', 'monthly')
ISTANBUL = ZoneInfo('Europe/Istanbul')


def period_start(now, period):
    local = utc(now).astimezone(ISTANBUL)
    hour = local.replace(minute=0, second=0, microsecond=0)
    day = hour.replace(hour=0)
    if period == 'hourly':
        start = hour
    elif period == 'daily':
        start = day
    elif period == 'weekly':
        start = day - timedelta(days=day.weekday())
    elif period == 'monthly':
        start = day.replace(day=1)
    else:
        raise ValueError('invalid_pk_period')
    return utc(start)


def room_rankings(db, room_id, period, now, eligible=None):
    start = period_start(now, period)
    scope = (B.room_id == room_id, B.status == 'finished', B.result != 'no_contest',
             B.ends_at >= start, B.ends_at <= utc(now))
    sides = union_all(*[
        select(uid.label('uid'), points.label('points'),
               case((B.result == side, 1), else_=0).label('wins'))
        .where(*scope)
        for side, uid, points in [('left', B.left_id, B.left_score), ('right', B.right_id, B.right_score)]
    ]).subquery()
    points = func.sum(sides.c.points)
    wins = func.sum(sides.c.wins)
    players = select(sides.c.uid, points.label('points'), wins.label('wins'), func.count().label('battles'))
    support_points = func.sum(C.points)
    supporters = select(C.sender_id, support_points.label('points')).join(B, B.id == C.battle_id).where(*scope)
    if eligible is not None:
        players = players.where(sides.c.uid.in_(eligible))
        supporters = supporters.where(C.sender_id.in_(eligible))
    players = players.group_by(sides.c.uid).order_by(points.desc(), wins.desc(), sides.c.uid.asc()).limit(50)
    supporters = supporters.group_by(C.sender_id).order_by(support_points.desc(), C.sender_id.asc()).limit(50)
    return {'period': period, 'from': start.isoformat(),
            'players': [{'user_id': uid, 'points_exact': str(int(p)), 'wins': int(w), 'battles': n}
                        for uid, p, w, n in db.execute(players)],
            'supporters': [{'user_id': uid, 'points_exact': str(int(p))}
                           for uid, p in db.execute(supporters)]}


def personal_stats(db, uid, now, offset=0):
    if type(offset) is not int or not 0 <= offset <= 10000:
        raise ValueError('invalid_pk_offset')
    left = B.left_id == uid
    scope = (B.status == 'finished', B.ends_at <= utc(now), (left | (B.right_id == uid)))
    own = case((left, B.left_score), else_=B.right_score)
    rival = case((left, B.right_score), else_=B.left_score)
    result = case((B.result == 'no_contest', 'no_contest'), (B.result == 'draw', 'draw'),
                  ((left & (B.result == 'left')) | ((B.right_id == uid) & (B.result == 'right')), 'win'), else_='loss')
    counts = {'win': 0, 'loss': 0, 'draw': 0, 'no_contest': 0}
    points = 0
    for kind, n, p in db.execute(select(result, func.count(), func.sum(own)).where(*scope).group_by(result)):
        counts[kind] = n
        points += int(p)
    played = counts['win'] + counts['loss'] + counts['draw']
    rows = db.execute(select(B.id, B.ends_at, B.duration_seconds, own, rival, result)
                      .where(*scope).order_by(B.ends_at.desc(), B.id.desc()).offset(offset).limit(21)).all()
    return {'total': sum(counts.values()), **counts, 'points_exact': str(points),
            'win_rate_bp': counts['win'] * 10000 // played if played else 0,
            'history': [{'id': i, 'ended_at': utc(at).isoformat(), 'duration_seconds': duration,
                         'points_exact': str(p), 'rival_points_exact': str(q), 'result': kind}
                        for i, at, duration, p, q, kind in rows[:20]],
            'next_offset': offset + 20 if len(rows) > 20 and offset + 20 <= 10000 else None}
