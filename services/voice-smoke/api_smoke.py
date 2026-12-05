import asyncio
import os
import math

from array import array
from contextlib import contextmanager

import pytest

from aiohttp import web
from livekit import rtc
from sqlalchemy.orm import Session, sessionmaker

from backend.tests import test_voice_api_v63 as t
from backend.app import db
from backend.app import room_sfu_control as control
from backend.app import room_sfu_reconcile as reconcile

ROOM="room-test-5"


async def main():

    assert os.getenv(
        "RAILWAY_ENVIRONMENT_NAME"
    )=="staging"

    assert os.getenv(
        "VOICE_NETWORK_SMOKE"
    )=="true"

    with pytest.MonkeyPatch.context() as mp:

        with contextmanager(t.api.__wrapped__)(mp) as fixture:

            client,engine,_=fixture

            mp.setattr(db,"engine",engine)
            mp.setattr(
                db,"SessionLocal",
                sessionmaker(bind=engine)
            )

            node=t.route_room(
                ROOM,t.load_cluster()
            )

            assert node.shard=="a"

            async def authorize(request):

                try:

                    payload=await request.json()

                    response=await asyncio.to_thread(
                        client.post,
                        "/v1/rooms/sfu-ingress-check",
                        json=payload,
                        headers={
                            "X-Lidya-Voice-Guard":
                            request.headers.get(
                                "X-Lidya-Voice-Guard",""
                            )
                        }
                    )

                    return web.Response(
                        status=response.status_code
                    )

                except Exception:

                    return web.Response(status=403)

            app=web.Application(
                client_max_size=16384
            )

            app.router.add_post(
                "/v1/rooms/sfu-ingress-check",
                authorize
            )

            runner=web.AppRunner(
                app,access_log=None
            )

            await runner.setup()

            speaker=rtc.Room()
            listener=rtc.Room()

            stream=None
            source=None
            received=asyncio.Event()

            @listener.on("track_subscribed")
            def subscribed(track,publication,participant):

                nonlocal stream

                if participant.identity=="speaker":
                    stream=rtc.AudioStream(track)
                    received.set()

            try:

                await web.TCPSite(
                    runner,"0.0.0.0",
                    int(os.environ["PORT"])
                ).start()

                assert t.admit(
                    client,"outsider"
                ).status_code==403

                for room,uid in (
                    (speaker,"speaker"),
                    (listener,"listener")
                ):

                    result=await asyncio.to_thread(
                        t.admit,client,uid
                    )

                    assert result.status_code==200

                    data=result.json()

                    assert data["can_publish"] is False

                    await asyncio.wait_for(
                        room.connect(
                            data["url"],
                            data["token"]
                        ),35
                    )

                print("PASS: Actual API admission and SFU ingress")

                result=await asyncio.to_thread(
                    t.mic,client,"listener",True
                )

                assert result.status_code==403

                result=await asyncio.to_thread(
                    t.mic,client,"speaker",True
                )

                assert result.status_code==200

                await asyncio.sleep(1)

                source=rtc.AudioSource(48000,1)

                track=rtc.LocalAudioTrack.create_audio_track(
                    "voice-test",source
                )

                await asyncio.wait_for(
                    speaker.local_participant.publish_track(
                        track,
                        rtc.TrackPublishOptions(
                            source=rtc.TrackSource.SOURCE_MICROPHONE
                        )
                    ),25
                )

                frame=rtc.AudioFrame(
                    data=array("h",[
                        int(3500*math.sin(
                            2*math.pi*440*i/48000
                        ))
                        for i in range(960)
                    ]).tobytes(),
                    sample_rate=48000,
                    num_channels=1,
                    samples_per_channel=960
                )

                async def send():

                    for _ in range(150):

                        await source.capture_frame(frame)

                        await asyncio.sleep(.02)

                async def receive():

                    await received.wait()

                    count=0

                    async for event in stream:

                        if any(event.frame.data):
                            count+=1

                        if count>=10:
                            return count

                await asyncio.wait_for(
                    asyncio.gather(send(),receive()),
                    25
                )

                print("PASS: Actual non-silent audio received")

                result=await asyncio.to_thread(
                    t.mic,client,"speaker",False
                )

                assert result.status_code==200

                async def until(check):

                    for _ in range(30):

                        if await asyncio.to_thread(check):
                            return

                        await asyncio.sleep(.5)

                    raise RuntimeError(
                        "Voice verification deadline"
                    )

                def revoked():

                    info=control.get_participant(
                        node,ROOM,"speaker"
                    )

                    return (
                        info.get("permission",{}).get(
                            "canPublish",False
                        ) is False
                        and not info.get("tracks")
                    )

                await until(revoked)

                print("PASS: Actual API microphone revocation")

                with Session(engine) as session:

                    session.add(t.RoomBan(
                        room_id=ROOM,
                        user_id="speaker",
                        banned_by="owner"
                    ))

                    session.commit()

                result=await asyncio.to_thread(
                    reconcile.sweep
                )

                assert result["errors"]==0
                assert result["removed"]==1

                await until(lambda:{
                    item["identity"]
                    for item in control.list_participants(
                        node,ROOM
                    )
                }=={"listener"})

                print("PASS: Real PostgreSQL ban disconnect")
                print("PASS: Independent listener preserved")
                print("VOICE_API_NETWORK_PASS")

            finally:

                if stream:
                    await stream.aclose()

                await asyncio.gather(
                    speaker.disconnect(),
                    listener.disconnect(),
                    return_exceptions=True
                )

                if source:
                    await source.aclose()

                await runner.cleanup()


if __name__=="__main__":

    asyncio.run(main())
