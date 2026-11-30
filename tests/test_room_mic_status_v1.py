import ast
import asyncio
from pathlib import Path
from types import SimpleNamespace

import pytest

from sqlalchemy import (
    create_engine, select, String,
    Integer, Boolean,
)
from sqlalchemy.orm import (
    DeclarativeBase, Mapped,
    mapped_column, Session,
)

class Base(DeclarativeBase):
    pass

class RoomSeat(Base):
    __tablename__ = "room_seats"
    id: Mapped[int] = mapped_column(
        Integer, primary_key=True
    )
    room_id: Mapped[str] = mapped_column(String)
    user_id: Mapped[str] = mapped_column(String)
    muted: Mapped[bool] = mapped_column(Boolean)

class Socket:
    def __init__(self):
        self.state = SimpleNamespace()

@pytest.fixture
def setup():
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)

    with Session(engine) as db:
        db.add_all([
            RoomSeat(
                room_id="a",
                user_id="u1",
                muted=False,
            ),
            RoomSeat(
                room_id="a",
                user_id="u2",
                muted=True,
            ),
        ])
        db.commit()

    first, second, outsider = (
        Socket(), Socket(), Socket()
    )

    async def worker(fn, *args):
        return fn(*args)

    peers = {
        "a": {first: "u1", second: "u2"},
        "b": {outsider: "u3"},
    }

    ns = dict(
        asyncio=asyncio,
        Session=Session,
        engine=engine,
        select=select,
        RoomSeat=RoomSeat,
        room_rtc_users=peers,
        run_in_threadpool=worker,
    )

    tree = ast.parse(
        Path("backend/app/main.py").read_text()
    )

    names = {
        "_room_mic_allowed",
        "_room_mic_snapshot",
        "_room_mic_update",
    }

    nodes = [
        n for n in tree.body
        if isinstance(n, (
            ast.FunctionDef, ast.AsyncFunctionDef
        )) and n.name in names
    ]

    assert len(nodes) == 3

    exec(
        compile(
            ast.Module(
                body=nodes, type_ignores=[]
            ),
            "production-mic-functions",
            "exec",
        ),
        ns,
    )

    yield ns, first, second, outsider, peers

    engine.dispose()

def test_seat_permission(setup):
    ns, *_ = setup
    allowed = ns["_room_mic_allowed"]

    assert allowed("a", "u1")
    assert not allowed("a", "u2")
    assert not allowed("a", "u3")
    assert not allowed("b", "u1")

def test_open_close_and_repeated_state(setup):
    ns, first, *_ = setup

    async def run():
        update = ns["_room_mic_update"]
        snapshot = ns["_room_mic_snapshot"]

        assert await update(first, "a", "u1", True)

        assert snapshot("a") == [
            {"user_id": "u1", "mic_on": True}
        ]

        assert await update(first, "a", "u1", False)

        assert snapshot("a") == [
            {"user_id": "u1", "mic_on": False}
        ]

        assert not await update(
            first, "a", "u1", False
        )

    asyncio.run(run())

def test_invalid_type(setup):
    ns, first, *_ = setup

    async def run():
        for value in [
            "true", "false", 1, 0, None, {}, []
        ]:
            assert not await ns["_room_mic_update"](
                first, "a", "u1", value
            )

        assert ns["_room_mic_snapshot"]("a") == []

    asyncio.run(run())

def test_identity_and_room_isolation(setup):
    ns, first, second, outsider, _ = setup

    async def run():
        update = ns["_room_mic_update"]

        assert not await update(
            first, "a", "u2", False
        )

        assert not await update(
            outsider, "a", "u3", False
        )

        assert await update(first, "a", "u1", True)

        assert ns["_room_mic_snapshot"]("b") == []

    asyncio.run(run())

def test_moderator_mute(setup):
    ns, _, second, *_ = setup

    async def run():
        assert await ns["_room_mic_update"](
            second, "a", "u2", True
        )

        assert ns["_room_mic_snapshot"]("a") == [
            {"user_id": "u2", "mic_on": False}
        ]

    asyncio.run(run())

def test_departed_socket(setup):
    ns, first, _, _, peers = setup

    async def run():
        update = ns["_room_mic_update"]

        assert await update(first, "a", "u1", True)

        peers["a"].pop(first)

        assert ns["_room_mic_snapshot"]("a") == []

        assert not await update(
            first, "a", "u1", True
        )

    asyncio.run(run())

def test_expired_state(setup):
    ns, first, *_ = setup

    async def run():
        first.state.lidya_mic_state = (
            True,
            asyncio.get_running_loop().time()-66,
        )

        assert ns["_room_mic_snapshot"]("a") == []

    asyncio.run(run())

def test_rate_limit_preserves_immediate_off(setup):
    ns, first, *_ = setup

    async def run():
        update = ns["_room_mic_update"]

        assert await update(first, "a", "u1", True)
        assert await update(first, "a", "u1", False)

        assert not await update(
            first, "a", "u1", True
        )

        first.state.lidya_mic_checked -= 1

        assert await update(first, "a", "u1", True)

    asyncio.run(run())
