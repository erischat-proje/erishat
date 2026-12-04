import unittest
from unittest.mock import patch
from app.room_rain_allocation import allocate_coin_rain, reward_weights, PACKAGES


class RoomRainAllocationTest(unittest.TestCase):
    def test_all_packages_and_counts(self):
        for amount in sorted(PACKAGES):
            for n in range(1, 16):
                ids = [str(i) for i in range(n)]
                with self.subTest(amount=amount, n=n):
                    result = allocate_coin_rain(amount, ids)
                    self.assertEqual(set(result), set(ids))
                    self.assertEqual(sum(result.values()), amount)
                    self.assertTrue(all(type(v) is int and v > 0 for v in result.values()))
                    if n > 1:
                        self.assertEqual(len(set(result.values())), n)

    def test_approved_examples(self):
        self.assertEqual(reward_weights(15), (25,22,20,18,16,15,14,13,12,10,9,8,7,6,5))
        result = allocate_coin_rain(480, [str(i) for i in range(5)])
        self.assertEqual(sorted(result.values(), reverse=True), [144,120,96,72,48])
        result = allocate_coin_rain(480, [str(i) for i in range(15)])
        self.assertEqual(sorted(result.values(), reverse=True), [60,53,48,43,38,36,34,31,29,24,22,19,17,14,12])

    def test_duplicate_clicks_and_single_user(self):
        self.assertEqual(allocate_coin_rain(480, ['u','u','u']), {'u':480})
        self.assertEqual(allocate_coin_rain(480, []), {})

    def test_random_assignment_not_input_order(self):
        with patch('app.room_rain_allocation._RNG.shuffle', side_effect=lambda users: users.reverse()):
            self.assertEqual(allocate_coin_rain(480, ['a','b']), {'b':288,'a':192})

    def test_invalid_input_and_more_than_15(self):
        for amount in (True, 0, 479, 480.0, '480'):
            with self.assertRaises(ValueError):
                allocate_coin_rain(amount, ['u'])
        for ids in ([None], [''], [' u'], [str(i) for i in range(16)]):
            with self.assertRaises(ValueError):
                allocate_coin_rain(480, ids)
