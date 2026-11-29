from datetime import date, datetime, timedelta, timezone
import unittest
from backend.app.welcome_wheel_rotation import Rotation, resolve, local_week, PAIRS

START = date(2026, 11, 30)
# Monday 00:00 Istanbul = Sunday 21:00 UTC
ZERO = datetime(2026, 11, 29, 21, tzinfo=timezone.utc)

class TestRotation(unittest.TestCase):
    def test_default_off(self):
        self.assertEqual(resolve(Rotation(), ZERO)['selected'], {'male': None, 'female': None})
    def test_before_start(self):
        self.assertIsNone(resolve(Rotation('auto', START), ZERO-timedelta(microseconds=1))['selected']['male'])
    def test_week_boundaries(self):
        cfg = Rotation('auto', START)
        for i in range(16):
            with self.subTest(week=i):
                t = ZERO + timedelta(weeks=i)
                for x in (t, t+timedelta(days=7)-timedelta(microseconds=1)):
                    self.assertEqual(tuple(resolve(cfg,x)['selected'].values()), PAIRS[i%5])
    def test_restart_deterministic(self):
        t = ZERO + timedelta(weeks=9, days=2)
        self.assertEqual(resolve(Rotation('auto', START), t), resolve(Rotation('auto', START), t))
    def test_custom_order(self):
        cfg = Rotation('auto', START, (4,3,2,1,0))
        self.assertEqual(tuple(resolve(cfg,ZERO)['selected'].values()), PAIRS[4])
    def test_manual_independent(self):
        cfg = Rotation('manual', manual_male='male_gold')
        self.assertEqual(resolve(cfg,ZERO)['selected'], {'male':'male_gold','female':None})
    def test_manual_both(self):
        cfg = Rotation('manual', manual_male='male_gold', manual_female='female_bronze')
        self.assertEqual(resolve(cfg,ZERO)['selected']['female'],'female_bronze')
    def test_off_overrides_manual(self):
        self.assertIsNone(resolve(Rotation('off',manual_male='male_gold'),ZERO)['selected']['male'])
    def test_invalid_gender(self):
        with self.assertRaises(ValueError): Rotation('manual',manual_male='female_gold')
    def test_invalid_order(self):
        with self.assertRaises(ValueError): Rotation('auto',START,(0,0,1,2,3))
    def test_invalid_anchor(self):
        with self.assertRaises(ValueError): Rotation('auto',date(2026,12,1))
    def test_missing_anchor(self):
        with self.assertRaises(ValueError): Rotation('auto')
    def test_invalid_mode(self):
        with self.assertRaises(ValueError): Rotation('invalid')
    def test_naive_time_rejected(self):
        with self.assertRaises(ValueError): local_week(datetime(2026,11,30))
    def test_week_id_rollover_year(self):
        self.assertEqual(resolve(Rotation('auto',START), ZERO+timedelta(weeks=5))['week_id'],'2027-01-04')
    def test_utc_boundary(self):
        value=resolve(Rotation('auto',START),ZERO)
        self.assertEqual(value['starts_at'],'2026-11-29T21:00:00+00:00')
        self.assertEqual(value['ends_at'],'2026-12-06T21:00:00+00:00')

if __name__ == '__main__': unittest.main()
