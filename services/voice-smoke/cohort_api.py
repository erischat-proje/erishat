"""Dedicated, isolated staging voice capacity API."""

import asyncio
import hashlib
import hmac
import json
import os
import re
import threading
import uuid

from contextlib import contextmanager

from fastapi import (
    FastAPI, APIRouter, Depends,
    Header, HTTPException, Request
)
from fastapi.responses import Response
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker

from secure_cohort import build_cohort
from secure_fixtures import build_fixtures

STAGING_ID = "fe4c763d-f10b-4e7d-b1df-26e810c462da"

SERVICE = "lidyachat-voice-control-smoke"

SHARDS = "abcd"


class CohortConcurrency:

    def __init__(self, app):

        self.app = app
        self.gate = asyncio.Semaphore(12)
        self.non_ingress_gate = asyncio.Semaphore(8)
        self.control_gate = asyncio.Semaphore(4)
        self.non_ingress_inflight = 0
        self.control_inflight = 0
        self.inflight = 0
        self.max_inflight = 64
        self.admission_wait = 10
        self.ingress_wait = 10
        self.control_wait = 4

    async def reject(self, scope, receive, send, reason):

        print(
            "COHORT_REQUEST_OVERLOAD",
            reason,
            flush=True
        )

        response = Response(
            status_code=503,
            headers={
                "Retry-After": "1",
                "X-Lidya-Cohort-Overload": "1",
                "Cache-Control": "no-store"
            }
        )

        return await response(
            scope, receive, send
        )

    async def __call__(
        self, scope, receive, send
    ):

        if (
            scope["type"] != "http"
            or scope.get("method") != "POST"
        ):
            return await self.app(
                scope, receive, send
            )

        if self.inflight >= self.max_inflight:

            return await self.reject(
                scope, receive, send, "QUEUE_FULL"
            )

        admission = scope.get(
            "path", ""
        ).endswith("/sfu-admission")

        ingress = scope.get(
            "path", ""
        ) == "/v1/rooms/sfu-ingress-check"

        timeout = (
            self.admission_wait if admission
            else self.ingress_wait if ingress
            else self.control_wait
        )

        control = not admission and not ingress

        if (
            not ingress
            and self.non_ingress_inflight >= 48
        ):
            return await self.reject(
                scope, receive, send,
                "NON_INGRESS_QUEUE_FULL"
            )

        if control and self.control_inflight >= 16:
            return await self.reject(
                scope, receive, send,
                "CONTROL_QUEUE_FULL"
            )

        self.inflight += 1

        if not ingress:
            self.non_ingress_inflight += 1

        if control:
            self.control_inflight += 1

        acquired = False
        other_acquired = False
        control_acquired = False

        try:

            try:

                async with asyncio.timeout(timeout):

                    if control:
                        await self.control_gate.acquire()
                        control_acquired = True

                    if not ingress:
                        await self.non_ingress_gate.acquire()
                        other_acquired = True

                    await self.gate.acquire()
                    acquired = True

            except TimeoutError:

                return await self.reject(
                    scope, receive, send,
                    "ADMISSION_WAIT"
                    if admission
                    else "INGRESS_WAIT" if ingress
                    else "CONTROL_WAIT"
                )

            await self.app(
                scope, receive, send
            )

        finally:

            if acquired:
                self.gate.release()

            if other_acquired:
                self.non_ingress_gate.release()

            if control_acquired:
                self.control_gate.release()

            if not ingress:
                self.non_ingress_inflight -= 1

            if control:
                self.control_inflight -= 1

            self.inflight -= 1


def require_staging(env):

    if (
        env.get("RAILWAY_ENVIRONMENT_NAME") != "staging"
        or env.get("RAILWAY_ENVIRONMENT_ID") != STAGING_ID
        or env.get("RAILWAY_SERVICE_NAME") != SERVICE
        or env.get("VOICE_COHORT_API_ENABLED") != "true"
    ):
        raise RuntimeError("Isolated staging required")


def participant_token(secret, run, uid):

    signature = hmac.new(
        secret.encode(),
        f"voice-cohort:{run}:{uid}".encode(),
        hashlib.sha256
    ).hexdigest()

    return uid + "." + signature


