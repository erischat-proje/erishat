import os
import json
import uuid

import pytest

from fastapi import (
    FastAPI, APIRouter, Depends,
    Header, HTTPException
)
from fastapi.testclient import TestClient

from sqlalchemy import create_engine, text, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from backend.app import room_routes as routes
from backend.app import room_sfu_control as control
from backend.app.db import Base, get_db
from backend.app.models import User
from backend.app.room_models import (
    Room, RoomMember, RoomSeat,
    RoomBan, RoomGiftEvent, RoomMusic
)
from backend.app.admin_models import (
    AdminRole, UserBan, RoomAdminBan
)
from backend.app.ban_workflow_models import (
    BanPresence, UserBrowserDevice
)
from backend.app.support_models import SupportAgent
from backend.app.room_ban_models import RoomUserBan
from backend.app.platform_models import UserBlock
from backend.app.relationship_models import Couple, CoupleRoom
from backend.app.room_sfu import (
    load_cluster, route_room
)


@pytest.fixture
def api(monkeypatch):

    raw=os.environ["VOICE_TEST_DATABASE_URL"]

    url=make_url(raw)

    network=os.getenv("VOICE_NETWORK_SMOKE")=="true"

    if network:

        assert os.getenv(
            "RAILWAY_ENVIRONMENT_NAME"
        )=="staging"

        assert os.getenv(
            "RAILWAY_SERVICE_NAME"
        )=="lidyachat-voice-control-smoke"

        assert url.host=="postgres-arly.railway.internal"

        url=url.set(drivername="postgresql+psycopg")

    else:

        assert url.host in (
            "localhost","127.0.0.1"
        )

        assert url.database=="lidyachat_voice_test"
    assert url.drivername.startswith("postgresql")

    schema="voice_"+uuid.uuid4().hex[:12]

    engine=create_engine(
        url,
        connect_args={
            "options":f"-c search_path={schema}"
        }
    )

    with engine.begin() as conn:
        conn.execute(text(
            f'CREATE SCHEMA "{schema}"'
        ))

    scoped=engine.execution_options(
        schema_translate_map={None:schema}
    )

    try:

        models=(
            User, Room, RoomMember,
            RoomSeat, RoomBan, RoomGiftEvent,
            RoomMusic, AdminRole, UserBan,
            RoomAdminBan, BanPresence,
            UserBrowserDevice, SupportAgent,
            RoomUserBan, UserBlock,
            Couple, CoupleRoom
        )

        Base.metadata.create_all(
            scoped,
            tables=[
                m.__table__ for m in models
            ]
        )

        with Session(scoped) as db:

            for i,uid in enumerate(
                ("owner","speaker","listener","outsider")
            ):

                db.execute(
                    User.__table__.insert().values(
                        id=uid,
                        public_id=str(9900000000+i),
                        nickname=uid,
                        is_active=True,
                        lidya=0,
                        lidya_gem=0
                    )
                )

            db.add(Room(
                id="room-test-5",
                public_id="123456789012",
                owner_id="owner",
                name="Voice test",
                is_active=True
            ))

            db.flush()

            for uid in (
                "owner","speaker","listener"
            ):

                db.add(RoomMember(
                    room_id="room-test-5",
                    user_id=uid
                ))

            for number in range(1,13):

                db.add(RoomSeat(
                    room_id="room-test-5",
                    seat_number=number,
                    user_id=(
                        "speaker"
                        if number==1 else None
                    ),
                    locked=False,
                    muted=False
                ))

            db.commit()

        env={
            "LIDYA_VOICE_CLIENT_ENABLED":"true",
            "LIDYA_VOICE_PILOT_ENABLED":"true",
            "LIDYA_VOICE_LIFECYCLE_ENABLED":"true",
            "LIDYA_VOICE_RECONCILE_ENABLED":"true",
            "LIDYA_VOICE_MIC_CONTROL_ENABLED":"true",
            "LIDYA_VOICE_PILOT_ROOMS":"room-test-5",
            "LIDYA_VOICE_PILOT_USERS":
                "owner,speaker,listener,outsider",
            "LIDYA_VOICE_SFU_SHARDS":"abcd",
            "LIDYA_VOICE_INGRESS_SECRET":
                "synthetic-test-guard-secret-0123456789",
            "LIDYA_VOICE_SFU_CONFIG":json.dumps({
                shard:{
                    "url":
                        f"wss://test-{shard}.up.railway.app",
                    "key":f"test-key-{shard}",
                    "secret":shard*40
                }
                for shard in "abcd"
            })
        }

        if network:

            url=os.environ["LOAD_SFU_URL"]

            assert url==(
                "wss://lidyachat-voice-sfu-e-staging.up.railway.app"
            )

            config=json.loads(
                env["LIDYA_VOICE_SFU_CONFIG"]
            )

            config["a"]={
                "url":url,
                "key":os.environ["LIVEKIT_API_KEY"],
                "secret":os.environ["LIVEKIT_API_SECRET"]
            }

            env["LIDYA_VOICE_SFU_CONFIG"]=json.dumps(config)

            env["LIDYA_VOICE_INGRESS_SECRET"]=os.environ[
                "LIDYA_VOICE_INGRESS_SECRET"
            ]

        for key,value in env.items():
            monkeypatch.setenv(key,value)

        calls=[]

        def microphone(node,rid,uid,enabled):

            calls.append((rid,uid,enabled))

            return {
                "identity":uid,
                "permission":{
                    "canPublish":enabled
                }
            }

        if not network:

            monkeypatch.setattr(
                control,
                "set_microphone",
                microphone
            )

        def session():
            with Session(scoped) as db:
                yield db

        def auth(
            db:Session=Depends(get_db),
            authorization:str=Header(default="")
        ):

            if not authorization.startswith("Bearer "):
                raise HTTPException(401)

            user=db.get(User,authorization[7:])

            if not user:
                raise HTTPException(401)

            return user

        monkeypatch.setattr(
            routes,"router",
            APIRouter(prefix="/v1/rooms")
        )

        for key in (
            "_room_auth_impl",
            "_room_disconnect_user",
            "_room_live_control"
        ):

            monkeypatch.setattr(
                routes,key,getattr(routes,key)
            )

        routes.register_room_auth(auth)

        app=FastAPI()
        app.dependency_overrides[get_db]=session
        app.include_router(routes.router)

        with TestClient(app) as client:
            yield client,scoped,calls

    finally:

        with engine.begin() as conn:
            conn.execute(text(
                f'DROP SCHEMA "{schema}" CASCADE'
            ))

        engine.dispose()


