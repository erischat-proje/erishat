"""Isolated staging-only network verification."""

import asyncio
import json
import os
import secrets
import uuid

from aiohttp import web, ClientSession, ClientTimeout

from app.room_sfu import (
    load_cluster,
    route_room,
    listener_token
)

from app.room_sfu_ingress import (
    guard_authorized,
    validate_listener_ingress,
    IngressDenied
)

import smoke


async def main():

    if os.getenv(
        "RAILWAY_ENVIRONMENT_NAME"
    ) != "staging":
        raise RuntimeError("Staging only")

    url = os.environ["LOAD_SFU_URL"]

    if url != (
        "wss://lidyachat-voice-sfu-e-staging.up.railway.app"
    ):
        raise RuntimeError("Isolated SFU required")

    secret = os.environ[
        "LIDYA_VOICE_INGRESS_SECRET"
    ]

    if len(secret) < 32:
        raise RuntimeError("Missing guard secret")

    config = {
        "a": {
            "url": url,
            "key": os.environ["LIVEKIT_API_KEY"],
            "secret": os.environ["LIVEKIT_API_SECRET"]
        }
    }

    for shard in "bcd":

        config[shard] = {
            "url": f"wss://isolated-{shard}.up.railway.app",
            "key": secrets.token_hex(16),
            "secret": secrets.token_hex(32)
        }

    env = {
        "LIDYA_VOICE_SFU_SHARDS": "abcd",
        "LIDYA_VOICE_SFU_CONFIG": json.dumps(config),
        "LIDYA_VOICE_PILOT_ENABLED": "true",
        "LIDYA_VOICE_INGRESS_SECRET": secret
    }

    nodes = load_cluster(environ=env)

    for _ in range(1000):

        room_id = "guard-smoke-" + uuid.uuid4().hex

        if route_room(room_id, nodes).shard == "a":
            break

    else:
        raise RuntimeError("Room routing failed")

    speaker = "speaker-" + uuid.uuid4().hex
    listener = "listener-" + uuid.uuid4().hex

    env["LIDYA_VOICE_PILOT_ROOMS"] = room_id

    env["LIDYA_VOICE_PILOT_USERS"] = (
        speaker + "," + listener
    )

    state = {
        "accepted": 0,
        "denied": 0
    }

    async def authorize(request):

        if not guard_authorized(
            request.headers.get(
                "X-Lidya-Voice-Guard", ""
            ),
            env
        ):
            return web.Response(status=403)

        try:

            payload = await request.json()

            validate_listener_ingress(
                payload.get("shard"),
                payload.get("token"),
                env
            )

        except (
            ValueError, TypeError,
            AttributeError, IngressDenied
        ):
            state["denied"] += 1
            return web.Response(status=403)

        state["accepted"] += 1

        return web.Response(
            status=204,
            headers={"Cache-Control": "no-store"}
        )

    async def health(request):
        return web.Response(status=200)

    app = web.Application(
        client_max_size=16384
    )

    app.router.add_post(
        "/v1/rooms/sfu-ingress-check",
        authorize
    )

    app.router.add_get("/healthz", health)

    runner = web.AppRunner(
        app, access_log=None
    )

    await runner.setup()

    try:

        site = web.TCPSite(
            runner,
            "0.0.0.0",
            int(os.getenv("PORT", "8080"))
        )

        await site.start()

        print(
            "VOICE_GUARD_STAGING_READY",
            flush=True
        )

        if os.getenv(
            "GUARD_SMOKE_RUN"
        ) != "true":

            await asyncio.Event().wait()

        node = nodes["a"]

        https = url.replace(
            "wss://", "https://", 1
        )

        async with ClientSession(
            timeout=ClientTimeout(total=10)
        ) as client:

            invalid = listener_token(
                node,
                room_id,
                "unapproved-" + uuid.uuid4().hex
            )

            async with client.get(
                https + "/rtc/validate",
                headers={
                    "Authorization":
                        "Bearer " + invalid
                },
                allow_redirects=False
            ) as response:

                assert response.status == 403

            assert state["denied"] > 0

            print(
                "PASS: Unapproved listener denied",
                flush=True
            )

            async with client.post(
                https
                + "/twirp/livekit.RoomService/ListParticipants",
                json={}
            ) as response:

                assert response.status == 403

            print(
                "PASS: Untrusted control denied",
                flush=True
            )

        await smoke.main(
            node=node,
            room_id=room_id,
            speaker_id=speaker,
            listener_id=listener
        )

        assert state["accepted"] > 0

        print(
            "PASS: Actual ingress authorization",
            flush=True
        )

        print(
            "VOICE_GUARDED_NETWORK_PASS",
            flush=True
        )

    finally:
        await runner.cleanup()


if __name__ == "__main__":
    asyncio.run(main())
