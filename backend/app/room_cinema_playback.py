"""Server-authoritative cinema playback transitions."""

from dataclasses import dataclass

from .room_cinema_core import (
    playback_position,
    validate_position,
    validate_video_id,
)


MAX_REVISION = (1 << 63) - 1


@dataclass(frozen=True)
class PlaybackState:
    video_id: str | None
    position: float
    playing: bool
    updated_at: float
    revision: int
    duration_seconds: int | None = None


def initial_state(server_now):
    playback_position(
        0, server_now, server_now, False
    )

    return PlaybackState(
        video_id=None,
        position=0.0,
        playing=False,
        updated_at=float(server_now),
        revision=0,
    )


def snapshot(state, server_now):
    position = playback_position(
        state.position,
        state.updated_at,
        server_now,
        state.playing,
    )

    if state.duration_seconds is not None:
        position = min(
            position, state.duration_seconds
        )

    ended = (
        state.video_id is not None
        and state.duration_seconds is not None
        and position >= state.duration_seconds
    )

    return {
        "duration_seconds": state.duration_seconds,
        "ended": ended,
        "video_id": state.video_id,
        "position": position,
        "playing": state.playing and not ended,
        "server_now": float(server_now),
        "revision": state.revision,
    }


def transition(
    state,
    *,
    action,
    expected_revision,
    server_now,
    video_id=None,
    position=None,
    duration_seconds=None,
):
    if (
        type(expected_revision) is not int
        or expected_revision != state.revision
    ):
        raise ValueError("cinema_stale_revision")

    if state.revision >= MAX_REVISION:
        raise ValueError("cinema_revision_exhausted")

    if action not in (
        "load", "play", "pause", "seek", "clear"
    ):
        raise ValueError("cinema_invalid_action")

    if action != "load" and video_id is not None:
        raise ValueError("cinema_unexpected_video")

    if action != "seek" and position is not None:
        raise ValueError("cinema_unexpected_position")

    if action == "load":
        if (
            type(duration_seconds) is not int
            or not 1 <= duration_seconds <= 86400
        ):
            raise ValueError("cinema_invalid_duration")

    elif duration_seconds is not None:
        raise ValueError("cinema_invalid_duration")

    view = snapshot(state, server_now)
    current = view["position"]

    now = max(
        float(server_now),
        state.updated_at,
    )

    selected = state.video_id
    playing = view["playing"]
    duration = state.duration_seconds

    if action == "load":
        selected = validate_video_id(video_id)
        duration = duration_seconds
        current = 0.0
        playing = False

    elif action == "clear":
        selected = None
        duration = None
        current = 0.0
        playing = False

    else:
        if selected is None:
            raise ValueError("cinema_no_video")

        if action == "play":
            if view["ended"]:
                current = 0.0

            playing = True

        elif action == "pause":
            playing = False

        elif action == "seek":
            current = validate_position(position)

            if duration is None or current > duration:
                raise ValueError(
                    "cinema_position_past_end"
                )

            if current == duration:
                playing = False

    return PlaybackState(
        video_id=selected,
        position=current,
        playing=playing,
        updated_at=now,
        revision=state.revision + 1,
        duration_seconds=duration,
    )
