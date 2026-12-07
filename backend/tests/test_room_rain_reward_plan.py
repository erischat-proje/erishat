import unittest
from collections import Counter

from app.room_rain_reward_plan import (
    normalize_chest,
    plan_chest,
    plan_coin,
    select_winners,
)


CATALOG = {
    "rose": 10,
    "copper-3": 1200,
}

LINES = [
    {
        "kind": "coin",
        "price": 100,
        "quantity": 10,
    },
    {
        "kind": "gift",
        "gift_key": "rose",
        "quantity": 5,
    },
    {
        "kind": "gift",
        "gift_key": "copper-3",
        "quantity": 3,
    },
]


class RainRewardPlanTest(unittest.TestCase):

    def test_server_catalog_prices(self):
        chest = normalize_chest(
            LINES, CATALOG
        )

        self.assertEqual(chest["units"], 18)
        self.assertEqual(chest["total"], 4650)

    def test_duplicate_items_merge(self):
        chest = normalize_chest(
            [LINES[1], LINES[1]],
            CATALOG,
        )

        self.assertEqual(len(chest["items"]), 1)
        self.assertEqual(
            chest["items"][0]["quantity"], 10
        )

    def test_reject_client_gift_price(self):
        with self.assertRaises(ValueError):
            normalize_chest([
                {
                    "kind": "gift",
                    "gift_key": "rose",
                    "quantity": 5,
                    "price": 1,
                }
            ], CATALOG)

    def test_unknown_gift(self):
        with self.assertRaises(ValueError):
            normalize_chest([
                {
                    "kind": "gift",
                    "gift_key": "fake",
                    "quantity": 1,
                }
            ], CATALOG)

    def test_invalid_quantity(self):
        for quantity in (
            True, 0, -1, 1001, 1.5, "2"
        ):
            with self.assertRaises(ValueError):
                normalize_chest([
                    {
                        "kind": "coin",
                        "price": 100,
                        "quantity": quantity,
                    }
                ], CATALOG)

    def test_total_quantity_limit(self):
        line = {
            "kind": "coin",
            "price": 100,
            "quantity": 600,
        }

        with self.assertRaises(ValueError):
            normalize_chest(
                [line, line], CATALOG
            )

    def test_complete_chest_allocation(self):
        users = [
            "user-" + str(i)
            for i in range(100)
        ]

        for _ in range(50):
            result = plan_chest(
                LINES, CATALOG, users
            )

            self.assertEqual(
                len(result["awards"]), 15
            )

            self.assertTrue(
                set(result["awards"]) <= set(users)
            )

            totals = Counter()
            total_value = 0

            for rewards in result["awards"].values():
                self.assertTrue(rewards)

                for reward in rewards:
                    totals[reward["key"]] += (
                        reward["quantity"]
                    )

                    total_value += (
                        reward["price"]
                        * reward["quantity"]
                    )

            self.assertEqual(totals, {
                "lidya": 10,
                "rose": 5,
                "copper-3": 3,
            })

            self.assertEqual(total_value, 4650)

    def test_single_participant(self):
        result = plan_chest(
            LINES, CATALOG, ["u", "u"]
        )

        self.assertEqual(
            set(result["awards"]), {"u"}
        )

        self.assertEqual(
            sum(
                item["quantity"]
                for item in result["awards"]["u"]
            ),
            18,
        )

    def test_no_participants(self):
        result = plan_chest(
            LINES, CATALOG, []
        )

        self.assertEqual(result["awards"], {})
        self.assertEqual(result["total"], 4650)

    def test_fewer_rewards_than_users(self):
        result = plan_chest(
            [{
                "kind": "gift",
                "gift_key": "rose",
                "quantity": 2,
            }],
            CATALOG,
            ["a", "b", "c", "d"],
        )

        self.assertEqual(
            len(result["awards"]), 2
        )

    def test_duplicate_participants(self):
        self.assertEqual(
            select_winners(["u"] * 50),
            ["u"],
        )

    def test_coin_packages(self):
        users = [
            "user-" + str(i)
            for i in range(100)
        ]

        for pool in (480, 960, 4800, 9600):
            result = plan_coin(pool, users)

            self.assertEqual(len(result), 15)
            self.assertEqual(
                sum(result.values()), pool
            )

            self.assertTrue(
                all(v > 0 for v in result.values())
            )

    def test_invalid_roster(self):
        for roster in (
            "abc", [None], [""], [" u"], [True]
        ):
            with self.assertRaises(ValueError):
                select_winners(roster)


if __name__ == "__main__":
    unittest.main()
