import unittest

from collections import Counter

from capacity import (
    PROFILES,
    build_plan,
)


SHARDS = 4
USERS = 1000
WORKERS = 16


class ProductionCapacityTests(unittest.TestCase):

    def test_global_cohort_schedule(self):

        from capacity import (
            cohort_slot, cohort_delay,
            COHORT_JOIN_LIMIT,
            COHORT_PUBLISH_OFFSET,
            COHORT_PUBLISH_LIMIT,
            COHORT_WARMUP,
            COHORT_START_LEAD
        )

        for profile in ("crowded", "listeners"):

            jobs = build_plan(profile, 4, 1000, 16)

            slots = [
                cohort_slot(job["rank"], index)
                for job in jobs
                for index in range(job["users"])
            ]

            self.assertEqual(len(slots), 1000)
            self.assertEqual(len(set(slots)), 1000)

            ordered = sorted(slots)

            self.assertTrue(
                all(
                    b - a >= 0.599
                    for a, b in zip(
                        ordered, ordered[1:]
                    )
                )
            )

            self.assertLess(
                max(slots) + 45,
                COHORT_JOIN_LIMIT
            )

            self.assertGreater(
                COHORT_PUBLISH_OFFSET,
                COHORT_JOIN_LIMIT
            )

            self.assertLess(
                COHORT_PUBLISH_OFFSET
                + max(slots) + 60,
                COHORT_PUBLISH_LIMIT
            )

            self.assertLess(
                COHORT_START_LEAD
                + COHORT_PUBLISH_LIMIT + 100,
                COHORT_WARMUP
            )

        self.assertEqual(
            cohort_delay(100, 0, 0, 90),
            10
        )

        with self.assertRaises(RuntimeError):
            cohort_delay(100, 0, 0, 107)

        with self.assertRaises(ValueError):
            cohort_slot(64, 0)

        print("PASS: 1000 unique global slots")
        print("PASS: No missed-slot catch-up burst")
        print("PASS: Independent publication schedule")



    def test_subscription_waves_v641028(self):

        from capacity import (
            cohort_subscription_offset,
            COHORT_SUBSCRIPTION_BATCH,
            COHORT_SUBSCRIPTION_RETRY,
            COHORT_PUBLISH_LIMIT,
            COHORT_WARMUP
        )

        offsets = [
            cohort_subscription_offset(rank)
            for rank in range(64)
        ]

        self.assertEqual(len(set(offsets)), 64)
        self.assertEqual(offsets[0], 0)
        self.assertEqual(offsets[-1], 226.5)

        for shard in range(4):

            times = offsets[shard::4]

            self.assertEqual(len(times), 16)

            self.assertTrue(all(
                b - a >= 15
                for a, b in zip(times, times[1:])
            ))

        self.assertEqual(COHORT_SUBSCRIPTION_BATCH, 2)
        self.assertEqual(COHORT_SUBSCRIPTION_RETRY, 30)

        self.assertLess(
            COHORT_PUBLISH_LIMIT + max(offsets) + 300,
            COHORT_WARMUP
        )

        with self.assertRaises(ValueError):
            cohort_subscription_offset(64)

        print("PASS: 16 subscription waves per shard")
        print("PASS: Subscription preparation budget")
        print("PASS: Bounded retry configuration")


    def test_worker_startup_schedule_v641030(self):

        from worker import validate_start_epoch
        from capacity import COHORT_WARMUP

        now = 10000

        validate_start_epoch(
            now + COHORT_WARMUP, now, True
        )

        validate_start_epoch(
            now + 1800, now, False
        )

        for start, secure in (
            (now - 11, True),
            (now + COHORT_WARMUP + 6, True),
            (now + 1801, False),
            (float("nan"), True),
            (float("inf"), True)
        ):
            with self.assertRaises(RuntimeError):
                validate_start_epoch(
                    start, now, secure
                )

        print("PASS: Secure 2400-second startup")
        print("PASS: Legacy startup limit preserved")
        print("PASS: Invalid schedules rejected")

    def test_all_profiles(self):

        for profile in PROFILES:

            with self.subTest(profile=profile):

                jobs = build_plan(
                    profile,
                    SHARDS,
                    USERS,
                    WORKERS
                )

                _, room_size, speakers = (
                    PROFILES[profile]
                )

                self.assertEqual(
                    len(jobs),
                    SHARDS * WORKERS
                )

                self.assertEqual(
                    len({
                        j["rank"]
                        for j in jobs
                    }),
                    SHARDS * WORKERS
                )

                self.assertEqual(
                    sum(j["users"] for j in jobs),
                    USERS
                )

                self.assertEqual(
                    sum(j["rooms"] for j in jobs),
                    USERS // room_size
                )

                self.assertEqual(
                    sum(j["speakers"] for j in jobs),
                    USERS // room_size * speakers
                )

                expected_streams = (
                    USERS // room_size
                    * speakers
                    * (room_size - 1)
                )

                self.assertEqual(
                    sum(j["streams"] for j in jobs),
                    expected_streams
                )

                shard_users = Counter()

                shard_workers = Counter()

                for job in jobs:

                    self.assertIn(
                        job["shard"],
                        range(SHARDS)
                    )

                    self.assertTrue(
                        1 <= job["users"] <= 20
                    )

                    shard_users[
                        job["shard"]
                    ] += job["users"]

                    shard_workers[
                        job["shard"]
                    ] += 1

                self.assertEqual(
                    set(shard_users),
                    set(range(SHARDS))
                )

                for shard in range(SHARDS):

                    self.assertEqual(
                        shard_workers[shard],
                        WORKERS
                    )

                    self.assertTrue(
                        240 <= shard_users[shard] <= 260
                    )

                if room_size == 20:

                    members = [
                        tuple(member)
                        for job in jobs
                        for member in job["members"]
                    ]

                    self.assertEqual(
                        len(members),
                        USERS
                    )

                    self.assertEqual(
                        len(set(members)),
                        USERS
                    )

                    self.assertEqual(
                        set(members),
                        {
                            (room, member)
                            for room in range(
                                USERS // room_size
                            )
                            for member in range(
                                room_size
                            )
                        }
                    )

                    for job in jobs:

                        for room, member in (
                            job["members"]
                        ):

                            expected_shard = (
                                0 if room < 13
                                else 1 if room < 25
                                else 2 if room < 37
                                else 3
                            )

                            self.assertEqual(
                                expected_shard,
                                job["shard"]
                            )

                print(
                    "CAPACITY_PLAN_PASS",
                    profile,
                    "users=", USERS,
                    "workers=", len(jobs),
                    "streams=", expected_streams,
                    "shard_users=",
                    dict(sorted(shard_users.items()))
                )

    def test_invalid_capacity(self):

        for profile in PROFILES:

            with self.assertRaises(ValueError):

                build_plan(
                    profile,
                    SHARDS,
                    2000,
                    WORKERS
                )

    def test_no_extra_workers(self):

        jobs = build_plan(
            "crowded",
            SHARDS,
            USERS,
            WORKERS
        )

        self.assertEqual(
            len(jobs), 64
        )

        self.assertEqual(
            sum(j["streams"] for j in jobs),
            15200
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
