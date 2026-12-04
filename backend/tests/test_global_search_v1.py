"""Global directory regression tests against isolated SQLite."""
from datetime import timedelta

from sqlalchemy.orm import Session

from backend.app.db import Base
from backend.app.models import User
from backend.app.admin_models import RoomAdminBan, UserBan
from backend.app.ban_workflow_models import UserBrowserDevice
from backend.app.discovery_live import LiveConnection, now
from backend.app.global_search import search_directory
from backend.app.platform_models import PrivateProfileSetting, UserFollow, UserPrivacy, VipStatus
from backend.app.room_models import Room
from backend.tests.test_nobility_online_api_v13 import setup


def prepare(engine, monkeypatch):
    monkeypatch.setenv("LIDYACHAT_NOBILITY_ENABLED", "false")
    Base.metadata.create_all(engine, tables=[m.__table__ for m in (RoomAdminBan, UserBan,
        UserBrowserDevice, LiveConnection, PrivateProfileSetting, UserFollow, UserPrivacy, VipStatus)])


def test_offline_id_name_location_independent(setup, monkeypatch):
    _, engine = setup
    prepare(engine, monkeypatch)
    with Session(engine) as db:
        viewer = db.get(User, "owner")
        target = db.get(User, "offline")
        found = search_directory(db, viewer, target.public_id)["items"]
        assert len(found) == 1 and found[0]["user_id"] == target.id
        assert found[0]["online"] is False
        assert search_directory(db, viewer, "OFFLINE")["items"][0]["user_id"] == target.id
        assert search_directory(db, viewer, target.public_id[:-1])["items"] == []


def test_security(setup, monkeypatch):
    _, engine = setup
    prepare(engine, monkeypatch)
    with Session(engine) as db:
        db.add(UserBan(user_id="normal", banned_by="owner", ban_type="device", active=True))
        db.commit()
        viewer = db.get(User, "owner")
        for uid in ("normal", "inactive", "ghost", "blocked", "blocker"):
            target = db.get(User, uid)
            assert search_directory(db, viewer, target.public_id)["items"] == []
            assert search_directory(db, viewer, uid)["items"] == []
        assert search_directory(db, viewer, "%%")["items"] == []
        assert search_directory(db, db.get(User, "banned"), "880000000001", "rooms")["items"] == []
        assert search_directory(db, db.get(User, "adminban"), "880000000001", "rooms")["items"] == []


def test_empty_room_and_pagination(setup, monkeypatch):
    _, engine = setup
    prepare(engine, monkeypatch)
    with Session(engine) as db:
        db.add_all([Room(id="empty"+str(i), public_id=str(881000000000+i),
                         owner_id="owner", name="Global Salon "+str(i)) for i in range(3)])
        db.commit()
        viewer = db.get(User, "owner")
        found = search_directory(db, viewer, "881000000000", "rooms")["items"]
        assert len(found) == 1 and found[0]["member_count"] == 0
        page = search_directory(db, viewer, "Global Salon", "rooms", 2)
        assert len(page["items"]) == 2 and page["has_more"] is True
        second = search_directory(db, viewer, "Global Salon", "rooms", 2, page["next_offset"])
        assert len(second["items"]) == 1 and not second["has_more"]
        assert not ({r["room_id"] for r in page["items"]} & {r["room_id"] for r in second["items"]})


def test_online_presence(setup, monkeypatch):
    _, engine = setup
    prepare(engine, monkeypatch)
    with Session(engine) as db:
        db.add(LiveConnection(id="test-online", user_id="normal", expires_at=now()+timedelta(seconds=60)))
        db.commit()
        assert search_directory(db, db.get(User, "owner"), "normal")["items"][0]["online"] is True


