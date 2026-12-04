import asyncio
import base64
import hashlib
import hmac
import json
import math
import os
import struct
import time
import uuid
from collections import Counter

URL = (
    "wss://lidyachat-voice-sfu-staging"
    ".up.railway.app"
)

ROOMS = int(os.getenv("LOAD_ROOMS", "1"))
USERS = 10
DURATION = int(os.getenv("LOAD_DURATION", "120"))

WORKER = os.getenv(
    "RAILWAY_REPLICA_ID",
    uuid.uuid4().hex
)

def encode(data):
    return base64.urlsafe_b64encode(
        data
    ).rstrip(b"=").decode()

def token(room, identity, key, secret):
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
            "canPublish": True,
            "canSubscribe": True,
            "canPublishData": False,
            "canPublishSources": ["microphone"]
        }
    }).encode())

    body = header + "." + payload

    signature = encode(hmac.new(
        secret.encode(),
        body.encode(),
        hashlib.sha256
    ).digest())

    return body + "." + signature

async def main():

    from livekit import rtc

    if os.getenv("RAILWAY_ENVIRONMENT_NAME") != "staging":
        raise RuntimeError("Staging environment required")

    if os.getenv("LOAD_ENABLED") != "true":
        print("LOAD DISABLED")
        return

    assert 1 <= ROOMS <= 5
    assert 30 <= DURATION <= 300

    key = os.environ["LIVEKIT_API_KEY"]
    secret = os.environ["LIVEKIT_API_SECRET"]
    run = os.environ["LOAD_RUN_ID"]
    start = float(os.environ["LOAD_START_EPOCH"])

    if start < time.time() - 10:
        raise RuntimeError("Expired load test")

    if start > time.time() + 1800:
        raise RuntimeError("Invalid start time")

    prefix = "lidya-v5-" + hashlib.sha256(
        (run + WORKER).encode()
    ).hexdigest()[:20]

    expected = ROOMS * USERS * (USERS - 1)

    clients = []
    sources = []
    tasks = []
    streams = []

    received = Counter()
    state = Counter()

    gate = asyncio.Semaphore(5)

    stopping = False

    async def consume(track, stream_id):

        stream = rtc.AudioStream(
            track,
            sample_rate=16000,
            num_channels=1,
            capacity=20
        )

        streams.append(stream)

        try:
            async for event in stream:
                received[stream_id] += (
                    event.frame.samples_per_channel
                )
        finally:
            await stream.aclose()

    async def send_audio(source, frequency):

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

        while not stopping:

            await source.capture_frame(frame)

            await asyncio.sleep(0.02)

    async def join(room_number, member):

        name = f"{prefix}-{room_number}"
        identity = f"user-{member}"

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

            tasks.append(asyncio.create_task(
                consume(track, stream_id)
            ))

        @room.on("reconnecting")
        def reconnecting():
            if not stopping:
                state["reconnects"] += 1

        @room.on("disconnected")
        def disconnected(*args):
            if not stopping:
                state["disconnects"] += 1

        async with gate:

            await asyncio.wait_for(
                room.connect(
                    URL,
                    token(
                        name,
                        identity,
                        key,
                        secret
                    ),
                    rtc.RoomOptions(
                        auto_subscribe=True,
                        single_peer_connection=False
                    )
                ),
                timeout=35
            )

            state["connected"] += 1

        return room, member

    try:

        print(
            "WORKER_READY",
            WORKER,
            "rooms", ROOMS,
            "users", ROOMS * USERS
        )

        delay = max(
            0,
            start - 90 - time.time()
        )

        await asyncio.sleep(delay)

        connections = await asyncio.wait_for(
            asyncio.gather(*[
                join(r, u)
                for r in range(ROOMS)
                for u in range(USERS)
            ], return_exceptions=True),
            timeout=85
        )

        if any(
            isinstance(x, BaseException)
            for x in connections
        ):
            raise RuntimeError("Connection failure")

        print("CONNECTED", state["connected"])

        async def publish(room, member):

            async with gate:

                source = rtc.AudioSource(
                    48000, 1,
                    queue_size_ms=100
                )

                sources.append(source)

                track = (
                    rtc.LocalAudioTrack
                    .create_audio_track(
                        "load-audio", source
                    )
                )

                await asyncio.wait_for(
                    room.local_participant.publish_track(
                        track,
                        rtc.TrackPublishOptions(
                            source=rtc.TrackSource
                            .SOURCE_MICROPHONE,
                            dtx=False
                        )
                    ),
                    timeout=25
                )

                tasks.append(asyncio.create_task(
                    send_audio(
                        source,
                        400 + member * 50
                    )
                ))

                state["published"] += 1

        results = await asyncio.wait_for(
            asyncio.gather(*[
                publish(room, member)
                for room, member in connections
            ], return_exceptions=True),
            timeout=90
        )

        if any(
            isinstance(x, BaseException)
            for x in results
        ):
            raise RuntimeError("Publish failure")

        print("PUBLISHED", state["published"])

        if time.time() > start:
            raise RuntimeError("Missed synchronized start")

        await asyncio.sleep(
            max(0, start - time.time())
        )

        print(
            "MEASUREMENT_START",
            int(time.time()),
            "expected_streams", expected
        )

        before = dict(received)
        healthy = True

        for step in range(DURATION // 10):

            await asyncio.sleep(10)

            after = dict(received)

            active = sum(
                1 for k, value in after.items()
                if value - before.get(k, 0)
                >= 128000
            )

            print(
                "WINDOW", step + 1,
                "active", active,
                "expected", expected,
                "reconnects", state["reconnects"],
                "disconnects", state["disconnects"]
            )

            if active != expected:
                healthy = False

            before = after

            if (
                state["disconnects"] > 0
                or state["reconnects"] > 0
                or any(t.done() for t in tasks)
            ):
                healthy = False
                break

        result = {
            "worker": WORKER,
            "rooms": ROOMS,
            "connected": state["connected"],
            "published": state["published"],
            "expected_streams": expected,
            "observed_streams": len(received),
            "reconnects": state["reconnects"],
            "disconnects": state["disconnects"],
            "pass": healthy
        }

        print("LOAD_RESULT", json.dumps(result))

        if not healthy:
            raise RuntimeError("Media test failed")

    finally:

        stopping = True

        for task in tasks:
            task.cancel()

        await asyncio.gather(
            *tasks,
            return_exceptions=True
        )

        await asyncio.gather(*[
            room.disconnect()
            for room in clients
        ], return_exceptions=True)

        await asyncio.gather(*[
            source.aclose()
            for source in sources
        ], return_exceptions=True)

        print("WORKER_CLEANUP_COMPLETE")

if __name__ == "__main__":
    asyncio.run(asyncio.wait_for(
        main(), timeout=2400
    ))
