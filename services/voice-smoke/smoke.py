"""Actual media-control verification against a staging SFU."""

import asyncio
import os
import uuid

from livekit import rtc

from app.room_sfu import SFU, listener_token
from app import room_sfu_control as control


async def main(
    node=None,
    room_id=None,
    speaker_id=None,
    listener_id=None
):

    if node is None:
        node = SFU(
            "a",
            os.environ["LOAD_SFU_URL"],
            os.environ["LIVEKIT_API_KEY"],
            os.environ["LIVEKIT_API_SECRET"]
        )

    room_id = room_id or "smoke-" + uuid.uuid4().hex
    speaker_id = speaker_id or "speaker-" + uuid.uuid4().hex
    listener_id = listener_id or "listener-" + uuid.uuid4().hex

    speaker = rtc.Room()
    listener = rtc.Room()

    source = None

    async def call(fn, *args):
        return await asyncio.to_thread(
            fn, node, room_id, *args
        )

    async def until(fn, predicate, label):

        deadline = (
            asyncio.get_running_loop().time() + 20
        )

        while True:

            result = await fn()

            if predicate(result):
                print("PASS:", label, flush=True)
                return result

            if asyncio.get_running_loop().time() >= deadline:
                raise RuntimeError(label)

            await asyncio.sleep(0.5)

    def can_publish(participant):

        permission = participant.get("permission")

        if not isinstance(permission, dict):
            raise RuntimeError("Missing participant permission")

        return permission.get(
            "canPublish",
            permission.get("can_publish", False)
        ) is True

    async def speaker_info():
        return await call(
            control.get_participant, speaker_id
        )

    async def participants():
        return await call(control.list_participants)

    try:

        for room, identity in (
            (speaker, speaker_id),
            (listener, listener_id)
        ):

            await asyncio.wait_for(
                room.connect(
                    node.url,
                    listener_token(
                        node, room_id, identity
                    ),
                    rtc.RoomOptions(
                        auto_subscribe=True,
                        single_peer_connection=True
                    )
                ),
                timeout=35
            )

        await until(
            participants,
            lambda rows: {
                p["identity"] for p in rows
            } == {speaker_id, listener_id},
            "Two isolated participants connected"
        )

        info = await speaker_info()

        assert not can_publish(info)
        assert not info.get("tracks")

        print("PASS: Initial microphone disabled")

        await call(
            control.set_microphone,
            speaker_id,
            True
        )

        await until(
            speaker_info,
            can_publish,
            "Server microphone grant"
        )

        await asyncio.sleep(1)

        source = rtc.AudioSource(
            48000, 1, queue_size_ms=200
        )

        track = rtc.LocalAudioTrack.create_audio_track(
            "smoke-audio", source
        )

        publication = await asyncio.wait_for(
            speaker.local_participant.publish_track(
                track,
                rtc.TrackPublishOptions(
                    source=rtc.TrackSource.SOURCE_MICROPHONE
                )
            ),
            timeout=25
        )

        assert publication.sid

        frame = rtc.AudioFrame(
            data=bytes(1920),
            sample_rate=48000,
            num_channels=1,
            samples_per_channel=960
        )

        for _ in range(50):
            await source.capture_frame(frame)
            await asyncio.sleep(0.02)

        await until(
            speaker_info,
            lambda p: any(
                t.get("sid") == publication.sid
                for t in p.get("tracks", [])
            ),
            "Actual microphone publication"
        )

        await call(
            control.set_microphone,
            speaker_id,
            False
        )

        await until(
            speaker_info,
            lambda p: (
                not can_publish(p)
                and not p.get("tracks")
            ),
            "Server revocation removes publication"
        )

        await until(
            participants,
            lambda rows: {
                p["identity"] for p in rows
            } == {speaker_id, listener_id},
            "Both participants remain connected"
        )

        await call(
            control.remove_participant,
            speaker_id
        )

        await until(
            participants,
            lambda rows: {
                p["identity"] for p in rows
            } == {listener_id},
            "Server removes targeted participant"
        )

        print("PASS: Independent listener preserved")
        print("VOICE_CONTROL_SMOKE_PASS", flush=True)

    finally:

        for room in (speaker, listener):

            try:
                await asyncio.wait_for(
                    room.disconnect(), timeout=10
                )
            except Exception:
                pass

        if source is not None:
            try:
                await source.aclose()
            except Exception:
                pass


if __name__ == "__main__":

    try:
        asyncio.run(main())

    except Exception as exc:
        print(
            "VOICE_CONTROL_SMOKE_FAILED",
            type(exc).__name__,
            flush=True
        )
        raise SystemExit(1)
