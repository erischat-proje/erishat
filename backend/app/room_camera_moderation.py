"""Owner-authorized camera broadcast moderation."""

from sqlalchemy import select

from .room_camera_models import (
    RoomCameraSlot,
    RoomCameraMicMute
)
from .room_camera_microphone import camera_mic_mode
from .room_camera_sessions import CameraSessionError
from .room_camera_reconcile import (
    camera_entitled,
    reconcile_permissions
)
from .room_sfu import load_cluster, route_room
from .room_sfu_control import (
    list_participants,
    SFUParticipantMissing
)


def require_owner(room, actor_id):
    if actor_id != room.owner_id:
        raise PermissionError(
            "camera_owner_required"
        )


def set_camera_mute(
    db, room, actor_id, target_id, muted
):
    require_owner(room, actor_id)

    if type(muted) is not bool:
        raise CameraSessionError(
            "invalid_camera_mute"
        )

    if target_id == room.owner_id:
        raise PermissionError(
            "camera_owner_protected"
        )

    if not camera_mic_mode(db, room):
        raise CameraSessionError(
            "camera_microphone_disabled"
        )

    slot = db.scalar(
        select(RoomCameraSlot)
        .where(
            RoomCameraSlot.room_id == room.id,
            RoomCameraSlot.user_id == target_id
        )
        .with_for_update()
    )

    if slot is None:
        raise CameraSessionError(
            "camera_slot_required"
        )

    row = db.get(
        RoomCameraMicMute,
        (room.id, target_id),
        populate_existing=True
    )

    if muted:
        if row is None:
            db.add(RoomCameraMicMute(
                room_id=room.id,
                user_id=target_id
            ))

        db.flush()

        node = route_room(room.id, load_cluster())

        reconcile_permissions(
            node,
            room.id,
            target_id,
            microphone_allowed=False,
            camera_allowed=camera_entitled(
                db, room, target_id
            )
        )

    elif row is not None:
        db.delete(row)
        db.flush()

    # Removing a mute never grants publication.
    return {
        "user_id": target_id,
        "microphone_muted": muted
    }


def prepare_broadcast(db, room):
    """Revoke legacy publishing before camera mode starts."""

    node = route_room(room.id, load_cluster())

    try:
        participants = list_participants(
            node, room.id
        )
    except SFUParticipantMissing:
        return 0

    count = 0

    for participant in participants:
        reconcile_permissions(
            node,
            room.id,
            participant["identity"],
            microphone_allowed=False,
            camera_allowed=False
        )

        count += 1

    return count
