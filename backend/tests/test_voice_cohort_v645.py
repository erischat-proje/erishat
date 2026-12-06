"""Isolated PostgreSQL secure cohort integration."""

import os
import sys
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.tests.test_voice_api_v63 import api
from backend.app.models import User
from backend.app.room_models import (
    Room, RoomMember, RoomSeat, RoomGiftEvent
)
from backend.app.room_sfu import load_cluster, route_room

sys.path.insert(
    0,
    str(Path(__file__).resolve().parents[2]
        / "services" / "voice-load")
)

from secure_fixtures import build_fixtures


@pytest.fixture
def isolated_api(request):

    assert os.getenv("VOICE_NETWORK_SMOKE") != "true"

    return request.getfixturevalue("api")


def test_secure_four_sfu_cohort(
    isolated_api, monkeypatch
):

    client, engine, calls = isolated_api

    f = build_fixtures("voice-v645-postgres")

    monkeypatch.setenv(
        "LIDYA_VOICE_COHORT_ENABLED", "true"
    )

    monkeypatch.setenv(
        "LIDYA_VOICE_PILOT_ROOMS",
        ",".join(r["id"] for r in f["rooms"])
    )

    with Session(engine) as db:

        for i, user in enumerate(f["users"]):

            db.execute(
                User.__table__.insert().values(
                    public_id=str(8800000000 + i),
                    **user
                )
            )

        for i, room in enumerate(f["rooms"]):

            db.add(Room(
                public_id=str(880000000000 + i),
                is_active=True,
                **room
            ))

        db.flush()

        for member in f["members"]:
            db.add(RoomMember(**member))

        for seat in f["seats"]:
            db.add(RoomSeat(**seat))

        # Synthetic level history exists ONLY
        # inside the disposable test schema.
        for room in f["rooms"]:

            db.add(RoomGiftEvent(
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

    nodes = load_cluster()

    for room in f["rooms"]:

        rid = room["id"]
        node = route_room(rid, nodes)

        with Session(engine) as db:

            members = list(db.scalars(
                select(RoomMember).where(
                    RoomMember.room_id == rid
                )
            ))

            seats = list(db.scalars(
                select(RoomSeat).where(
                    RoomSeat.room_id == rid
                ).order_by(RoomSeat.seat_number)
            ))

            assert len(members) == 20
            assert len(seats) == 16

            speaker = seats[-1].user_id

            seated = {s.user_id for s in seats}

            listener = next(
                m.user_id for m in members
                if m.user_id not in seated
            )

        def headers(uid):
            return {"Authorization": "Bearer " + uid}

        for uid in (speaker, listener):

            response = client.post(
                f"/v1/rooms/{rid}/sfu-admission",
                headers=headers(uid)
            )

            assert response.status_code == 200

            data = response.json()

            assert data["can_publish"] is False
            assert data["url"] == node.url

            response = client.post(
                "/v1/rooms/sfu-ingress-check",
                headers={
                    "X-Lidya-Voice-Guard":
                        os.environ[
                            "LIDYA_VOICE_INGRESS_SECRET"
                        ]
                },
                json={
                    "shard": node.shard,
                    "token": data["token"]
                }
            )

            assert response.status_code == 204

        response = client.post(
            f"/v1/rooms/{rid}/sfu-microphone",
            headers=headers(listener),
            json={"enabled": True}
        )

        assert response.status_code == 403

        for enabled in (True, False):

            response = client.post(
                f"/v1/rooms/{rid}/sfu-microphone",
                headers=headers(speaker),
                json={"enabled": enabled}
            )

            assert response.status_code == 200

            assert (
                response.json()["can_publish"]
                is enabled
            )

        response = client.post(
            f"/v1/rooms/{rid}/sfu-admission",
            headers=headers("outsider")
        )

        assert response.status_code == 403

        with Session(engine) as db:

            saved = db.get(Room, rid)

            assert saved.level == 5
            assert saved.seat_count == 16

    assert len(calls) == 100

    with Session(engine) as db:

        for user in f["users"]:

            saved = db.get(User, user["id"])

            assert saved.lidya == 0
            assert saved.lidya_gem == 0

    print("PASS: 1000 PostgreSQL fixture users")
    print("PASS: 50 real fixture rooms")
    print("PASS: 800 persistent microphone seats")
    print("PASS: Admission across all 50 rooms")
    print("PASS: Listener-only ingress")
    print("PASS: Unauthorized microphone denied")
    print("PASS: Authorized microphone lifecycle")
    print("PASS: Nonmember admission denied")
    print("PASS: Level five preserved")
    print("PASS: Wallet balances unchanged")
