import asyncio
import unittest

from unittest.mock import patch

from aiohttp import (
    ClientSession,
    ClientTimeout,
    WSServerHandshakeError,
    WSMsgType,
    web,
)
from aiohttp.test_utils import TestServer

import ingress


OLD = "old.listener.signature"
NEW = "new.listener.signature"
SECRET = "x" * 40


class RecoveryTests(
    unittest.IsolatedAsyncioTestCase
):

    def test_close_codes(self):

        for code in (
            1000, 1001, 1008,
            1011, 1012, 1013,
            4000, 4999
        ):
            self.assertEqual(
                ingress.safe_close_code(code),
                code
            )

        for code in (
            None, True, 0, 1005,
            1006, 1015, 9999
        ):
            self.assertEqual(
                ingress.safe_close_code(code),
                1011
            )

    async def test_bounded_cleanup(self):

        class StuckSocket:

            async def close(self, code=1000):
                await asyncio.sleep(60)

        with patch.object(
            ingress,
            "SOCKET_CLOSE_TIMEOUT",
            0.05
        ):
            await asyncio.wait_for(
                ingress.bounded_close(
                    StuckSocket()
                ),
                timeout=1
            )

    async def test_real_socket_recovery(self):

        state = {
            "token": OLD,
            "checks": 0,
            "connections": 0,
            "stall": False,
        }

        async def guard(request):

            state["checks"] += 1

            body = await request.json()

            allowed = (
                body.get("shard") == "a"
                and body.get("token")
                    == state["token"]
                and request.headers.get(
                    "X-Lidya-Voice-Guard"
                ) == SECRET
            )

            return web.Response(
                status=204 if allowed else 403
            )

        async def upstream(request):

            if state["stall"]:
                await asyncio.sleep(0.5)
                return web.Response(status=503)

            state["connections"] += 1

            self.assertEqual(
                request.headers.get(
                    "Authorization"
                ),
                "Bearer " + state["token"]
            )

            ws = web.WebSocketResponse()
            await ws.prepare(request)

            await ws.send_str("ready")

            async for message in ws:

                if message.type == WSMsgType.TEXT:

                    if message.data == "restart":

                        await ws.close(code=1012)
                        break

                    if message.data == "abort":

                        request.transport.abort()
                        break

                    await ws.send_str(
                        message.data
                    )

                elif message.type == WSMsgType.BINARY:

                    await ws.send_bytes(
                        message.data
                    )

            return ws

        guard_app = web.Application()

        guard_app.router.add_post(
            "/check", guard
        )

        upstream_app = web.Application()

        upstream_app.router.add_get(
            "/rtc", upstream
        )

        guard_server = TestServer(
            guard_app
        )

        upstream_server = TestServer(
            upstream_app,
            host="127.0.0.1",
            port=17880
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
                str(
                    guard_server.make_url(
                        "/check"
                    )
                ),
            )

            gateway.cleanup_ctx.append(
                ingress.client_context
            )

            gateway.router.add_route(
                "*", "/{path:.*}",
                ingress.dispatch
            )

            async with TestServer(
                gateway
            ) as server:

                async with ClientSession(
                    timeout=ClientTimeout(
                        total=10
                    )
                ) as client:

                    async def connect(token):
                        return await client.ws_connect(
                            server.make_url("/rtc"),
                            params={
                                "access_token": token
                            }
                        )

                    async def rejected(
                        token, status
                    ):
                        with self.assertRaises(
                            WSServerHandshakeError
                        ) as result:

                            async with await connect(
                                token
                            ):
                                pass

                        self.assertEqual(
                            result.exception.status,
                            status
                        )

                    async with await connect(
                        OLD
                    ) as ws:

                        self.assertEqual(
                            await ws.receive_str(
                                timeout=3
                            ),
                            "ready"
                        )

                        await ws.send_str(
                            "restart"
                        )

                        message = await ws.receive(
                            timeout=5
                        )

                        self.assertEqual(
                            message.type,
                            WSMsgType.CLOSE
                        )

                        self.assertEqual(
                            message.data,
                            1012
                        )

                    print(
                        "PASS: SFU restart code propagated"
                    )

                    state["token"] = NEW

                    before = state["connections"]

                    await rejected(OLD, 403)

                    self.assertEqual(
                        state["connections"],
                        before
                    )

                    print(
                        "PASS: Old credential denied on reconnect"
                    )

                    async with await connect(
                        NEW
                    ) as ws:

                        self.assertEqual(
                            await ws.receive_str(
                                timeout=3
                            ),
                            "ready"
                        )

                        await ws.send_str(
                            "restored"
                        )

                        self.assertEqual(
                            await ws.receive_str(
                                timeout=3
                            ),
                            "restored"
                        )

                        payload = bytes(range(256))

                        await ws.send_bytes(
                            payload
                        )

                        self.assertEqual(
                            await ws.receive_bytes(
                                timeout=3
                            ),
                            payload
                        )

                        await ws.send_str("abort")

                        message = await ws.receive(
                            timeout=5
                        )

                        self.assertEqual(
                            message.type,
                            WSMsgType.CLOSE
                        )

                        self.assertEqual(
                            message.data,
                            1011
                        )

                    print(
                        "PASS: Fresh credential reconnect"
                    )

                    print(
                        "PASS: Binary signaling restored"
                    )

                    print(
                        "PASS: Unexpected SFU loss propagated"
                    )

                    state["stall"] = True

                    with patch.object(
                        ingress,
                        "UPSTREAM_CONNECT_TIMEOUT",
                        0.1
                    ):
                        await rejected(
                            NEW, 502
                        )

                    state["stall"] = False

                    print(
                        "PASS: Stalled SFU rejected within deadline"
                    )

                    await upstream_server.close()

                    await rejected(NEW, 502)

                    print(
                        "PASS: Unavailable SFU fails safely"
                    )

                    self.assertEqual(
                        state["checks"], 5
                    )

                    checks_before_outage = state["checks"]
                    connections_before_outage = state["connections"]

                    await guard_server.close()

                    await rejected(NEW, 403)

                    self.assertEqual(
                        state["checks"],
                        checks_before_outage
                    )

                    self.assertEqual(
                        state["connections"],
                        connections_before_outage
                    )

                    print(
                        "PASS: Guard outage remains fail closed"
                    )

                    print(
                        "PASS: Exact authorization accounting"
                    )

                    print(
                        "PASS: No upstream connection during guard outage"
                    )

        finally:
            await upstream_server.close()
            await guard_server.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)
