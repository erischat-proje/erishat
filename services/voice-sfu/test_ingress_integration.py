import asyncio

from aiohttp import (
    ClientSession,
    ClientTimeout,
    WSServerHandshakeError,
    WSMsgType,
    web,
)
from aiohttp.test_utils import TestServer

import ingress

TOKEN = "test.valid.signature"
SECRET = "x" * 40
RPC = "/twirp/livekit.RoomService/GetParticipant"


async def main():
    state = {
        "allowed": True,
        "guard_calls": 0,
        "upstream_calls": 0,
        "rpc_calls": 0,
    }

    async def guard(request):
        state["guard_calls"] += 1

        body = await request.json()

        if (
            state["allowed"]
            and body == {
                "shard": "a",
                "token": TOKEN,
            }
            and request.headers.get(
                "X-Lidya-Voice-Guard"
            ) == SECRET
        ):
            return web.Response(status=204)

        return web.Response(status=403)

    async def upstream_ws(request):
        state["upstream_calls"] += 1

        assert request.headers.get(
            "Authorization"
        ) == "Bearer " + TOKEN

        assert "access_token" not in request.query

        ws = web.WebSocketResponse()
        await ws.prepare(request)

        await ws.send_str("upstream-ready")

        async for message in ws:
            if message.type == WSMsgType.TEXT:
                await ws.send_str(message.data)
            elif message.type == WSMsgType.BINARY:
                await ws.send_bytes(message.data)

        return ws

    async def upstream_validate(request):
        assert request.headers.get(
            "Authorization"
        ) == "Bearer " + TOKEN

        return web.Response(status=200)

    async def upstream_rpc(request):
        state["rpc_calls"] += 1

        assert request.headers.get(
            "Authorization"
        ) == "Bearer " + TOKEN

        assert await request.json() == {
            "room": "test-room",
            "identity": "test-user",
        }

        return web.json_response({
            "identity": "test-user"
        })

    guard_app = web.Application()
    guard_app.router.add_post(
        "/check", guard
    )

    upstream_app = web.Application()

    for path in ingress.SIGNAL_PATHS:
        upstream_app.router.add_get(
            path, upstream_ws
        )

    for path in ingress.VALIDATE_PATHS:
        upstream_app.router.add_get(
            path, upstream_validate
        )

    upstream_app.router.add_post(
        RPC, upstream_rpc
    )

    guard_server = TestServer(guard_app)
    upstream_server = TestServer(
        upstream_app,
        host="127.0.0.1",
        port=17880,
    )

    await guard_server.start_server()

    try:
        await upstream_server.start_server()

        gateway = web.Application(
            client_max_size=65536
        )

        gateway["settings"] = (
            "a",
            SECRET,
            str(guard_server.make_url("/check")),
        )

        gateway.cleanup_ctx.append(
            ingress.client_context
        )

        gateway.router.add_route(
            "*", "/{path:.*}", ingress.dispatch
        )

        async with TestServer(gateway) as server:
            async with ClientSession(
                timeout=ClientTimeout(total=10)
            ) as client:

                async def rejected(
                    path, status=403, **kwargs
                ):
                    try:
                        async with client.ws_connect(
                            server.make_url(path),
                            **kwargs
                        ):
                            raise AssertionError(
                                "Unauthorized connection"
                            )
                    except WSServerHandshakeError as exc:
                        assert exc.status == status

                for path in sorted(
                    ingress.SIGNAL_PATHS
                ):
                    async with client.ws_connect(
                        server.make_url(path),
                        params={
                            "access_token": TOKEN
                        },
                    ) as ws:

                        assert await ws.receive_str(
                            timeout=3
                        ) == "upstream-ready"

                        await ws.send_str("lidya-text")

                        assert await ws.receive_str(
                            timeout=3
                        ) == "lidya-text"

                        payload = bytes(range(256))

                        await ws.send_bytes(payload)

                        assert await ws.receive_bytes(
                            timeout=3
                        ) == payload

                print(
                    "PASS: Both signaling paths"
                )
                print(
                    "PASS: Bidirectional WebSocket text"
                )
                print(
                    "PASS: Bidirectional binary transport"
                )
                print(
                    "PASS: Token removed from upstream query"
                )

                async with client.ws_connect(
                    server.make_url("/rtc"),
                    headers={
                        "Authorization":
                            "Bearer " + TOKEN
                    },
                ) as ws:

                    assert await ws.receive_str(
                        timeout=3
                    ) == "upstream-ready"

                print(
                    "PASS: Header authentication"
                )

                calls = state["upstream_calls"]
                guards = state["guard_calls"]

                await rejected("/rtc")

                await rejected(
                    "/rtc",
                    params={
                        "access_token": "malformed"
                    }
                )

                await rejected(
                    "/rtc",
                    params=[
                        ("access_token", TOKEN),
                        ("access_token", TOKEN),
                    ]
                )

                await rejected(
                    "/rtc",
                    params={
                        "access_token": TOKEN
                    },
                    headers={
                        "Authorization":
                            "Bearer " + TOKEN
                    }
                )

                assert state["guard_calls"] == guards
                assert state["upstream_calls"] == calls

                print(
                    "PASS: Missing and malformed credentials rejected"
                )
                print(
                    "PASS: Duplicate credentials rejected"
                )

                await rejected(
                    "/rtc",
                    params={
                        "access_token":
                            "invalid.test.signature"
                    }
                )

                assert state["upstream_calls"] == calls

                print(
                    "PASS: Guard denies invalid token"
                )

                state["allowed"] = False

                await rejected(
                    "/rtc",
                    params={"access_token": TOKEN}
                )

                assert state["upstream_calls"] == calls

                print(
                    "PASS: Revoked access rejected"
                )

                state["allowed"] = True

                async with client.ws_connect(
                    server.make_url("/rtc"),
                    params={"access_token": TOKEN}
                ) as ws:

                    assert await ws.receive_str(
                        timeout=3
                    ) == "upstream-ready"

                print(
                    "PASS: New connection after disconnect"
                )

                for path in sorted(
                    ingress.VALIDATE_PATHS
                ):
                    async with client.get(
                        server.make_url(path),
                        params={
                            "access_token": TOKEN
                        }
                    ) as result:
                        assert result.status == 200
                        assert result.headers[
                            "Cache-Control"
                        ] == "no-store"

                    async with client.get(
                        server.make_url(path)
                    ) as result:
                        assert result.status == 403

                    async with client.options(
                        server.make_url(path)
                    ) as result:
                        assert result.status == 204

                print(
                    "PASS: Validation and CORS protection"
                )

                body = {
                    "room": "test-room",
                    "identity": "test-user",
                }

                headers = {
                    "Authorization":
                        "Bearer " + TOKEN
                }

                async with client.post(
                    server.make_url(RPC),
                    json=body,
                    headers=headers,
                ) as result:
                    assert result.status == 403

                assert state["rpc_calls"] == 0

                async with client.post(
                    server.make_url(RPC),
                    json=body,
                    headers={
                        **headers,
                        "X-Lidya-Voice-Guard": SECRET,
                    },
                ) as result:
                    assert result.status == 200
                    assert await result.json() == {
                        "identity": "test-user"
                    }

                assert state["rpc_calls"] == 1

                print(
                    "PASS: Protected RPC authorization"
                )

                async with client.get(
                    server.make_url("/unrestricted")
                ) as result:
                    assert result.status == 404

                print(
                    "PASS: Unknown routes blocked"
                )

                await guard_server.close()

                calls = state["upstream_calls"]

                await rejected(
                    "/rtc",
                    params={"access_token": TOKEN}
                )

                assert state["upstream_calls"] == calls

                print(
                    "PASS: Guard outage fails closed"
                )

    finally:
        await upstream_server.close()
        await guard_server.close()


if __name__ == "__main__":
    asyncio.run(
        asyncio.wait_for(main(), timeout=45)
    )

    print(
        "PASS: Guarded signaling integration"
    )
