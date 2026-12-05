SHARDS = 8
WORKERS_PER_SHARD = 25
TOTAL_WORKERS = SHARDS * WORKERS_PER_SHARD
TARGET_USERS = 2000

PROFILES = {
    "solo": (2000, 1, 1),
    "duo": (1000, 2, 2),
    "small": (400, 5, 5),
    "normal": (200, 10, 10),
    "crowded": (100, 20, 16),
    "listeners": (100, 20, 4),
    "silent": (100, 20, 0),
}

def build_plan(profile, shards=SHARDS):

    if shards not in (2, 4, 8):
        raise ValueError("Invalid SFU count")

    total_workers = shards * WORKERS_PER_SHARD
    target_users = shards * 250

    _, users, speakers = PROFILES[profile]

    rooms, remainder = divmod(target_users, users)

    if remainder:
        raise ValueError("Invalid profile distribution")

    base, remainder = divmod(
        rooms, total_workers
    )

    jobs = []

    for rank in range(total_workers):

        count = base + int(rank < remainder)

        if not count:
            continue

        if count * users > 20:
            raise ValueError("Worker capacity exceeded")

        jobs.append({
            "rank": rank,
            "shard": rank % shards,
            "rooms": count,
            "users_per_room": users,
            "speakers_per_room": speakers,
            "users": count * users,
            "speakers": count * speakers,
            "streams": count * speakers * (users - 1),
        })

    assert sum(j["rooms"] for j in jobs) == rooms

    assert sum(j["users"] for j in jobs) == target_users

    assert sum(j["streams"] for j in jobs) == (
        rooms * speakers * (users - 1)
    )

    return jobs


if __name__ == "__main__":

    for profile in PROFILES:

        jobs = build_plan(profile)

        totals = []

        for shard in range(SHARDS):

            assigned = [
                j for j in jobs
                if j["shard"] == shard
            ]

            assert len(assigned) <= WORKERS_PER_SHARD

            totals.append(
                sum(j["users"] for j in assigned)
            )

        assert max(totals) - min(totals) <= 20

        print(
            "PASS:", profile,
            "users", sum(j["users"] for j in jobs),
            "rooms", sum(j["rooms"] for j in jobs),
            "streams", sum(j["streams"] for j in jobs),
            "workers", len(jobs),
            "shard_users", totals
        )
