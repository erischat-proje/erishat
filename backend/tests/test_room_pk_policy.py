import unittest
from datetime import datetime, timedelta, timezone
from app.room_pk_policy import (
    validate_pair, invite_deadline, battle_window, eligible_event, gift_points, outcome,
)


class RoomPKPolicyTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 8, tzinfo=timezone.utc)

    def test_valid_durations(self):
        for duration in (90, 180):
            validate_pair('a', 'b', ['a','b','c'], duration)
            start, end = battle_window(self.now, duration)
            self.assertEqual(start, self.now + timedelta(seconds=3))
            self.assertEqual(end - start, timedelta(seconds=duration))

    def test_invalid_duration(self):
        for duration in (0, 60, 120, 181, 90.0, '90', True, None):
            with self.subTest(duration=duration), self.assertRaises(ValueError):
                validate_pair('a','b',['a','b'],duration)
            with self.assertRaises(ValueError):
                battle_window(self.now,duration)

    def test_both_seated(self):
        for ids in ([], ['a'], ['b'], ['c','d']):
            with self.assertRaisesRegex(ValueError,'both_must_be_seated'):
                validate_pair('a','b',ids,90)

    def test_distinct_players(self):
        for a,b in (('a','a'), ('','b'), ('a',None)):
            with self.assertRaisesRegex(ValueError,'invalid_pair'):
                validate_pair(a,b,['a','b'],90)

    def test_invite_deadline(self):
        self.assertEqual(invite_deadline(self.now), self.now + timedelta(seconds=30))

    def test_half_open_scoring_window(self):
        start,end = battle_window(self.now,90)
        self.assertFalse(eligible_event(start,end,start-timedelta(microseconds=1)))
        self.assertTrue(eligible_event(start,end,start))
        self.assertTrue(eligible_event(start,end,end-timedelta(microseconds=1)))
        self.assertFalse(eligible_event(start,end,end))

    def test_gift_value_one_to_one(self):
        for value in (1,100,10000,1000000,2**63-1):
            self.assertEqual(gift_points(value),value)
        for value in (0,-1,True,100.0,'100',2**63):
            with self.assertRaises(ValueError):
                gift_points(value)

    def test_results(self):
        for a,b,expected in ((0,0,'no_contest'),(10,10,'draw'),(10,2,'left'),(2,10,'right')):
            self.assertEqual(outcome(a,b),expected)
        for a,b in ((-1,0),(True,0),(0,2**63)):
            with self.assertRaises(ValueError):
                outcome(a,b)

    def test_naive_utc_sqlite(self):
        start,end = battle_window(self.now,180)
        self.assertTrue(eligible_event(start.replace(tzinfo=None),end.replace(tzinfo=None),start))