def test_discovery_without_location_v3(setup, monkeypatch):
    from backend.app import discovery_live as discovery
    from backend.app.platform_models import (
        UserLocation, DiscoveryPreference,
    )

    _, engine = setup
    prepare(engine, monkeypatch)

    Base.metadata.create_all(
        engine,
        tables=[
            UserLocation.__table__,
            DiscoveryPreference.__table__,
        ],
    )

    monkeypatch.setattr(
        discovery, "_welcome_key",
        lambda db, user, kind: None,
    )

    with Session(engine) as db:
        for uid in (
            "owner", "normal", "offline",
            "ghost", "blocked", "blocker",
            "inactive", "banned",
        ):
            if uid == "offline":
                continue

            db.add(LiveConnection(
                id="discovery-v3-"+uid,
                user_id=uid,
                expires_at=now()+timedelta(seconds=60),
            ))

        db.add(UserBan(
            user_id="banned",
            banned_by="owner",
            ban_type="device",
            active=True,
        ))

        db.commit()

        viewer=db.get(User,"owner")
        result=discovery.people(db,viewer)
        rows={r["user_id"]:r for r in result}

        assert "normal" in rows
        assert rows["normal"]["online"] is True
        assert rows["normal"]["distance_km"] is None
        assert rows["normal"]["city"] is None

        for uid in (
            "owner", "offline", "ghost",
            "blocked", "blocker",
            "inactive", "banned",
        ):
            assert uid not in rows,uid


def test_discovery_location_privacy_v3(setup, monkeypatch):
    from backend.app import discovery_live as discovery
    from backend.app.platform_models import (
        UserLocation, DiscoveryPreference,
    )

    _, engine=setup
    prepare(engine,monkeypatch)

    Base.metadata.create_all(
        engine,
        tables=[
            UserLocation.__table__,
            DiscoveryPreference.__table__,
        ],
    )

    monkeypatch.setattr(
        discovery,"_welcome_key",
        lambda db,user,kind:None,
    )

    with Session(engine) as db:
        db.add_all([
            UserLocation(
                user_id="owner",
                latitude=39.90,
                longitude=32.85,
                city="Ankara",
            ),
            UserLocation(
                user_id="normal",
                latitude=39.91,
                longitude=32.86,
                city="Ankara",
            ),
            LiveConnection(
                id="discovery-v3-private",
                user_id="normal",
                expires_at=now()+timedelta(seconds=60),
            ),
        ])

        db.commit()

        viewer=db.get(User,"owner")
        rows=discovery.people(db,viewer)

        assert len(rows)==1
        assert rows[0]["distance_km"] is not None

        db.add(UserPrivacy(
            user_id="normal",
            hide_location=True,
        ))

        db.commit()

        rows=discovery.people(db,viewer)

        assert len(rows)==1
        assert rows[0]["user_id"]=="normal"
        assert rows[0]["distance_km"] is None
        assert rows[0]["city"] is None


def test_discovery_followed_people_v4(setup, monkeypatch):
    from backend.app import discovery_live as d
    from backend.app.platform_models import (
        UserLocation, DiscoveryPreference,
    )

    _, engine = setup
    prepare(engine, monkeypatch)

    Base.metadata.create_all(engine, tables=[
        UserLocation.__table__,
        DiscoveryPreference.__table__,
    ])

    monkeypatch.setattr(
        d, "_welcome_key",
        lambda db, user, kind: user.frame_asset,
    )

    with Session(engine) as db:
        target = db.get(User, "normal")
        target.avatar_asset = "assets/avatar.webp"
        target.frame_asset = "assets/frame.webp"

        for uid in ("normal", "offline", "ghost",
                    "blocked", "inactive"):
            db.add(UserFollow(
                follower_id="owner",
                following_id=uid,
            ))

        db.commit()
        viewer = db.get(User, "owner")

        rows = d.people(
            db, viewer,
            online={"normal"},
            following_only=True,
        )

        found = {r["user_id"]: r for r in rows}

        assert set(found) == {"normal", "offline"}
        assert found["normal"]["online"] is True
        assert found["offline"]["online"] is False
        assert found["normal"]["is_following"] is True
        assert found["normal"]["avatar_asset"] == "assets/avatar.webp"
        assert found["normal"]["frame_asset"] == "assets/frame.webp"
        assert found["offline"]["distance_km"] is None

        row = db.query(UserFollow).filter_by(
            follower_id="owner",
            following_id="offline",
        ).one()

        db.delete(row)
        db.commit()

        rows = d.people(
            db, viewer,
            online={"normal"},
            following_only=True,
        )

        assert [r["user_id"] for r in rows] == ["normal"]


