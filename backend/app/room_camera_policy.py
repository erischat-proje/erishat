"""Room Camera V1: deterministic capacity and consent policy."""

MAX_CAMERAS = 6
MAX_GUESTS = 5
HOST_SLOT = 0

GUEST_SLOTS = tuple(range(1, MAX_CAMERAS))


class CameraDenied(PermissionError):
    pass


def layout_size(participants):
    if type(participants) is not int:
        raise ValueError("invalid_camera_count")

    if not 0 <= participants <= MAX_CAMERAS:
        raise ValueError("invalid_camera_count")

    if participants <= 1:
        return 1

    if participants == 2:
        return 2

    if participants <= 4:
        return 4

    return 6


def next_guest_slot(occupied):
    slots = tuple(occupied)

    if any(
        type(slot) is not int or
        slot not in range(MAX_CAMERAS)
        for slot in slots
    ):
        raise ValueError("invalid_camera_slot")

    if len(set(slots)) != len(slots):
        raise ValueError("duplicate_camera_slot")

    return next(
        (
            slot for slot in GUEST_SLOTS
            if slot not in slots
        ),
        None
    )


def can_manage(owner_id, actor_id):
    return bool(
        owner_id and actor_id
        and str(owner_id) == str(actor_id)
    )


def camera_allowed(
    *,
    feature_enabled,
    camera_room,
    eligible,
    live_member,
    slot_reserved,
    user_consent
):
    return all(
        value is True
        for value in (
            feature_enabled,
            camera_room,
            eligible,
            live_member,
            slot_reserved,
            user_consent
        )
    )


def require_camera_access(**conditions):
    if not camera_allowed(**conditions):
        raise CameraDenied("camera_forbidden")


def allowed_sources(
    *,
    microphone=False,
    camera=False
):
    if type(microphone) is not bool:
        raise ValueError("invalid_microphone_permission")

    if type(camera) is not bool:
        raise ValueError("invalid_camera_permission")

    result = []

    if microphone:
        result.append("MICROPHONE")

    if camera:
        result.append("CAMERA")

    return tuple(result)
