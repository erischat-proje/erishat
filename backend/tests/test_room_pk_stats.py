from datetime import datetime, timedelta, timezone
from sqlalchemy import select, update
import test_room_pk_credit as base
from app import room_pk_service as pk, room_pk_stats as stats
from app.room_pk_models import RoomPKBattle


class RoomPKStatsTests(base.RoomPKCreditTests):
    def finish(self):
        self.clock.return_value = self.t + timedelta(seconds=93)
        return pk.settle_room(self.db, 'r')

    def test_period_boundaries(self):
        now = datetime(2026, 12, 8, 12, 34, tzinfo=timezone.utc)
        self.assertEqual(stats.period_start(now, 'hourly'), now.replace(minute=0))
        self.assertEqual(stats.period_start(now, 'daily'), datetime(2026,12,7,21,tzinfo=timezone.utc))
        self.assertEqual(stats.period_start(now, 'weekly'), datetime(2026,12,6,21,tzinfo=timezone.utc))
        self.assertEqual(stats.period_start(now, 'monthly'), datetime(2026,11,30,21,tzinfo=timezone.utc))
        with self.assertRaises(ValueError): stats.period_start(now, 'yearly')

    def test_rankings_and_scope(self):
        self.gift(1, sender='c', price=50)
        self.gift(2, sender='a', recipient='b', price=20)
        self.assertEqual(stats.room_rankings(self.db,'r','daily',self.clock.return_value)['players'], [])
        self.finish()
        now = self.clock.return_value
        data = stats.room_rankings(self.db,'r','daily',now)
        self.assertEqual([(x['user_id'],x['points_exact'],x['wins']) for x in data['players']], [('a','50',1),('b','20',0)])
        self.assertEqual([(x['user_id'],x['points_exact']) for x in data['supporters']], [('c','50'),('a','20')])
        self.assertEqual(stats.room_rankings(self.db,'other','daily',now)['players'], [])
        self.assertEqual(stats.room_rankings(self.db,'r','hourly',now+timedelta(hours=1))['players'], [])
        eligible = select(pk.members.c.user_id).where(pk.members.c.user_id == 'b')
        data = stats.room_rankings(self.db,'r','daily',now,eligible)
        self.assertEqual([x['user_id'] for x in data['players']], ['b'])
        self.assertEqual(data['supporters'], [])

    def test_personal_stats_and_private_history(self):
        self.gift(1, price=100)
        self.gift(2, recipient='b', price=20)
        self.finish()
        now = self.clock.return_value
        a = stats.personal_stats(self.db,'a',now)
        b = stats.personal_stats(self.db,'b',now)
        self.assertEqual((a['total'],a['win'],a['loss'],a['win_rate_bp'],a['points_exact']), (1,1,0,10000,'100'))
        self.assertEqual((b['total'],b['win'],b['loss'],b['win_rate_bp'],b['points_exact']), (1,0,1,0,'20'))
        self.assertEqual(a['history'][0]['rival_points_exact'],'20')
        self.assertNotIn('room_id',a['history'][0])
        self.assertNotIn('rival_id',a['history'][0])
        self.assertEqual(stats.personal_stats(self.db,'c',now)['total'],0)
        self.assertEqual(stats.personal_stats(self.db,'a',now,1)['history'],[])
        with self.assertRaises(ValueError): stats.personal_stats(self.db,'a',now,-1)

    def test_no_contest_excluded_from_rank_and_rate(self):
        self.finish()
        now = self.clock.return_value
        a = stats.personal_stats(self.db,'a',now)
        self.assertEqual((a['total'],a['no_contest'],a['win_rate_bp']), (1,1,0))
        self.assertEqual(stats.room_rankings(self.db,'r','daily',now)['players'], [])
