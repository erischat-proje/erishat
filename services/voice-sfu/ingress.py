"""Restricted LiveKit signaling gateway."""

import asyncio
from contextlib import AsyncExitStack
import hmac
import random
import os
import re

from urllib.parse import urlsplit

from aiohttp import (
    ClientSession, ClientTimeout, TCPConnector,
    WSMsgType, web
)


UPSTREAM_CONNECT_TIMEOUT = 8

UPSTREAM_BASE = "http://127.0.0.1:17880"

SIGNAL_CONNECTION_LIMIT = 384
AUTH_CONNECTION_LIMIT = 32
CONTROL_CONNECTION_LIMIT = 32
INGRESS_AUTH_TIMEOUT = 20
SOCKET_CLOSE_TIMEOUT = 3
SIGNAL_HEARTBEAT = 10
CONTROL_BODY_LIMIT = 2097152


async def read_control_body(content):

    body = bytearray()

    async for chunk in content.iter_chunked(65536):

        if len(body) + len(chunk) > CONTROL_BODY_LIMIT:
            raise web.HTTPBadGateway()

        body.extend(chunk)

    return bytes(body)

VALID_CLOSE_CODES = {
    1000, 1001, 1002, 1003,
    1007, 1008, 1009, 1010,
    1011, 1012, 1013, 1014
}


def safe_close_code(code):

    if type(code) is int and (
        code in VALID_CLOSE_CODES
        or 3000 <= code <= 4999
    ):
        return code

    return 1011


async def bounded_close(socket, code=1000):

    try:
        await asyncio.wait_for(
            socket.close(code=code),
            timeout=SOCKET_CLOSE_TIMEOUT
        )

    except Exception:
        pass


SIGNAL_PATHS = {
    "/rtc", "/rtc/v1"
}

VALIDATE_PATHS = {
    "/rtc/validate", "/rtc/v1/validate"
}

RPC_PATHS = {
    "/twirp/livekit.RoomService/" + method
    for method in (
        "GetParticipant",
        "ListParticipants",
        "UpdateParticipant",
        "RemoveParticipant",
        "ListRooms"
    )
}

JWT = re.compile(
    r"[A-Za-z0-9_-]+\."
    r"[A-Za-z0-9_-]+\."
    r"[A-Za-z0-9_-]+"
)