def headers(uid):
    return {"Authorization":"Bearer "+uid}


def admit(client,uid):

    return client.post(
        "/v1/rooms/room-test-5/sfu-admission",
        headers=headers(uid)
    )


def mic(client,uid,enabled):

    return client.post(
        "/v1/rooms/room-test-5/sfu-microphone",
        headers=headers(uid),
        json={"enabled":enabled}
    )


def ingress(client,token):

    node=route_room(
        "room-test-5",load_cluster()
    )

    return client.post(
        "/v1/rooms/sfu-ingress-check",
        headers={
            "X-Lidya-Voice-Guard":
                os.environ[
                    "LIDYA_VOICE_INGRESS_SECRET"
                ]
        },
        json={
            "shard":node.shard,
            "token":token
        }
    )


def test_listener_admission(api):

    client,db,calls=api

    response=admit(client,"listener")

    assert response.status_code==200,response.text

    data=response.json()

    assert data["provider"]=="livekit"
    assert data["can_publish"] is False
    assert ingress(client,data["token"]).status_code==204
    assert not calls


def test_nonmember_denied(api):

    client,db,calls=api

    assert admit(
        client,"outsider"
    ).status_code==403

    assert not calls


def test_microphone_authority(api):

    client,db,calls=api

    assert mic(
        client,"listener",True
    ).status_code==403

    assert not calls

    assert mic(
        client,"speaker",True
    ).status_code==200

    assert calls==[
        ("room-test-5","speaker",True)
    ]

    assert mic(
        client,"speaker",False
    ).status_code==200

    assert calls[-1]==(
        "room-test-5","speaker",False
    )


def test_muted_denied(api):

    client,engine,calls=api

    with Session(engine) as db:

        seat=db.scalar(select(RoomSeat).where(
            RoomSeat.room_id=="room-test-5",
            RoomSeat.seat_number==1
        ))

        seat.muted=True
        db.commit()

    assert mic(
        client,"speaker",True
    ).status_code==403

    assert not calls


def test_room_ban_invalidates_token(api):

    client,engine,calls=api

    response=admit(client,"speaker")

    assert response.status_code==200

    token=response.json()["token"]

    with Session(engine) as db:

        db.add(RoomBan(
            room_id="room-test-5",
            user_id="speaker",
            banned_by="owner"
        ))

        db.commit()

    assert ingress(
        client,token
    ).status_code==403

    assert mic(
        client,"speaker",True
    ).status_code==403

    assert not calls


def test_ghost_membership_denied(api):

    client,engine,calls=api

    with Session(engine) as db:

        member=db.scalar(
            select(RoomMember).where(
                RoomMember.room_id=="room-test-5",
                RoomMember.user_id=="speaker"
            )
        )

        member.ghost=True
        db.commit()

    assert admit(
        client,"speaker"
    ).status_code==403

    assert not calls


def test_legacy_signaling_isolation(api):

    client,db,calls=api

    assert client.get(
        "/v1/rooms/room-test-5/rtc-signals",
        headers=headers("speaker")
    ).status_code==409


def test_emergency_disable(api,monkeypatch):

    client,db,calls=api

    monkeypatch.setenv(
        "LIDYA_VOICE_PILOT_ENABLED","false"
    )

    assert admit(
        client,"speaker"
    ).status_code==404

    assert not calls
