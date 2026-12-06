SHARDS = 8
WORKERS_PER_SHARD = 25
TOTAL_WORKERS = SHARDS * WORKERS_PER_SHARD
TARGET_USERS = 2000

COHORT_WORKERS = 64
COHORT_SLOT_SECONDS = 0.6
COHORT_START_LEAD = 20
COHORT_JOIN_LIMIT = 760
COHORT_PUBLISH_OFFSET = 780
COHORT_PUBLISH_LIMIT = 1540
COHORT_WARMUP = 2700
COHORT_CLEANUP_QUEUE_LIMIT = 900
COHORT_CLEANUP_GRACE = 1020
COHORT_PREP_CLEANUP_RESERVE = 480
COHORT_SUBSCRIPTION_WAVE = 15
COHORT_SUBSCRIPTION_BATCH = 2
COHORT_SUBSCRIPTION_RETRY = 30


def cohort_subscription_offset(rank):
    if not 0 <= rank < COHORT_WORKERS:
        raise ValueError("Invalid subscription rank")

    return (
        rank // 4 * COHORT_SUBSCRIPTION_WAVE
        + rank % 4 * 0.5
    )


def cohort_slot(rank, index):

    if (
        type(rank) is not int
        or type(index) is not int
        or not 0 <= rank < COHORT_WORKERS
        or not 0 <= index < 20
    ):
        raise ValueError("Invalid cohort slot")

    return (
        index * COHORT_WORKERS + rank
    ) * COHORT_SLOT_SECONDS


def cohort_delay(epoch, rank, index, now):

    due = epoch + cohort_slot(rank, index)

    if now > due + 6:
        raise RuntimeError("COHORT_SLOT_MISSED")

    return max(0.0, due - now)


PROFILES = {
    "solo": (2000, 1, 1),
    "duo": (1000, 2, 2),
    "small": (400, 5, 5),
    "normal": (200, 10, 10),
    "crowded": (100, 20, 16),
    "listeners": (100, 20, 4),
    "silent": (100, 20, 0),
}

def distributed_plan(
    rooms, users, speakers, shards,
    workers=WORKERS_PER_SHARD
):

    jobs = []

    # Four-SFU, 1000-user configuration.
    # D has a larger existing CPU allocation.
    if (
        shards == 4
        and rooms == 50
        and users == 20
        and workers == 16
    ):
        counts = (13, 12, 12, 13)
        assignments = []
        first = 0

        for count in counts:
            assignments.append(
                range(first, first + count)
            )
            first += count

        assert first == rooms

    else:
        assignments = [
            range(shard, rooms, shards)
            for shard in range(shards)
        ]

    for shard in range(shards):

        members = [
            [room, member]
            for room in assignments[shard]
            for member in range(users)
        ]

        base, extra = divmod(
            len(members), workers
        )

        offset = 0

        for slot in range(workers):

            count = base + int(slot < extra)

            assigned = members[offset:offset + count]
            offset += count

            assert 0 < count <= 20

            published = sum(
                member < speakers
                for _, member in assigned
            )

            jobs.append({
                "rank": slot * shards + shard,
                "shard": shard,
                "rooms": sum(
                    member == 0
                    for _, member in assigned
                ),
                "users_per_room": users,
                "speakers_per_room": speakers,
                "users": count,
                "speakers": published,
                "streams": count * speakers - published,
                "members": assigned,
            })

        assert offset == len(members)

    assert sum(j["rooms"] for j in jobs) == rooms
    assert sum(j["users"] for j in jobs) == rooms * users

    assert sum(j["speakers"] for j in jobs) == (
        rooms * speakers
    )

    assert sum(j["streams"] for j in jobs) == (
        rooms * speakers * (users - 1)
    )

    return sorted(jobs, key=lambda j: j["rank"])


def build_plan(
    profile, shards=SHARDS,
    target_users=None,
    workers=WORKERS_PER_SHARD
):

    if shards not in (2, 4, 8):
        raise ValueError("Invalid SFU count")

    if target_users is None:
        target_users = shards * 250

    if not (
        1 <= workers <= 25
        and 100 <= target_users <= shards * 250
    ):
        raise ValueError("Invalid capacity limits")

    total_workers = shards * workers

    _, users, speakers = PROFILES[profile]

    rooms, remainder = divmod(target_users, users)

    if remainder:
        raise ValueError("Invalid profile distribution")

    if users == 20:
        return distributed_plan(
            rooms, users, speakers, shards, workers
        )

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
