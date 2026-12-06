import asyncio
import gc
import faulthandler
import base64
import hashlib
import hmac
import json
import math
import os
import struct
import signal
import time
import uuid
from collections import Counter
from pathlib import Path

from measurement import write_measurement
from secure_client import SecureClient
from capacity import (
    cohort_delay,
    cohort_subscription_offset,
    COHORT_SUBSCRIPTION_BATCH,
    COHORT_SUBSCRIPTION_RETRY,
    COHORT_WARMUP,
    COHORT_JOIN_LIMIT,
    COHORT_PUBLISH_OFFSET,
    COHORT_PUBLISH_LIMIT,
    COHORT_CLEANUP_QUEUE_LIMIT,
    COHORT_CLEANUP_GRACE
)
from urllib.parse import urlsplit

URL = os.getenv(
    "LOAD_SFU_URL",
    "wss://lidyachat-voice-sfu-staging.up.railway.app"
)

def validate_sfu_url(url):
    parsed = urlsplit(url)
    if (
        parsed.scheme != "wss"
        or not parsed.hostname
        or not parsed.hostname.endswith(".up.railway.app")
        or parsed.netloc != parsed.hostname
        or parsed.path not in ("", "/")
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("Invalid staging SFU endpoint")
    return url

ROOMS = int(os.getenv("LOAD_ROOMS", "1"))
USERS = int(os.getenv("LOAD_USERS", "10"))
SPEAKERS = int(os.getenv(
    "LOAD_SPEAKERS", str(USERS)
))

def validate_capacity(rooms, users, speakers):

    if not (
        1 <= rooms <= 20
        and 1 <= users <= 20
        and 0 <= speakers <= min(users, 16)
        and rooms * users <= 20
    ):
        raise ValueError("Invalid room capacity")

    return rooms * speakers * (users - 1)
DURATION = int(os.getenv("LOAD_DURATION", "120"))

INTERVAL = int(
    os.getenv("LOAD_INTERVAL", "10")
)

WORKER = os.getenv(
    "RAILWAY_REPLICA_ID",
    uuid.uuid4().hex
)

def encode(data):
    return base64.urlsafe_b64encode(
        data
    ).rstrip(b"=").decode()

def token(
    room, identity, key, secret,
    can_publish=True
):
    now = int(time.time())

    header = encode(json.dumps({
        "alg": "HS256",
        "typ": "JWT"
    }).encode())

    payload = encode(json.dumps({
        "iss": key,
        "sub": identity,
        "nbf": now - 30,
        "exp": now + 900,
        "video": {
            "room": room,
            "roomJoin": True,
            "canPublish": can_publish,
            "canSubscribe": True,
            "canPublishData": False,
            "canPublishSources": (
                ["microphone"] if can_publish else []
            )
        }
    }).encode())

    body = header + "." + payload

    signature = encode(hmac.new(
        secret.encode(),
        body.encode(),
        hashlib.sha256
    ).digest())

    return body + "." + signature

def atomic_marker(variable):

    filename = os.getenv(variable)

    if not filename:
        return

    path = Path(filename)
    temporary = path.with_suffix(".tmp")

    temporary.write_text("ok")
    temporary.replace(path)


async def close_batches(items, operation, size=5):

    results = []

    for offset in range(0, len(items), size):

        results.extend(await asyncio.gather(*[
            operation(item)
            for item in items[offset:offset + size]
        ], return_exceptions=True))

        await asyncio.sleep(0)

    return results


async def pace_audio(
    capture, should_stop, phase,
    clock=None, sleep=asyncio.sleep
):
    if clock is None:
        clock = asyncio.get_running_loop().time

    deadline = clock() + phase

    while not should_stop():

        await sleep(max(0.0, deadline - clock()))

        if should_stop():
            break

        started = clock()

        await capture()

        deadline = max(
            deadline + 0.020,
            started + 0.010
        )


def cohort_cleanup_delay(rank, now):

    if type(rank) is not int or not 0 <= rank < 64:
        raise ValueError("Invalid cleanup rank")

    if not math.isfinite(now):
        raise ValueError("Invalid cleanup time")

    slot = 0.3
    cycle = 64 * slot
    due = math.floor(now / cycle) * cycle + rank * slot

    if due < now:
        due += cycle

    return max(0.0, due - now)


def stable_rtp_window(before, after, expected):

    if len(before) != expected or len(after) != expected:
        return False

    if before.keys() != after.keys():
        return False

    received = 0
    lost = 0

    for identity, current in after.items():

        previous = before[identity]

        if current[5:] != previous[5:]:
            return False

        elapsed = current[4] - previous[4]
        packets = current[0] - previous[0]
        byte_count = current[1] - previous[1]

        if (
            elapsed <= 0
            or packets <= 0
            or byte_count <= 0
            or not math.isfinite(current[3])
            or current[3] > 100
        ):
            return False

        rate = packets / elapsed

        if not 35 <= rate <= 65:
            return False

        received += packets
        lost += max(0, current[2] - previous[2])

    return (
        expected == 0
        or 100 * lost / max(1, received + lost) <= 1
    )


async def prepare_shared_subscriptions(
    connections, speakers, audio_kind,
    deadline, healthy, observed,
    *, clock=time.time, sleep=asyncio.sleep,
    batch_size=4, retry_after=12,
    identity_for=lambda room, member: f'user-{member}'
):
    expected_keys = {
        (room.name, identity_for(room, member), identity_for(room, speaker))
        for room, member in connections
        for speaker in range(speakers)
        if speaker != member
    }

    stable_since = None
    last_report = -1e9
    requests = {}

    while True:

        now = clock()

        if not healthy():
            raise RuntimeError("SUBSCRIPTION_UNHEALTHY")

        if now >= deadline:
            raise RuntimeError("SUBSCRIPTION_DEADLINE")

        actual = {}
        available = {}

        for room, member in connections:

            for participant in room.remote_participants.values():

                for publication in participant.track_publications.values():

                    if publication.kind != audio_kind:
                        continue

                    key = (
                        room.name,
                        identity_for(room, member),
                        participant.identity
                    )

                    if key not in expected_keys or key in available:
                        raise RuntimeError("UNEXPECTED_AUDIO_TRACK")

                    available[key] = publication

                    track = publication.track

                    if not publication.subscribed or track is None:
                        continue

                    if track.kind != audio_kind:
                        raise RuntimeError("UNEXPECTED_AUDIO_TRACK")

                    actual[key] = track

        observed.clear()
        observed.update(actual)

        for key in list(requests):

            if key in actual or key not in available:
                requests.pop(key, None)

        if set(actual) == expected_keys:

            if stable_since is None:
                stable_since = now

            if now - stable_since >= 2:
                return len(expected_keys)

        else:

            stable_since = None
            pending = []

            for key, publication in available.items():

                if key in actual:
                    continue

                previous = requests.get(key)

                if previous is None or previous[0] != publication.sid:

                    pending.append((
                        -1e9, key, publication, True
                    ))

                elif previous[2] and now - previous[1] >= retry_after:

                    pending.append((
                        previous[1], key, publication, False
                    ))

                elif not previous[2] and now - previous[1] >= 0.5:

                    pending.append((
                        previous[1], key, publication, True
                    ))

            pending.sort(key=lambda item: (item[0], item[1]))

            # Limit signaling bursts.
            for _, key, publication, subscribe in pending[:batch_size]:

                if publication.subscribed and publication.track is not None:
                    continue

                publication.set_subscribed(subscribe)

                requests[key] = (
                    publication.sid,
                    now,
                    subscribe
                )

            if now - last_report >= 15:

                print(
                    "ACTIVE_SUBSCRIPTION_PROGRESS",
                    len(actual),
                    "expected", len(expected_keys),
                    "missing_publications",
                    len(expected_keys - available.keys()),
                    "missing_subscriptions",
                    len(available.keys() - actual.keys()),
                    flush=True
                )

                last_report = now

        await sleep(0.25)


def validate_start_epoch(start, now, secure=False):

    if not math.isfinite(start):
        raise RuntimeError("Invalid start time")

    if start < now - 10:
        raise RuntimeError("Expired load test")

    limit = COHORT_WARMUP + 5 if secure else 1800

    if start > now + limit:
        raise RuntimeError("Invalid start time")


async def main():

    from livekit import rtc

    if os.getenv("RAILWAY_ENVIRONMENT_NAME") != "staging":
        raise RuntimeError("Staging environment required")

    if os.getenv("LOAD_ENABLED") != "true":
        print("LOAD DISABLED")
        return

    validate_sfu_url(URL)
    shared = json.loads(
        os.getenv("LOAD_MEMBERS", "null")
    )

    if shared is not None:

        validate_capacity(1, USERS, SPEAKERS)

        if (
            not isinstance(shared, list)
            or not 1 <= len(shared) <= 20
            or any(
                not isinstance(pair, list)
                or len(pair) != 2
                or type(pair[0]) is not int
                or type(pair[1]) is not int
                or pair[0] < 0
                or not 0 <= pair[1] < USERS
                for pair in shared
            )
        ):
            raise RuntimeError("Invalid shared membership")

        if (
            len(set(map(tuple, shared))) != len(shared)
            or ROOMS != sum(u == 0 for _, u in shared)
        ):
            raise RuntimeError("Invalid shared room ownership")

        members = shared

    else:

        validate_capacity(ROOMS, USERS, SPEAKERS)

        members = [
            [r, u]
            for r in range(ROOMS)
            for u in range(USERS)
        ]

    secure = None

    secure_mode = os.getenv("LOAD_SECURE_MODE", "false")

    if secure_mode not in ("true", "false"):
        raise RuntimeError("Invalid secure mode")

    if secure_mode == "true":

        if shared is None or USERS != 20:
            raise RuntimeError("Secure shared topology required")

        secure = SecureClient(os.environ)

        for number, member in members:
            secure.participant(number, member)

    granted = []
    coordinated_cleanup = False

    def identity_for(room, member):

        if secure:
            return secure.identity(room.name, member)

        return f"user-{member}"

    local_users = len(members)

    local_speakers = sum(
        member < SPEAKERS
        for _, member in members
    )
    if not (
        (
            30 <= DURATION <= 300
            or DURATION == 3600
        )
        and INTERVAL in (5, 10)
        and DURATION % INTERVAL == 0
    ):
        raise ValueError("Invalid measurement schedule")

    key = None
    secret = None

    if secure is None:
        key = os.environ["LIVEKIT_API_KEY"]
        secret = os.environ["LIVEKIT_API_SECRET"]
    run = os.environ["LOAD_RUN_ID"]
    start = float(os.environ["LOAD_START_EPOCH"])

    validate_start_epoch(
        start, time.time(), secure is not None
    )

    prefix = "lidya-v5-" + hashlib.sha256(
        (
            os.environ["LOAD_SHARED_ROOM_SCOPE"]
            if shared is not None
            else run + WORKER
        ).encode()
    ).hexdigest()[:20]

    expected = (
        local_users * SPEAKERS - local_speakers
    )

    clients = []
    sources = []
    tasks = []
    remote_tracks = {}
    sender_frames = Counter()

    total_packets = 0
    total_bytes = 0
    total_lost = 0
    max_jitter = 0.0
    state = Counter()

    gate = asyncio.Semaphore(
        1 if secure else
        3 if shared is not None else 5
    )
    publish_gate = asyncio.Semaphore(
        1 if shared is not None else 5
    )

    stopping = False
    phase = "CONNECT"

    async def snapshot():

        result = {}
        entries = list(remote_tracks.items())

        async def read_one(identity, track):

            report = await asyncio.wait_for(
                track.get_stats(), timeout=8
            )

            inbound = [
                x.inbound_rtp
                for x in report
                if x.WhichOneof("stats")
                == "inbound_rtp"
            ]

            if len(inbound) != 1:
                return

            rtp = inbound[0]

            result[identity] = (
                int(rtp.received.packets_received),
                int(rtp.inbound.bytes_received),
                int(rtp.received.packets_lost),
                float(rtp.received.jitter) * 1000,
                time.monotonic(),
                int(rtp.stream.ssrc),
                track.sid
            )

        batch = 4 if secure else 12

        for i in range(0, len(entries), batch):

            await asyncio.gather(*[
                read_one(k, track)
                for k, track in entries[i:i+batch]
            ])

            if secure:
                await asyncio.sleep(0.002)

        return result

    async def send_audio(source, frequency, source_index):

        samples = 960

        data = struct.pack(
            "<" + "h" * samples,
            *[
                int(1800 * math.sin(
                    2 * math.pi *
                    frequency * i / 48000
                ))
                for i in range(samples)
            ]
        )

        frame = rtc.AudioFrame(
            data=data,
            sample_rate=48000,
            num_channels=1,
            samples_per_channel=samples
        )

        phase_seed = hashlib.sha256(
            f"{prefix}:{WORKER}:{source_index}".encode()
        ).digest()

        phase_offset = (
            int.from_bytes(phase_seed[:2], "big")
            / 65536 * 0.020
        )

        async def capture():
            await source.capture_frame(frame)
            sender_frames[source_index] += 1

        await pace_audio(
            capture, lambda: stopping, phase_offset
        )

    cohort_rank = (
        int(os.environ["LOAD_COHORT_RANK"])
        if secure else None
    )

    async def pace(epoch, index):

        if secure:

            await asyncio.sleep(
                cohort_delay(
                    epoch, cohort_rank,
                    index, time.time()
                )
            )

            cohort_delay(
                epoch, cohort_rank,
                index, time.time()
            )

    async def join(room_number, member, index):

        name = f"{prefix}-{room_number}"
        identity = f"user-{member}"

        if secure:
            rid, identity = secure.participant(
                room_number, member
            )
            name = secure.room_name(rid)

        room = rtc.Room()

        clients.append(room)

        @room.on("track_subscribed")
        def subscribed(track, publication, participant):

            if track.kind != rtc.TrackKind.KIND_AUDIO:
                return

            stream_id = (
                name,
                identity,
                participant.identity
            )

            remote_tracks[stream_id] = track

        @room.on("track_unsubscribed")
        def unsubscribed(track, publication, participant):

            stream_id = (
                name,
                identity,
                participant.identity
            )

            if remote_tracks.get(stream_id) is track:
                remote_tracks.pop(stream_id, None)

        @room.on("reconnecting")
        def reconnecting():
            if not stopping:
                state["reconnects"] += 1

        @room.on("disconnected")
        def disconnected(*args):
            if not stopping:
                state["disconnects"] += 1

        async with gate:

            if secure:

                await pace(join_at, index)

                try:

                    credential = await secure.admission(
                        room_number, member, URL
                    )

                except Exception as exc:

                    print(
                        "COHORT_JOIN_ERROR",
                        "ADMISSION",
                        type(exc).__name__,
                        flush=True
                    )

                    raise

            else:

                credential = token(
                    name, identity, key, secret,
                    can_publish=member < SPEAKERS
                )

            try:

                await asyncio.wait_for(
                    room.connect(
                        URL,
                        credential,
                        rtc.RoomOptions(
                            auto_subscribe=(shared is None),
                            single_peer_connection=True
                        )
                    ),
                    timeout=35
                )

            except Exception as exc:

                if secure:
                    print(
                        "COHORT_JOIN_ERROR",
                        "RTC_CONNECT",
                        type(exc).__name__,
                        flush=True
                    )

                raise

            state["connected"] += 1

            if secure:
                await asyncio.sleep(0.35)

        return room, member

    try:

        print(
            "WORKER_READY",
            WORKER,
            "rooms", ROOMS,
            "users", local_users
        )

        join_at = float(os.getenv(
            "LOAD_JOIN_EPOCH", str(start - 120)
        ))

        warmup_limit = COHORT_WARMUP if secure else 420

        if not start - warmup_limit <= join_at < start:
            raise RuntimeError("Invalid join schedule")

        delay = max(
            0, join_at - time.time()
        )

        await asyncio.sleep(delay)

        connections = await asyncio.wait_for(
            asyncio.gather(*[
                join(r, u, index)
                for index, (r, u) in enumerate(members)
            ], return_exceptions=True),
            timeout=(
                max(
                    1,
                    join_at + COHORT_JOIN_LIMIT
                    - time.time()
                )
                if secure else 85
            )
        )

        if any(
            isinstance(x, BaseException)
            for x in connections
        ):
            raise RuntimeError("Connection failure")

        print("CONNECTED", state["connected"])

        phase = "PUBLISH"

        async def publish(room, member, index):

            async with publish_gate:

                if secure:

                    await pace(
                        join_at + COHORT_PUBLISH_OFFSET,
                        index
                    )

                    granted.append((room.name, member))

                    await secure.microphone(
                        room.name, member, True
                    )

                source = rtc.AudioSource(
                    48000, 1,
                    queue_size_ms=200
                )

                source_index = len(sources)
                sources.append(source)
                sender_frames[source_index] = 0

                track = (
                    rtc.LocalAudioTrack
                    .create_audio_track(
                        "load-audio", source
                    )
                )

                # Optimized TCP speech profile.
                options = rtc.TrackPublishOptions(
                    source=rtc.TrackSource.SOURCE_MICROPHONE,
                    dtx=False,
                    red=False
                )

                options.audio_encoding.max_bitrate = 32000

                await asyncio.wait_for(
                    room.local_participant.publish_track(
                        track, options
                    ),
                    timeout=45
                )

                audio_args = (
                    source,
                    400 + member * 50,
                    source_index
                )

                tasks.append(asyncio.create_task(
                    send_audio(*audio_args)
                ))

                state["published"] += 1

                if shared is not None:
                    await asyncio.sleep(0.5)

        results = await asyncio.wait_for(
            asyncio.gather(*[
                publish(room, member, index)
                for index, (room, member)
                in enumerate(connections)
                if member < SPEAKERS
            ], return_exceptions=True),
            timeout=(
                max(
                    1,
                    join_at + COHORT_PUBLISH_LIMIT
                    - time.time()
                )
                if secure else 150
            )
        )

        publish_errors = [
            type(x).__name__
            for x in results
            if isinstance(x, BaseException)
        ]

        if publish_errors:

            print(
                "PUBLISH_ERROR_TYPES",
                ",".join(publish_errors),
                flush=True
            )

            raise RuntimeError("Publish failure")

        print("PUBLISHED", state["published"])

        if shared is not None:

            if (
                state["connected"] != local_users
                or state["published"] != local_speakers
                or len(tasks) != local_speakers
                or state["reconnects"]
                or state["disconnects"]
                or len(remote_tracks) > expected
                or any(t.done() for t in tasks)
            ):
                raise RuntimeError(
                    "Invalid publication barrier"
                )

            published_path = Path(
                os.environ["LOAD_PUBLISHED_FILE"]
            )

            temporary = published_path.with_suffix(
                ".tmp"
            )

            temporary.write_text(json.dumps({
                "timestamp": time.time(),
                "members": shared,
                "connected": state["connected"],
                "published": state["published"],
                "observed": len(remote_tracks),
                "reconnects": state["reconnects"],
                "disconnects": state["disconnects"]
            }))

            temporary.replace(published_path)

            release_path = Path(
                os.environ["LOAD_PUBLISH_RELEASE_FILE"]
            )

            deadline = float(
                os.environ["LOAD_READY_DEADLINE"]
            ) - 60

            while not release_path.exists():

                if (
                    time.time() >= deadline
                    or state["reconnects"]
                    or state["disconnects"]
                ):
                    raise RuntimeError(
                        "Publication barrier failed"
                    )

                await asyncio.sleep(0.2)

            seed = hashlib.sha256(
                WORKER.encode()
            ).digest()

            await asyncio.sleep(
                int.from_bytes(seed[:2], "big")
                / 65536 * 2
            )

            print(
                "PUBLICATION_BARRIER_RELEASED",
                flush=True
            )

        phase = "SUBSCRIBE"

        start_path = os.getenv("LOAD_START_FILE")

        if start_path:

            preparation_deadline = start

            ready_deadline = float(
                os.environ["LOAD_READY_DEADLINE"]
            )

            if not (
                time.time() < ready_deadline
                <= preparation_deadline
            ):
                raise RuntimeError(
                    "Invalid readiness deadline"
                )

            subscription_deadline = min(
                ready_deadline,
                time.time() + (
                    40 if shared is not None or expected >= 200 else 25
                )
            )

            if shared is not None:
                subscription_deadline = (
                    ready_deadline - 25
                )

                await asyncio.sleep(
                    cohort_subscription_offset(cohort_rank)
                    if secure else float(os.getenv(
                        "LOAD_MEASUREMENT_OFFSET", "0"
                    )) * 6
                )

                requested = await prepare_shared_subscriptions(
                    connections,
                    SPEAKERS,
                    rtc.TrackKind.KIND_AUDIO,
                    subscription_deadline,
                    lambda: (
                        not state["reconnects"]
                        and not state["disconnects"]
                        and not any(t.done() for t in tasks)
                    ),
                    remote_tracks,
                    batch_size=COHORT_SUBSCRIPTION_BATCH if secure else 4,
                    retry_after=COHORT_SUBSCRIPTION_RETRY if secure else 12,
                    identity_for=identity_for
                )

                if requested != expected:
                    raise RuntimeError(
                        "Incorrect subscription count"
                    )

                print(
                    "SHARED_SUBSCRIPTIONS_VERIFIED",
                    requested,
                    flush=True
                )

            while len(remote_tracks) != expected:

                if (
                    time.time() >= subscription_deadline
                    or state["disconnects"]
                    or state["reconnects"]
                    or any(t.done() for t in tasks)
                ):
                    raise RuntimeError(
                        "Media preparation failed"
                    )

                await asyncio.sleep(0.25)

            if (
                state["connected"] != local_users
                or state["published"] != local_speakers
                or state["disconnects"]
                or state["reconnects"]
                or any(t.done() for t in tasks)
            ):
                raise RuntimeError("Invalid readiness")

            if shared is not None:

                topology_path = Path(
                    os.environ["LOAD_TOPOLOGY_FILE"]
                )

                temporary = topology_path.with_suffix(
                    ".tmp"
                )

                temporary.write_text(json.dumps({
                    "timestamp": time.time(),
                    "members": shared,
                    "connected": state["connected"],
                    "published": state["published"],
                    "observed": len(remote_tracks),
                    "reconnects": state["reconnects"],
                    "disconnects": state["disconnects"]
                }))

                temporary.replace(topology_path)

                stabilize_path = Path(
                    os.environ["LOAD_STABILIZE_FILE"]
                )

                while not stabilize_path.exists():

                    if (
                        time.time() >= ready_deadline - 15
                        or state["reconnects"]
                        or state["disconnects"]
                        or any(t.done() for t in tasks)
                    ):
                        raise RuntimeError(
                            "Shared topology barrier failed"
                        )

                    if len(remote_tracks) != expected:

                        verified = await prepare_shared_subscriptions(
                            connections,
                            SPEAKERS,
                            rtc.TrackKind.KIND_AUDIO,
                            ready_deadline - 15,
                            lambda: (
                                not state["reconnects"]
                                and not state["disconnects"]
                                and not any(t.done() for t in tasks)
                            ),
                            remote_tracks,
                            batch_size=COHORT_SUBSCRIPTION_BATCH if secure else 4,
                            retry_after=COHORT_SUBSCRIPTION_RETRY if secure else 12,
                            identity_for=identity_for
                        )

                        if verified != expected:
                            raise RuntimeError(
                                "SUBSCRIPTION_COUNT_MISMATCH"
                            )

                    await asyncio.sleep(0.25)

                # Spread expensive statistics requests.

                seed = hashlib.sha256(
                    WORKER.encode()
                ).digest()

                await asyncio.sleep(
                    int.from_bytes(seed[:2], "big")
                    / 65536 * 2
                )

                print(
                    "SHARED_TOPOLOGY_READY",
                    flush=True
                )

            # Validate actual RTP flow before readiness.
            # Preparation is separate from measured windows.
            if expected:

                stable_windows = 0

                async def preparation_snapshot():

                    if (
                        time.time() >= ready_deadline
                        or state["disconnects"]
                        or state["reconnects"]
                        or any(t.done() for t in tasks)
                    ):
                        raise RuntimeError(
                            "Unstable media preparation"
                        )

                    return await asyncio.wait_for(
                        snapshot(),
                        timeout=max(
                            0.001,
                            ready_deadline - time.time()
                        )
                    )

                previous = await preparation_snapshot()

                preparation_interval = INTERVAL if secure else 4

                while stable_windows < 2:

                    if time.time() + preparation_interval >= ready_deadline:
                        raise RuntimeError(
                            "RTP stability deadline exceeded"
                        )

                    await asyncio.sleep(preparation_interval)

                    current = await preparation_snapshot()

                    if stable_rtp_window(
                        previous, current, expected
                    ):
                        stable_windows += 1
                    else:
                        stable_windows = 0

                    print(
                        "RTP_PREPARATION",
                        stable_windows,
                        "required", 2,
                        flush=True
                    )

                    previous = current

            if (
                len(remote_tracks) != expected
                or state["connected"] != local_users
                or state["published"] != local_speakers
                or state["reconnects"]
                or state["disconnects"]
                or any(t.done() for t in tasks)
            ):
                raise RuntimeError(
                    "Media changed during preparation"
                )

            ready_path = Path(
                os.environ["LOAD_READY_FILE"]
            )

            ready_stamp = time.time()

            if ready_stamp > ready_deadline:
                raise RuntimeError(
                    "Readiness deadline exceeded"
                )

            temporary = ready_path.with_suffix(
                ".tmp"
            )

            temporary.write_text(json.dumps({
                "timestamp": ready_stamp,
                "members": shared,
                "connected": state["connected"],
                "published": state["published"],
                "observed": len(remote_tracks),
                "reconnects": state["reconnects"],
                "disconnects": state["disconnects"]
            }))

            temporary.replace(ready_path)

            phase = "BARRIER"

            print("MEDIA_READY", flush=True)

            path = Path(start_path)

            while not path.exists():

                if (
                    time.time()
                    > preparation_deadline + 15
                ):
                    raise RuntimeError(
                        "Measurement barrier timeout"
                    )

                if (
                    state["disconnects"]
                    or state["reconnects"]
                    or any(t.done() for t in tasks)
                ):
                    raise RuntimeError(
                        "Media interrupted before start"
                    )

                await asyncio.sleep(0.2)

            start = float(path.read_text())

            if start > time.time() + 30:
                raise RuntimeError(
                    "Invalid measurement barrier"
                )

        if time.time() > start:
            raise RuntimeError("Missed synchronized start")

        await asyncio.sleep(
            max(0, start - time.time())
        )

        phase = "MEASURE"

        offset = float(
            os.getenv("LOAD_MEASUREMENT_OFFSET", "0")
        )

        if not 0 <= offset <= 2:
            raise RuntimeError("Invalid measurement offset")

        await asyncio.sleep(offset)

        if (
            len(remote_tracks) != expected
            or state["connected"] != local_users
            or state["published"] != local_speakers
            or state["reconnects"]
            or state["disconnects"]
            or any(t.done() for t in tasks)
        ):
            raise RuntimeError(
                "Media changed before measurement"
            )

        print(
            "MEASUREMENT_START",
            int(time.time()),
            "expected_streams", expected
        )

        before = await snapshot()
        sender_before = dict(sender_frames)
        sender_time = time.monotonic()

        healthy = (
            len(before) == expected
            and state["connected"] == local_users
            and state["published"] == local_speakers
        )

        print(
            "RTP_BASELINE",
            len(before),
            "expected", expected
        )

        completed_windows = 0
        first_bad_window = None

        for step in range(DURATION // INTERVAL):

            await asyncio.sleep(INTERVAL)

            after = await snapshot()

            sender_now = time.monotonic()
            sender_elapsed = max(
                0.001, sender_now - sender_time
            )

            sender_rates = [
                (count - sender_before.get(index, 0))
                / sender_elapsed
                for index, count in sender_frames.items()
            ]

            print(
                "SENDER_WINDOW", step + 1,
                "sources", len(sender_rates),
                "min_frames_sec",
                round(min(sender_rates, default=0.0), 2),
                "max_frames_sec",
                round(max(sender_rates, default=0.0), 2),
                flush=True
            )

            sender_before = dict(sender_frames)
            sender_time = sender_now

            active = 0
            packets = 0
            byte_count = 0
            lost = 0
            min_rate = (
                float("inf") if expected else 0.0
            )
            window_jitter = 0.0

            for identity, current in after.items():

                previous = before.get(identity)

                if previous is None:
                    continue

                if current[5:] != previous[5:]:
                    continue

                dt = current[4] - previous[4]
                dp = current[0] - previous[0]
                db = current[1] - previous[1]
                dl = max(0, current[2] - previous[2])

                if dt <= 0 or dp < 0 or db < 0:
                    continue

                rate = dp / dt

                min_rate = min(min_rate, rate)

                if rate >= 35 and db > 0:
                    active += 1

                packets += dp
                byte_count += db
                lost += dl

                window_jitter = max(
                    window_jitter, current[3]
                )

            total_packets += packets
            total_bytes += byte_count
            total_lost += lost
            max_jitter = max(
                max_jitter, window_jitter
            )

            denominator = packets + lost

            loss = (
                100 * lost / denominator
                if denominator else (
                    0.0 if expected == 0 else 100.0
                )
            )

            print(
                "WINDOW", step + 1,
                "active", active,
                "expected", expected,
                "packets", packets,
                "bytes", byte_count,
                "loss_pct", round(loss, 4),
                "jitter_ms", round(window_jitter, 2),
                "min_packets_sec",
                round(min_rate, 2),
                "reconnects", state["reconnects"],
                "disconnects", state["disconnects"]
            )

            if (
                active != expected
                or len(after) != expected
                or len(remote_tracks) != expected
                or loss > 1
                or window_jitter > 100
                or state["reconnects"] > 0
                or state["disconnects"] > 0
                or any(t.done() for t in tasks)
            ):
                healthy = False

                if first_bad_window is None:

                    first_bad_window = {
                        "window": step + 1,
                        "active": active,
                        "expected": expected,
                        "jitter_ms": window_jitter,
                        "loss_pct": loss,
                        "reconnects": state["reconnects"],
                        "disconnects": state["disconnects"]
                    }

                    print(
                        "MEDIA_WINDOW_FAILED",
                        json.dumps(first_bad_window),
                        flush=True
                    )

            completed_windows = step + 1

            before = after

            if (
                state["reconnects"]
                or state["disconnects"]
                or any(t.done() for t in tasks)
            ):
                break

        result = {
            "worker": WORKER,
            "members": shared,
            "rooms": ROOMS,
            "users_per_room": USERS,
            "speakers_per_room": SPEAKERS,
            "connected": state["connected"],
            "published": state["published"],
            "expected_streams": expected,
            "observed_streams": len(remote_tracks),
            "packets_received": total_packets,
            "bytes_received": total_bytes,
            "packets_lost": total_lost,
            "loss_pct": round(
                100 * total_lost /
                max(1, total_packets + total_lost),
                4
            ),
            "max_jitter_ms": round(max_jitter, 2),
            "reconnects": state["reconnects"],
            "disconnects": state["disconnects"],
            "pass": (
                healthy
                and completed_windows == DURATION // INTERVAL
            ),
            "windows": completed_windows,
            "first_bad_window": first_bad_window
        }

        write_measurement(
            os.getenv("LOAD_MEASUREMENT_FILE"),
            result
        )

        print(
            "LOAD_RESULT", json.dumps(result),
            flush=True
        )

        if shared is not None and completed_windows == DURATION // INTERVAL:

            release = Path(
                os.environ["LOAD_RELEASE_FILE"]
            )

            deadline = start + DURATION + 70

            while not release.exists():

                if (
                    time.time() >= deadline
                    or state["reconnects"]
                    or state["disconnects"]
                    or any(t.done() for t in tasks)
                ):
                    raise RuntimeError(
                        "Shared room release barrier failed"
                    )

                await asyncio.sleep(0.2)

            coordinated_cleanup = (
                secure is not None
                and bool(os.getenv(
                    "LOAD_CLEANUP_RELEASE_FILE"
                ))
            )

            print("SHARED_ROOM_RELEASED", flush=True)

        if not healthy:
            raise RuntimeError("Media test failed")

    except (Exception, asyncio.CancelledError) as exc:

        print(
            "LOAD_FAILURE_DETAIL",
            phase,
            type(exc).__name__,
            (
                str(exc)
                if isinstance(exc, RuntimeError)
                and str(exc) in {
                    "SUBSCRIPTION_DEADLINE",
                    "SUBSCRIPTION_UNHEALTHY",
                    "UNEXPECTED_AUDIO_TRACK",
                    "SUBSCRIPTION_INTERRUPTED",
                    "SUBSCRIPTION_RETRY_EXHAUSTED",
                    "SUBSCRIPTION_COUNT_MISMATCH",
                    "Shared topology barrier failed",
                    "Media preparation failed",
                    "Invalid readiness",
                    "RTP stability deadline exceeded",
                    "Shared room release barrier failed",
                    "Media test failed",
                    "Media changed before measurement"
                }
                else "OTHER"
            ),
            flush=True
        )

        print(
            "LOAD_FAILURE",
            phase,
            "connected", state["connected"],
            "published", state["published"],
            "observed", len(remote_tracks),
            "expected", expected,
            "reconnects", state["reconnects"],
            "disconnects", state["disconnects"],
            flush=True
        )

        raise

    finally:

        stopping = True

        for task in tasks:
            task.cancel()

        await asyncio.gather(
            *tasks,
            return_exceptions=True
        )

        revoked = []
        queue_ok = True

        if coordinated_cleanup:

            turn = Path(
                os.environ["LOAD_CLEANUP_RELEASE_FILE"]
            )

            print(
                "CLEANUP_QUEUE_WAIT",
                cohort_rank,
                flush=True
            )

            deadline = (
                start + DURATION
                + COHORT_CLEANUP_QUEUE_LIMIT
            )

            while not turn.exists():

                if time.time() >= deadline:
                    queue_ok = False

                    print(
                        "CLEANUP_QUEUE_TIMEOUT",
                        cohort_rank,
                        flush=True
                    )

                    break

                await asyncio.sleep(0.25)

        if secure:

            completed_cleanup = 0

            async def revoke_at_slot(item):

                nonlocal completed_cleanup

                if not coordinated_cleanup or not queue_ok:

                    await asyncio.sleep(
                        cohort_cleanup_delay(
                            cohort_rank, time.time()
                        )
                    )

                result = await secure.microphone(
                    item[0], item[1], False
                )

                completed_cleanup += 1

                print(
                    "CLEANUP_PROGRESS",
                    completed_cleanup,
                    "expected", len(granted),
                    flush=True
                )

                return result

            revoked = await close_batches(
                granted,
                revoke_at_slot,
                size=1
            )

        disconnected = await close_batches(
            clients, lambda room: room.disconnect()
        )

        remote_tracks.clear()

        closed = await close_batches(
            sources, lambda source: source.aclose()
        )

        tasks.clear()
        sources.clear()
        clients.clear()

        await asyncio.sleep(0)

        if not queue_ok or any(
            isinstance(x, BaseException)
            for x in revoked + disconnected + closed
        ):
            print("WORKER_CLEANUP_FAILED", flush=True)
            raise RuntimeError("Cleanup failed")

        atomic_marker("LOAD_CLEANUP_FILE")

        print("WORKER_CLEANUP_COMPLETE", flush=True)

async def supervised_main(entry=main):

    loop = asyncio.get_running_loop()
    task = asyncio.create_task(entry())

    cancelled = False

    def request_stop():

        nonlocal cancelled

        if not cancelled and not task.done():
            cancelled = True
            task.cancel()

    loop.add_signal_handler(
        signal.SIGTERM, request_stop
    )

    try:

        await asyncio.wait_for(
            task,
            timeout=max(
                (
                    COHORT_WARMUP
                    + DURATION
                    + COHORT_CLEANUP_GRACE
                    + 180
                )
                if os.getenv("LOAD_SECURE_MODE") == "true"
                else 3200,
                DURATION + 600
            )
        )

    finally:

        loop.remove_signal_handler(
            signal.SIGTERM
        )

    del task

    gc.collect()

    await asyncio.sleep(0.25)

    gc.collect()

    await asyncio.sleep(0.25)


if __name__ == "__main__":
    faulthandler.enable()

    asyncio.run(supervised_main())

    # Explicit RTC cleanup and asyncio shutdown
    # must succeed before the process exit boundary.
    # Avoid unsafe native interpreter finalization.
    atomic_marker("LOAD_EXIT_FILE")

    print("WORKER_EXIT_READY", flush=True)
    os._exit(0)