def settings(env):

    shard = env["LIDYA_VOICE_SHARD"]
    guard = env["LIDYA_VOICE_INGRESS_SECRET"]
    url = env["LIDYA_VOICE_INGRESS_URL"]

    parsed = urlsplit(url)

    if (
        len(shard) != 1
        or shard not in "abcdefgh"
        or not re.fullmatch(
            r"[A-Za-z0-9_-]{32,128}", guard
        )
        or parsed.scheme != "https"
        or not parsed.hostname
        or parsed.netloc != parsed.hostname
        or parsed.path != "/v1/rooms/sfu-ingress-check"
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("Invalid ingress configuration")

    return shard, guard, url


def credential(request):

    params = list(request.query.items())

    if len(params) != len({
        key for key, _ in params
    }):
        raise web.HTTPForbidden()

    values = request.headers.getall(
        "Authorization", []
    )

    if len(values) > 1:
        raise web.HTTPForbidden()

    header = values[0] if values else ""

    token = request.query.get(
        "access_token", ""
    )

    if header:

        if token or not header.startswith("Bearer "):
            raise web.HTTPForbidden()

        token = header[7:]

    if (
        not token
        or len(token) > 8192
        or not JWT.fullmatch(token)
    ):
        raise web.HTTPForbidden()

    return token, [
        (key, value)
        for key, value in params
        if key != "access_token"
    ]


async def authorized(app, token):

    shard, guard, url = app["settings"]

    try:

        async with asyncio.timeout(INGRESS_AUTH_TIMEOUT):

            for attempt in range(4):

                async with app["client"].post(
                    url,
                    json={
                        "shard": shard,
                        "token": token
                    },
                    headers={
                        "X-Lidya-Voice-Guard": guard
                    },
                    allow_redirects=False,
                    timeout=ClientTimeout(
                        total=INGRESS_AUTH_TIMEOUT
                    )
                ) as response:

                    if response.status == 204:
                        return True

                    headers = getattr(
                        response, "headers", {}
                    )

                    overloaded = (
                        response.status == 503
                        and headers.get(
                            "X-Lidya-Cohort-Overload"
                        ) == "1"
                        and headers.get("Retry-After") == "1"
                    )

                    if not overloaded or attempt == 3:

                        print(
                            "VOICE_INGRESS_DENIED",
                            shard, response.status,
                            flush=True
                        )

                        return False

                print(
                    "VOICE_INGRESS_OVERLOAD_RETRY",
                    shard, attempt + 1,
                    flush=True
                )

                await asyncio.sleep(
                    min(4, 2 ** attempt)
                    + random.uniform(0.25, 0.75)
                )

    except Exception as exc:

        print(
            "VOICE_INGRESS_UNAVAILABLE",
            shard,
            type(exc).__name__,
            flush=True
        )

    return False


async def pump(source, target):

    async for message in source:

        if message.type == WSMsgType.BINARY:
            await target.send_bytes(message.data)

        elif message.type == WSMsgType.TEXT:
            await target.send_str(message.data)

        else:
            break


async def signaling(request):

    if request.method != "GET":
        raise web.HTTPMethodNotAllowed(
            request.method, ["GET"]
        )

    if request.can_read_body:
        raise web.HTTPForbidden()

    token, params = credential(request)

    if not await authorized(request.app, token):
        raise web.HTTPForbidden()

    headers = {
        "Authorization": "Bearer " + token
    }

    try:

        upstream = await asyncio.wait_for(
            request.app["signal_client"].ws_connect(
                UPSTREAM_BASE + request.path,
                params=params,
                headers=headers,
                heartbeat=SIGNAL_HEARTBEAT,
                compress=0,
                max_msg_size=1048576
            ),
            timeout=UPSTREAM_CONNECT_TIMEOUT
        )

    except Exception:

        raise web.HTTPBadGateway() from None

    downstream = web.WebSocketResponse(
        heartbeat=SIGNAL_HEARTBEAT,
        compress=False,
        max_msg_size=1048576
    )

    jobs = []
    downstream_code = 1011
    upstream_code = 1000

    try:

        await downstream.prepare(request)

        jobs = [
            asyncio.create_task(
                pump(upstream, downstream)
            ),
            asyncio.create_task(
                pump(downstream, upstream)
            )
        ]

        done, _ = await asyncio.wait(
            jobs,
            return_when=asyncio.FIRST_COMPLETED
        )

        for index, job in enumerate(jobs):

            if job not in done or job.cancelled():
                continue

            source = upstream if index == 0 else downstream
            error = job.exception() or source.exception()
            code = source.close_code

            if error is not None or code not in (1000, 1001):

                print(
                    "VOICE_SIGNAL_INTERRUPTED",
                    request.app["settings"][0],
                    "upstream" if index == 0 else "downstream",
                    "code", code,
                    "error",
                    type(error).__name__ if error else "none",
                    flush=True
                )

        if jobs[0] in done:

            if (
                not jobs[0].cancelled()
                and jobs[0].exception() is None
            ):
                downstream_code = safe_close_code(
                    upstream.close_code
                )

        elif jobs[1] in done:

            if (
                not jobs[1].cancelled()
                and jobs[1].exception() is None
            ):
                upstream_code = safe_close_code(
                    downstream.close_code
                )

            else:
                upstream_code = 1011

    finally:

        for job in jobs:
            job.cancel()

        await asyncio.gather(
            *jobs, return_exceptions=True
        )

        await asyncio.gather(
            bounded_close(
                upstream, upstream_code
            ),
            bounded_close(
                downstream, downstream_code
            ),
            return_exceptions=True
        )

    return downstream


async def validate(request):

    cors = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization",
        "Cache-Control": "no-store"
    }

    if request.method == "OPTIONS":
        return web.Response(
            status=204, headers=cors
        )

    if request.method != "GET":
        return web.Response(
            status=405, headers=cors
        )

    try:

        token, params = credential(request)

    except web.HTTPException:

        return web.Response(
            status=403, headers=cors
        )

    if not await authorized(request.app, token):
        return web.Response(
            status=403, headers=cors
        )

    try:

        async with request.app["control_client"].get(
            UPSTREAM_BASE + request.path,
            params=params,
            headers={
                "Authorization": "Bearer " + token
            },
            allow_redirects=False,
            timeout=ClientTimeout(total=5)
        ) as result:

            return web.Response(
                status=result.status,
                headers=cors
            )

    except Exception:

        return web.Response(
            status=502, headers=cors
        )


