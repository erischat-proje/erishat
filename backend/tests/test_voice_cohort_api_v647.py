"""Staging API integration using disposable PostgreSQL."""

import os
import sys
import json
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, select, func
from sqlalchemy.engine import make_url

ROOT = Path(__file__).resolve().parents[2]

sys.path.insert(0, str(ROOT / "services/voice-load"))
sys.path.insert(0, str(ROOT / "services/voice-smoke"))

import cohort_api
import uvicorn

from secure_cohort import build_cohort

from backend.app import db
from backend.app import room_routes as routes
from backend.app import room_sfu_reconcile as reconcile
from backend.app import room_sfu_control as control

from backend.app.models import User
from backend.app.room_models import (
    Room, RoomMember, RoomSeat
)


def test_staging_cohort_api(monkeypatch):

    url = make_url(
        os.environ["VOICE_TEST_DATABASE_URL"]
    )

    assert url.host in ("localhost", "127.0.0.1")
    assert url.database == "lidyachat_voice_test"

    monitor = create_engine(url)

    before = set(inspect(monitor).get_schema_names())

    run = "voice-v647-ci"

    rooms = build_cohort(run)

    keys = {
        shard: shard * 64
        for shard in "abcd"
    }

    config = {}

    for shard in "abcd":

        suffix = "" if shard == "a" else "-" + shard

        config[shard] = {
            "url": (
                "wss://lidyachat-voice-sfu"
                + suffix
                + "-staging.up.railway.app"
            ),
            "key": "test-key-" + shard,
            "secret": "test-sfu-secret-" + shard * 40
        }

    env = {
        "RAILWAY_ENVIRONMENT_NAME": "staging",
        "RAILWAY_ENVIRONMENT_ID":
            cohort_api.STAGING_ID,
        "RAILWAY_SERVICE_NAME":
            cohort_api.SERVICE,
        "VOICE_COHORT_API_ENABLED": "true",
        "LOAD_COHORT_RUN_ID": run,
        "VOICE_COHORT_AUTH_KEYS": json.dumps(keys),
        "LIDYA_VOICE_SFU_CONFIG": json.dumps(config),
        "LIDYA_VOICE_INGRESS_SECRET": "g" * 64
    }

    for key, value in env.items():
        monkeypatch.setenv(key, value)

    for flag in (
        "CLIENT", "PILOT", "LIFECYCLE",
        "RECONCILE", "MIC_CONTROL", "COHORT"
    ):
        key = f"LIDYA_VOICE_{flag}_ENABLED"
        monkeypatch.setenv(key, "false")

    for key in (
        "LIDYA_VOICE_SFU_SHARDS",
        "LIDYA_VOICE_PILOT_ROOMS"
    ):
        monkeypatch.setenv(key, "")

    monkeypatch.setattr(
        cohort_api, "database_url",
        lambda env: url
    )

    monkeypatch.setattr(
        reconcile, "sweep",
        lambda: None
    )

    for key in ("engine", "SessionLocal"):
        monkeypatch.setattr(
            db, key, getattr(db, key)
        )

    for key in (
        "router",
        "_room_auth_impl",
        "_room_disconnect_user",
        "_room_live_control"
    ):
        monkeypatch.setattr(
            routes, key, getattr(routes, key)
        )

    grants = []

    def microphone(node, rid, uid, enabled):

        grants.append((rid, uid, enabled))

        return {
            "identity": uid,
            "permission": {
                "canPublish": enabled
            }
        }

    monkeypatch.setattr(
        control, "set_microphone", microphone
    )

    verified = []

    def headers(room, index):

        uid = room["members"][index]["id"]

        token = cohort_api.participant_token(
            keys[room["shard"]], run, uid
        )

        return {
            "Authorization": "Bearer " + token
        }

    def verify_api(app, **kwargs):

        with db.SessionLocal() as session:

            for model, expected in (
                (User, 1000),
                (Room, 50),
                (RoomMember, 1000),
                (RoomSeat, 800)
            ):
                count = session.scalar(
                    select(func.count())
                    .select_from(model)
                )

                assert count == expected

        print("PASS: Real PostgreSQL cohort seeded")

        with TestClient(app) as client:

            assert client.get("/health").status_code == 204

            assert client.get("/docs").status_code == 404
            assert client.get("/openapi.json").status_code == 404

            for shard in "abcd":

                room = next(
                    r for r in rooms
                    if r["shard"] == shard
                )

                rid = room["id"]

                base = f"/v1/rooms/{rid}"

                for index in (15, 19):

                    response = client.post(
                        base + "/sfu-admission",
                        headers=headers(room, index)
                    )

                    assert response.status_code == 200

                    data = response.json()

                    assert data["can_publish"] is False
                    assert data["url"] == config[shard]["url"]

                    response = client.post(
                        "/v1/rooms/sfu-ingress-check",
                        headers={
                            "X-Lidya-Voice-Guard": "g" * 64
                        },
                        json={
                            "shard": shard,
                            "token": data["token"]
                        }
                    )

                    assert response.status_code == 204

                response = client.post(
                    base + "/sfu-microphone",
                    headers=headers(room, 19),
                    json={"enabled": True}
                )

                assert response.status_code == 403

                for enabled in (True, False):

                    response = client.post(
                        base + "/sfu-microphone",
                        headers=headers(room, 15),
                        json={"enabled": enabled}
                    )

                    assert response.status_code == 200

                    assert (
                        response.json()["can_publish"]
                        is enabled
                    )

                response = client.post(
                    base + "/sfu-admission",
                    headers={
                        "Authorization": "Bearer invalid"
                    }
                )

                assert response.status_code == 401

                other = next(
                    r for r in rooms
                    if r["id"] != rid
                )

                response = client.post(
                    base + "/sfu-admission",
                    headers=headers(other, 0)
                )

                assert response.status_code == 403

                response = client.post(
                    base + "/lock",
                    headers=headers(room, 0)
                )

                assert response.status_code == 404

                verified.append(shard)

            # Admission must not wait for the room
            # mutation lock held by another transaction.
            room = rooms[0]

            with db.SessionLocal() as locked:

                row = locked.scalar(
                    select(Room).where(
                        Room.id == room["id"]
                    ).with_for_update()
                )

                assert row is not None

                response = client.post(
                    f"/v1/rooms/{room['id']}/sfu-admission",
                    headers=headers(room, 19)
                )

                assert response.status_code == 200
                assert response.json()["can_publish"] is False

                locked.rollback()

            print(
                "PASS: Admission independent of room write lock"
            )

            from concurrent.futures import (
                ThreadPoolExecutor
            )

            selected = [
                (room, index)
                for room in [
                    next(
                        r for r in rooms
                        if r["shard"] == shard
                    )
                    for shard in "abcd"
                ]
                for index in range(16)
            ]

            def concurrent_admission(item):

                room, index = item

                response = client.post(
                    f"/v1/rooms/{room['id']}/sfu-admission",
                    headers=headers(room, index)
                )

                assert response.status_code == 200

                return (
                    room["shard"],
                    response.json()["token"]
                )

            with ThreadPoolExecutor(
                max_workers=32
            ) as executor:

                tokens = list(executor.map(
                    concurrent_admission,
                    selected
                ))

                def concurrent_ingress(item):

                    shard, token = item

                    response = client.post(
                        "/v1/rooms/sfu-ingress-check",
                        headers={
                            "X-Lidya-Voice-Guard": "g" * 64
                        },
                        json={
                            "shard": shard,
                            "token": token
                        }
                    )

                    assert response.status_code == 204

                list(executor.map(
                    concurrent_ingress,
                    tokens
                ))

            print(
                "PASS: 64 concurrent admissions"
            )

            print(
                "PASS: 64 concurrent ingress checks"
            )


        print("PASS: Four SFU admission")
        print("PASS: Listener-only ingress")
        print("PASS: Microphone grant and revoke")
        print("PASS: Cross-room access denied")
        print("PASS: Non-voice routes isolated")

    monkeypatch.setattr(
        uvicorn, "run", verify_api
    )

    try:

        cohort_api.main()

        assert verified == list("abcd")
        assert len(grants) == 8

        after = set(
            inspect(monitor).get_schema_names()
        )

        assert before == after

        print("PASS: Disposable schema removed")

    finally:

        monitor.dispose()


