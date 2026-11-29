"""Authenticated Pub/Sub push route, disabled by default."""
import json
import os

from fastapi import APIRouter, HTTPException, Request, Response
from sqlalchemy import text
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from .db import engine
from .welcome_rtdn import parse_rtdn, reject_constant, unique_object
from .welcome_rtdn_auth import authenticate_push
from .welcome_rtdn_service import process_event
from .welcome_rtdn_events import RTDNEventConflict

router = APIRouter()
MAX_BODY = 32768


def _process(event):
    # SQLite cannot support independent concurrent writer transactions here.
    if engine.dialect.name != "postgresql":
        raise RuntimeError("RTDN requires PostgreSQL")
    with Session(engine) as events, Session(engine) as payments:
        events.execute(text("SET LOCAL lock_timeout = '5s'"))
        return process_event(events, payments, event)


@router.post("/v1/welcome-packages/rtdn", status_code=204, include_in_schema=False)
async def welcome_rtdn_push(request: Request):
    auth = request.headers.getlist("authorization")
    await run_in_threadpool(authenticate_push, auth[0] if len(auth) == 1 else None)

    package = os.getenv("LIDYACHAT_RTDN_PACKAGE_NAME", "").strip()
    subscription = os.getenv("LIDYACHAT_RTDN_SUBSCRIPTION", "").strip()
    if not package or not subscription:
        raise HTTPException(503, "RTDN configuration unavailable")

    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > MAX_BODY:
            raise HTTPException(413, "RTDN notification too large")
        raw.extend(chunk)
    try:
        envelope = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object,
                              parse_constant=reject_constant)
        event = parse_rtdn(envelope, package, subscription)
    except (ValueError, UnicodeError, RecursionError):
        raise HTTPException(400, "Invalid RTDN notification") from None
    try:
        await run_in_threadpool(_process, event)
    except RTDNEventConflict:
        raise HTTPException(409, "Conflicting RTDN notification") from None
    except Exception:
        # Never disclose purchase tokens, database errors or Google payloads.
        raise HTTPException(503, "RTDN processing incomplete") from None
    return Response(status_code=204)