def authorize_token(value, run, users, keys):

    if not isinstance(value, str):
        return None

    if not value.startswith("Bearer "):
        return None

    token = value[7:]

    uid, sep, digest = token.partition(".")

    if (
        not sep
        or uid not in users
        or not re.fullmatch(r"[a-f0-9]{64}", digest)
    ):
        return None

    expected = participant_token(
        keys[users[uid]], run, uid
    )

    if not hmac.compare_digest(token, expected):
        return None

    return uid


def database_url(env):

    require_staging(env)

    url = make_url(env["VOICE_TEST_DATABASE_URL"])

    if (
        not url.drivername.startswith("postgresql")
        or url.host != "postgres-arly.railway.internal"
        or not url.database
    ):
        raise RuntimeError("Isolated test database required")

    return url.set(drivername="postgresql+psycopg")


@contextmanager
def isolated_database(url):

    schema = "voice_cohort_" + uuid.uuid4().hex

    engine = create_engine(
        url,
        pool_size=12,
        max_overflow=8,
        pool_timeout=5,
        pool_pre_ping=True,
        connect_args={
            "options": (
                f"-c search_path={schema} "
                "-c statement_timeout=15000 "
                "-c lock_timeout=5000"
            )
        }
    )

    created = False

    try:

        with engine.begin() as conn:

            conn.execute(text(
                f'CREATE SCHEMA "{schema}"'
            ))

        created = True

        print("COHORT_SCHEMA_CREATED", schema, flush=True)

        yield engine.execution_options(
            schema_translate_map={None: schema}
        )

    finally:

        try:

            if created:

                with engine.begin() as conn:

                    conn.execute(text(
                        f'DROP SCHEMA "{schema}" CASCADE'
                    ))

                print(
                    "COHORT_SCHEMA_CLEANED",
                    flush=True
                )

        finally:

            engine.dispose()


def seed(engine, run):

    from backend.tests import test_voice_api_v63 as t

    models = (
        t.User, t.Room, t.RoomMember,
        t.RoomSeat, t.RoomBan, t.RoomGiftEvent,
        t.RoomMusic, t.AdminRole, t.UserBan,
        t.RoomAdminBan, t.BanPresence,
        t.UserBrowserDevice, t.SupportAgent,
        t.RoomUserBan, t.UserBlock,
        t.Couple, t.CoupleRoom
    )

    t.Base.metadata.create_all(
        engine,
        tables=[m.__table__ for m in models]
    )

    f = build_fixtures(run)

    with Session(engine) as db:

        db.execute(
            t.User.__table__.insert(),
            [
                {
                    **user,
                    "public_id": str(8800000000 + i)
                }
                for i, user in enumerate(f["users"])
            ]
        )

        db.add_all([
            t.Room(
                public_id=str(880000000000 + i),
                is_active=True,
                **room
            )
            for i, room in enumerate(f["rooms"])
        ])

        db.flush()

        db.add_all([
            t.RoomMember(**m)
            for m in f["members"]
        ])

        db.add_all([
            t.RoomSeat(**s)
            for s in f["seats"]
        ])

        for room in f["rooms"]:

            db.add(t.RoomGiftEvent(
                room_id=room["id"],
                sender_id=room["owner_id"],
                recipient_id=room["owner_id"],
                gift_key="voice-test-fixture",
                unit_price=840000,
                quantity=1,
                total_price=840000,
                recipient_percent=0,
                recipient_amount=0
            ))

        db.commit()

    print(
        "COHORT_DATABASE_READY",
        "users", len(f["users"]),
        "rooms", len(f["rooms"]),
        "seats", len(f["seats"]),
        flush=True
    )