def test_bounded_admission_queue():

    import asyncio

    async def verify():

        entered = asyncio.Event()
        release = asyncio.Event()
        statuses = []

        async def app(scope, receive, send):

            entered.set()
            await release.wait()

            await send({
                "type": "http.response.start",
                "status": 200,
                "headers": []
            })

            await send({
                "type": "http.response.body",
                "body": b""
            })

        middleware = cohort_api.CohortConcurrency(app)

        middleware.gate = asyncio.Semaphore(1)
        middleware.max_inflight = 2

        scope = {
            "type": "http",
            "method": "POST",
            "path": "/v1/rooms/test/sfu-admission"
        }

        async def receive():

            return {
                "type": "http.request",
                "body": b""
            }

        async def send(message):

            if message["type"] == "http.response.start":
                statuses.append(message["status"])

        first = asyncio.create_task(
            middleware(scope, receive, send)
        )

        await asyncio.wait_for(
            entered.wait(), timeout=1
        )

        second = asyncio.create_task(
            middleware(scope, receive, send)
        )

        await asyncio.sleep(0)

        assert middleware.inflight == 2

        await middleware(scope, receive, send)

        assert statuses == [503]

        release.set()

        await asyncio.wait_for(
            asyncio.gather(first, second),
            timeout=2
        )

        assert statuses == [503, 200, 200]
        assert middleware.inflight == 0

        print("PASS: Bounded queue overload protection")

    asyncio.run(verify())