def test_discovery_followed_empty_room_v4(setup, monkeypatch):
    from backend.app import discovery_live as d
    from backend.app.room_models import (
        RoomFollow, RoomGiftEvent,
    )

    _, engine = setup
    prepare(engine, monkeypatch)

    Base.metadata.create_all(engine, tables=[
        RoomFollow.__table__,
        RoomGiftEvent.__table__,
    ])

    monkeypatch.setattr(
        d, "_welcome_key",
        lambda db, user, kind: user.frame_asset,
    )

    monkeypatch.setattr(
        d, "public_appearance",
        lambda *args: None,
    )

    with Session(engine) as db:
        target = db.get(User, "normal")
        target.avatar_asset = "assets/avatar.webp"
        target.frame_asset = "assets/frame.webp"

        db.add(Room(
            id="followed-empty",
            public_id="881000000099",
            owner_id="normal",
            name="Followed Empty Room",
        ))

        db.flush()

        db.add(RoomFollow(
            user_id="owner",
            room_id="followed-empty",
        ))

        db.commit()
        viewer = db.get(User, "owner")

        assert d.rooms(db, viewer, online=set()) == []

        rows = d.rooms(
            db, viewer,
            following=True,
            online=set(),
        )

        assert len(rows) == 1
        assert rows[0]["id"] == "followed-empty"
        assert rows[0]["member_count"] == 0
        assert rows[0]["is_following"] is True
        assert rows[0]["owner_avatar_asset"] == "assets/avatar.webp"
        assert rows[0]["owner_frame_asset"] == "assets/frame.webp"

        db.query(RoomFollow).filter_by(
            user_id="owner",
            room_id="followed-empty",
        ).delete()

        db.commit()

        assert d.rooms(
            db, viewer,
            following=True,
            online=set(),
        ) == []


def test_unicode_room_search_v11(setup, monkeypatch):
    _, engine = setup
    prepare(engine, monkeypatch)

    with Session(engine) as db:
        original = "꧁𝓛𝓲𝓭𝔂𝓪꧂"

        room = Room(
            id="unicode-room-v11",
            public_id="881000000010",
            owner_id="owner",
            name=original
        )

        db.add(room)
        db.commit()

        viewer = db.get(User, "owner")

        assert room.name_search_key == "lidya"

        for query in (
            "Lidya", "LIDYA", original,
            "881000000010"
        ):
            result = search_directory(
                db, viewer, query, "rooms"
            )["items"]

            assert any(
                x["room_id"] == room.id
                and x["name"] == original
                for x in result
            )

        room.name = "♛ 𝐄𝐟𝐬𝐚𝐧𝐞 ♛"
        db.commit()

        assert room.name_search_key == "efsane"

        result = search_directory(
            db, viewer, "Efsane", "rooms"
        )["items"]

        assert any(
            x["room_id"] == room.id
            for x in result
        )

        result = search_directory(
            db, viewer, "Lidya", "rooms"
        )["items"]

        assert not any(
            x["room_id"] == room.id
            for x in result
        )

        room.is_active = False
        db.commit()

        result = search_directory(
            db, viewer, "Efsane", "rooms"
        )["items"]

        assert not any(
            x["room_id"] == room.id
            for x in result
        )


def test_long_unicode_room_search_v13(setup, monkeypatch):
    from fastapi import HTTPException
    import pytest

    _, engine = setup
    prepare(engine, monkeypatch)

    with Session(engine) as db:
        original = "👨‍👩‍👧‍👦" * 30

        room = Room(
            id="unicode-long-v13",
            public_id="881000000011",
            owner_id="owner",
            name=original
        )

        db.add(room)
        db.commit()

        viewer = db.get(User,"owner")

        rows = search_directory(
            db,viewer,original,"rooms"
        )["items"]

        assert any(
            r["room_id"] == room.id
            and r["name"] == original
            for r in rows
        )

        room.name = "💎"
        db.commit()

        rows = search_directory(
            db,viewer,"💎","rooms"
        )["items"]

        assert any(
            r["room_id"] == room.id
            for r in rows
        )

        with pytest.raises(HTTPException):
            search_directory(
                db,viewer,"A"*257,"rooms"
            )

        with pytest.raises(HTTPException):
            search_directory(
                db,viewer,"A"*81,"people"
            )

        with pytest.raises(HTTPException):
            search_directory(
                db,viewer,"A\x00B","rooms"
            )