def main():

    require_staging(os.environ)

    url = database_url(os.environ)

    from backend.app import db
    from backend.app import room_routes as routes
    from backend.app import room_sfu_reconcile as reconcile
    from backend.app.models import User
    from backend.app.room_sfu import load_cluster
    from backend.app.room_sfu_ingress import guard_authorized
    import uvicorn

    run = os.environ["LOAD_COHORT_RUN_ID"]

    rooms = build_cohort(run)

    keys = json.loads(
        os.environ["VOICE_COHORT_AUTH_KEYS"]
    )

    if (
        not isinstance(keys, dict)
        or set(keys) != set(SHARDS)
        or any(
            not isinstance(v, str)
            or not re.fullmatch(r"[a-f0-9]{64}", v)
            for v in keys.values()
        )
        or len(set(keys.values())) != 4
    ):
        raise RuntimeError("Invalid cohort credentials")

    users = {
        m["id"]: r["shard"]
        for r in rooms
        for m in r["members"]
    }

    os.environ["LIDYA_VOICE_SFU_SHARDS"] = SHARDS

    nodes = load_cluster()

    for shard, node in nodes.items():

        suffix = "" if shard == "a" else "-" + shard

        expected = (
            "wss://lidyachat-voice-sfu"
            + suffix
            + "-staging.up.railway.app"
        )

        if node.url.rstrip("/") != expected:
            raise RuntimeError("Invalid staging SFU")

    guard = os.environ["LIDYA_VOICE_INGRESS_SECRET"]

    if (
        not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", guard)
        or not guard_authorized(guard)
    ):
        raise RuntimeError("Invalid ingress configuration")

    if set(keys.values()) & (
        {guard} | {n.secret for n in nodes.values()}
    ):
        raise RuntimeError("Credential isolation required")

    for flag in (
        "CLIENT", "PILOT", "LIFECYCLE",
        "RECONCILE", "MIC_CONTROL", "COHORT"
    ):

        os.environ[
            f"LIDYA_VOICE_{flag}_ENABLED"
        ] = "true"

    os.environ["LIDYA_VOICE_PILOT_ROOMS"] = ",".join(
        r["id"] for r in rooms
    )

    allowed = {
        "/v1/rooms/sfu-ingress-check"
    }

    for room in rooms:

        for action in (
            "sfu-admission", "sfu-microphone"
        ):

            allowed.add(
                f"/v1/rooms/{room['id']}/{action}"
            )

    with isolated_database(url) as engine:

        seed(engine, run)

        db.engine = engine

        db.SessionLocal = sessionmaker(
            bind=engine,
            autoflush=False,
            expire_on_commit=False
        )

        def session():

            with db.SessionLocal() as connection:
                yield connection

        def auth(
            connection: Session = Depends(db.get_db),
            authorization: str = Header(default="")
        ):

            uid = authorize_token(
                authorization, run, users, keys
            )

            if uid is None:
                raise HTTPException(401)

            user = connection.get(User, uid)

            if user is None or not user.is_active:
                raise HTTPException(403)

            return user

        routes.router = APIRouter(
            prefix="/v1/rooms"
        )

        routes.register_room_auth(auth)

        app = FastAPI(
            docs_url=None,
            redoc_url=None,
            openapi_url=None
        )

        app.dependency_overrides[db.get_db] = session

        @app.middleware("http")
        async def restrict(request: Request, call_next):

            if (
                request.method == "GET"
                and request.url.path == "/health"
            ):
                return Response(status_code=204)

            if (
                request.method != "POST"
                or request.url.path not in allowed
            ):
                return Response(status_code=404)

            return await call_next(request)

        app.include_router(routes.router)

        app.add_middleware(
            CohortConcurrency
        )

        stop = threading.Event()

        def reconcile_loop():

            while not stop.is_set():

                try:

                    result = reconcile.sweep()

                    print(
                        "COHORT_RECONCILE",
                        result,
                        flush=True
                    )

                except Exception as exc:

                    print(
                        "COHORT_RECONCILE_ERROR",
                        type(exc).__name__,
                        flush=True
                    )

                stop.wait(5)

        thread = threading.Thread(
            target=reconcile_loop
        )

        thread.start()

        try:

            uvicorn.run(
                app,
                host="0.0.0.0",
                port=int(os.getenv("PORT", "8080")),
                access_log=False,
                workers=1,
                log_level="warning"
            )

        finally:

            os.environ[
                "LIDYA_VOICE_PILOT_ENABLED"
            ] = "false"

            stop.set()
            thread.join()


if __name__ == "__main__":
    main()