def test_ingress_authorization_deadline():

    import asyncio
    import importlib.util

    spec = importlib.util.spec_from_file_location(
        "voice_ingress_regression",
        ROOT / "services/voice-sfu/ingress.py"
    )

    ingress = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ingress)

    class Reply:

        def __init__(self, status):
            self.status = status

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

    class Client:

        def __init__(self, status):
            self.status = status

        def post(self, url, **kwargs):

            assert kwargs["timeout"].total == 20
            assert kwargs["allow_redirects"] is False

            if self.status is None:
                raise TimeoutError()

            return Reply(self.status)

    async def verify():

        for status in (
            204, 200, 302, 401, 403,
            429, 500, 502, 503, None
        ):

            app = {
                "settings": (
                    "a", "test-guard",
                    "https://example.invalid/guard"
                ),
                "client": Client(status)
            }

            result = await ingress.authorized(
                app, "test-token"
            )

            assert result is (status == 204)

        middleware = cohort_api.CohortConcurrency(None)

        assert middleware.ingress_wait == 10
        assert middleware.admission_wait == 10
        assert middleware.control_wait == 4
        assert middleware.max_inflight == 64

    asyncio.run(verify())

    print("PASS: Ingress fail-closed regression")


def test_reserved_ingress_capacity_v641021():

    import asyncio

    async def verify():

        release = asyncio.Event()
        full = asyncio.Event()
        started = 0
        responses = []

        async def app(scope, receive, send):

            nonlocal started

            if scope["path"].endswith("sfu-admission"):

                started += 1

                if started == 8:
                    full.set()

                await release.wait()

            await send({
                "type": "http.response.start",
                "status": 200,
                "headers": []
            })

            await send({
                "type": "http.response.body",
                "body": b""
            })

        middleware = cohort_api.CohortConcurrency(app)

        async def receive():
            return {
                "type": "http.request",
                "body": b""
            }

        async def send(message):
            if message["type"] == "http.response.start":
                responses.append(message["status"])

        admission = {
            "type": "http",
            "method": "POST",
            "path": "/v1/rooms/test/sfu-admission"
        }

        ingress = {
            "type": "http",
            "method": "POST",
            "path": "/v1/rooms/sfu-ingress-check"
        }

        jobs = [
            asyncio.create_task(
                middleware(admission, receive, send)
            )
            for _ in range(8)
        ]

        try:

            await asyncio.wait_for(
                full.wait(), timeout=2
            )

            await asyncio.wait_for(
                middleware(ingress, receive, send),
                timeout=1
            )

            assert responses == [200]

        finally:

            release.set()
            await asyncio.gather(*jobs)

        assert responses == [200] * 9
        assert middleware.inflight == 0
        assert middleware.non_ingress_inflight == 0
        assert middleware.control_inflight == 0

    asyncio.run(verify())

    print("PASS: Ingress reserved under admission pressure")


