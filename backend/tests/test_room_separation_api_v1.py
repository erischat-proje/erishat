import os
from concurrent.futures import ThreadPoolExecutor

import pytest

from fastapi import (
    FastAPI, APIRouter, Depends,
    Header, HTTPException,
)
from fastapi.testclient import TestClient

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from backend.app import room_routes as routes
from backend.app.db import Base, get_db
from backend.app.models import User
from backend.app.admin_models import AdminRole
from backend.app.room_models import (
    Room, RoomSeat, RoomMember, RoomModerator,
)
from backend.app.relationship_models import (
    Couple, CoupleRoom,
)
from backend.app.system_data import RoomIdRegistry

PG = os.getenv("ROOM_SEPARATION_PG_TEST") == "1"

@pytest.fixture
def api(tmp_path, monkeypatch):
    url = (
        "postgresql+psycopg://room_test:room_test"
        "@127.0.0.1:55443/room_separation_test"
        if PG else
        f"sqlite:///{tmp_path}/room-test.db"
    )

    engine = create_engine(url)

    tables = [
        model.__table__ for model in (
            User, AdminRole, Room, RoomSeat,
            RoomMember, RoomModerator,
            Couple, CoupleRoom, RoomIdRegistry,
        )
    ]

    Base.metadata.create_all(engine, tables=tables)

    with Session(engine) as db:
        for i, uid in enumerate(
            ("male", "female", "other")
        ):
            # Seed isolated fixture users without triggering
            # unrelated financial ORM lifecycle events.
            db.execute(
                User.__table__.insert().values(
                    id=uid,
                    public_id=str(9000000000+i),
                    nickname=uid,
                    is_active=True,
                    lidya=0,
                    lidya_gem=0,
                )
            )

        db.flush()

        db.add(Room(
            id="couple_existing",
            public_id="123456789012",
            owner_id="male",
            name="Couple",
            is_active=True,
        ))

        db.add(Couple(
            id="house",
            male_id="male",
            female_id="female",
            active=True,
        ))

        db.flush()

        db.add(CoupleRoom(
            couple_id="house",
            room_id="couple_existing",
        ))

        db.add(RoomModerator(
            room_id="couple_existing",
            user_id="female",
        ))

        db.commit()

    def session():
        with Session(engine) as db:
            yield db

    def auth(
        db: Session = Depends(get_db),
        authorization: str | None = Header(None),
    ):
        uid = (authorization or "").removeprefix(
            "Bearer "
        )

        user = db.get(User, uid)

        if user is None:
            raise HTTPException(401)

        return user

    # Isolate visual rendering and system logging.
    # Creation, seat allocation and queries are real.
    def view(db, room, user):
        house = routes.couple_gifts.room_house(
            db, room.id
        )
        return {
            "id": room.id,
            "is_owner": (
                room.owner_id == user.id or
                bool(house and house.active and
                     user.id in (
                         house.male_id,
                         house.female_id
                     ))
            ),
            "member_count": 1,
        }

    monkeypatch.setattr(
        routes, "router",
        APIRouter(prefix="/v1/rooms")
    )

    for key in (
        "_room_auth_impl",
        "_room_disconnect_user",
        "_room_live_control",
    ):
        monkeypatch.setattr(
            routes, key, getattr(routes, key)
        )

    monkeypatch.setattr(routes, "room_view", view)
    monkeypatch.setattr(
        routes, "record", lambda *a, **k: None
    )

    routes.register_room_auth(auth)

    app = FastAPI()
    app.dependency_overrides[get_db] = session
    app.include_router(routes.router)

    try:
        with TestClient(app) as client:
            yield client, engine
    finally:
        Base.metadata.drop_all(engine, tables=tables)
        engine.dispose()

def headers(uid):
    return {"Authorization": f"Bearer {uid}"}

def create(client, uid):
    return client.post(
        "/v1/rooms",
        json={"name": "Normal odam"},
        headers=headers(uid),
    )

def mine(client, uid):
    r = client.get(
        "/v1/rooms/me/rooms",
        headers=headers(uid),
    )
    assert r.status_code == 200, r.text
    return r.json()

@pytest.mark.parametrize("uid", ["male", "female"])
def test_personal_creation(api, uid):
    client, engine = api

    r = create(client, uid)
    assert r.status_code == 201, r.text

    rid = r.json()["id"]
    assert rid.startswith("room_")

    rows = mine(client, uid)
    assert rows[0]["id"] == rid
    assert {x["id"] for x in rows} == {
        rid, "couple_existing"
    }

    assert create(client, uid).status_code == 409

    with Session(engine) as db:
        assert db.get(Room, "couple_existing")
        assert db.get(CoupleRoom, "house")
        assert len(list(db.scalars(
            select(RoomSeat).where(
                RoomSeat.room_id == rid
            )
        ))) == 12

def test_other_user_privacy(api):
    client, _ = api
    assert mine(client, "other") == []
    assert create(client, "other").status_code == 201

def test_unauthenticated(api):
    client, _ = api
    assert client.post(
        "/v1/rooms", json={"name": "Test"}
    ).status_code == 401

def test_discovery_keeps_both_rooms(api):
    client, engine = api

    r = create(client, "male")
    assert r.status_code == 201, r.text
    rid = r.json()["id"]

    with Session(engine) as db:
        db.get(Room, rid).is_active = True
        db.commit()

    result = client.get(
        "/v1/rooms", headers=headers("male")
    )
    assert result.status_code == 200, result.text
    assert {x["id"] for x in result.json()} == {
        rid, "couple_existing"
    }

@pytest.mark.skipif(not PG, reason="PostgreSQL only")
def test_concurrent_creation(api):
    client, engine = api

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(
            lambda _: create(client, "male"),
            range(2),
        ))

    assert sorted(r.status_code for r in results) == [
        201, 409
    ]

    with Session(engine) as db:
        rows = list(db.scalars(
            select(Room).where(
                Room.owner_id == "male",
                *routes.personal_room_filter(),
            )
        ))
        assert len(rows) == 1