async def control(request):

    if request.method != "POST":
        raise web.HTTPForbidden()

    if request.query_string:
        raise web.HTTPForbidden()

    _, guard, _ = request.app["settings"]

    supplied = request.headers.get(
        "X-Lidya-Voice-Guard", ""
    )

    if not hmac.compare_digest(
        supplied.encode(), guard.encode()
    ):
        raise web.HTTPForbidden()

    token, _ = credential(request)

    if request.content_type != "application/json":
        raise web.HTTPUnsupportedMediaType()

    body = await request.read()

    try:

        async with request.app["control_client"].post(
            UPSTREAM_BASE + request.path,
            data=body,
            headers={
                "Authorization": "Bearer " + token,
                "Content-Type": "application/json"
            },
            allow_redirects=False,
            timeout=ClientTimeout(total=5)
        ) as result:

            raw = await read_control_body(
                result.content
            )

            return web.Response(
                status=result.status,
                body=raw,
                content_type="application/json",
                headers={
                    "Cache-Control": "no-store"
                }
            )

    except Exception:

        raise web.HTTPBadGateway() from None


async def dispatch(request):

    path = request.path

    if path in SIGNAL_PATHS:
        return await signaling(request)

    if path in VALIDATE_PATHS:
        return await validate(request)

    if path in RPC_PATHS:
        return await control(request)

    if path == "/healthz" and request.method == "GET":

        try:

            async with request.app["control_client"].get(
                UPSTREAM_BASE + "/",
                timeout=ClientTimeout(total=2),
                allow_redirects=False
            ) as result:

                return web.Response(
                    status=200 if result.status == 200 else 503
                )

        except Exception:

            return web.Response(status=503)

    raise web.HTTPNotFound()


async def client_context(app):

    async with AsyncExitStack() as stack:

        for name, limit in (
            ("client", AUTH_CONNECTION_LIMIT),
            ("signal_client", SIGNAL_CONNECTION_LIMIT),
            ("control_client", CONTROL_CONNECTION_LIMIT)
        ):

            app[name] = await stack.enter_async_context(
                ClientSession(
                    connector=TCPConnector(
                        limit=limit,
                        limit_per_host=limit
                    ),
                    trust_env=False,
                    timeout=ClientTimeout(
                        total=None,
                        sock_connect=5
                    )
                )
            )

        print(
            "VOICE_CONNECTION_POOLS",
            "signal", SIGNAL_CONNECTION_LIMIT,
            "auth", AUTH_CONNECTION_LIMIT,
            "control", CONTROL_CONNECTION_LIMIT,
            flush=True
        )

        yield


def main():

    app = web.Application(
        client_max_size=65536
    )

    app["settings"] = settings(os.environ)

    app.cleanup_ctx.append(client_context)

    app.router.add_route(
        "*", "/{path:.*}", dispatch
    )

    web.run_app(
        app,
        host="0.0.0.0",
        port=int(os.environ.get("PORT", "7880")),
        access_log=None,
        print=None
    )


if __name__ == "__main__":
    main()