def test_sfu_connection_pools_v641025(monkeypatch):

    import asyncio
    import importlib.util

    from aiohttp import ClientSession, TCPConnector, web
    from aiohttp.test_utils import TestServer

    spec = importlib.util.spec_from_file_location(
        "voice_ingress_pools",
        ROOT / "services/voice-sfu/ingress.py"
    )

    ingress = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ingress)

    async def verify():

        guard = "g" * 64
        token = "aaa.bbb.ccc"
        authorized_count = 0

        async def auth(request):

            nonlocal authorized_count

            data = await request.json()

            if (
                request.headers.get(
                    "X-Lidya-Voice-Guard"
                ) != guard
                or data.get("shard") != "a"
                or data.get("token") != token
            ):
                return web.Response(status=403)

            authorized_count += 1

            return web.Response(status=204)

        async def signal(request):

            socket = web.WebSocketResponse()
            await socket.prepare(request)

            async for message in socket:
                await socket.send_str(message.data)

            return socket

        async def ok(request):
            return web.json_response({"participants": []})

        origin = web.Application()

        origin.router.add_post(
            "/v1/rooms/sfu-ingress-check", auth
        )

        origin.router.add_get("/rtc", signal)
        origin.router.add_get("/rtc/validate", ok)
        origin.router.add_get("/", ok)

        rpc = "/twirp/livekit.RoomService/ListParticipants"

        async def fragmented_rpc(request):

            data = await request.json()

            if data.get("oversize"):
                return web.Response(
                    body=b"x" * 2097153
                )

            response = web.StreamResponse(
                headers={
                    "Content-Type": "application/json"
                }
            )

            await response.prepare(request)

            await response.write(
                b'{"participants":'
            )

            await asyncio.sleep(0.05)

            await response.write(
                b'[{"identity":"test-user"}]'
            )

            await asyncio.sleep(0.05)

            await response.write(b'}')
            await response.write_eof()

            return response

        origin.router.add_post(rpc, fragmented_rpc)

        async with TestServer(origin) as server:

            monkeypatch.setattr(
                ingress, "UPSTREAM_BASE",
                str(server.make_url("/")).rstrip("/")
            )

            gateway = web.Application()

            gateway["settings"] = (
                "a", guard,
                str(server.make_url(
                    "/v1/rooms/sfu-ingress-check"
                ))
            )

            gateway.cleanup_ctx.append(
                ingress.client_context
            )

            gateway.router.add_route(
                "*", "/{path:.*}", ingress.dispatch
            )

            async with TestServer(gateway) as proxy:

                async with ClientSession(
                    connector=TCPConnector(limit=350)
                ) as browser:

                    headers = {
                        "Authorization": "Bearer " + token
                    }

                    sockets = []

                    try:

                        for _ in range(260):

                            socket = await asyncio.wait_for(
                                browser.ws_connect(
                                    proxy.make_url("/rtc"),
                                    headers=headers
                                ),
                                timeout=5
                            )

                            sockets.append(socket)

                        assert len(sockets) == 260
                        assert authorized_count == 260

                        async with browser.get(
                            proxy.make_url("/rtc/validate"),
                            headers=headers
                        ) as response:
                            assert response.status == 200

                        async with browser.post(
                            proxy.make_url(rpc),
                            json={},
                            headers={
                                **headers,
                                "X-Lidya-Voice-Guard": guard
                            }
                        ) as response:
                            assert response.status == 200

                        async with browser.post(
                            proxy.make_url(rpc),
                            json={},
                            headers={
                                **headers,
                                "X-Lidya-Voice-Guard": guard
                            }
                        ) as response:

                            assert response.status == 200
                            assert await response.json() == {
                                "participants": [
                                    {"identity": "test-user"}
                                ]
                            }

                        async with browser.post(
                            proxy.make_url(rpc),
                            json={"oversize": True},
                            headers={
                                **headers,
                                "X-Lidya-Voice-Guard": guard
                            }
                        ) as response:

                            assert response.status == 502

                        print("PASS: Fragmented RPC integrity")
                        print("PASS: Oversized RPC rejected")

                        async with browser.get(
                            proxy.make_url("/healthz")
                        ) as response:
                            assert response.status == 200

                        async with browser.get(
                            proxy.make_url("/rtc/validate"),
                            headers={
                                "Authorization":
                                    "Bearer xxx.yyy.zzz"
                            }
                        ) as response:
                            assert response.status == 403

                        async with browser.post(
                            proxy.make_url(rpc),
                            json={}, headers=headers
                        ) as response:
                            assert response.status == 403

                        await sockets[0].send_str("voice-test")

                        reply = await asyncio.wait_for(
                            sockets[0].receive_str(),
                            timeout=3
                        )

                        assert reply == "voice-test"
                        assert all(
                            not ws.closed for ws in sockets
                        )

                        print("PASS: 260 concurrent WebSockets")
                        print("PASS: Authorization under saturation")
                        print("PASS: Management under saturation")
                        print("PASS: Invalid credentials denied")
                        print("PASS: Existing sockets preserved")

                    finally:

                        await asyncio.gather(
                            *(ws.close() for ws in sockets),
                            return_exceptions=True
                        )

    asyncio.run(verify())
