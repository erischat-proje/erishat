"""Room camera reservations."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4
from sqlalchemy import select, update, or_, func

from .room_camera_models import (
    RoomCameraSettings,
    RoomCameraSlot,
    RoomCameraRequest
)
from .room_camera_policy import (
    HOST_SLOT,
    MAX_CAMERAS,
    layout_size,
    next_guest_slot,
    can_manage
)

REQUEST_TTL = 60
MAX_PENDING_REQUESTS = 30


class CameraSessionError(ValueError):
    pass


def now():
    return datetime.now(timezone.utc)


def require_mode(db, room):
    row = db.get(RoomCameraSettings, room.id)
    if not row or not row.enabled:
        raise CameraSessionError(
            "camera_mode_required"
        )
    return row


def slots(db, room):
    return list(db.scalars(
        select(RoomCameraSlot)
        .where(RoomCameraSlot.room_id == room.id)
        .order_by(RoomCameraSlot.slot_number)
    ))


def slot_view(row):
    return {
        "slot_number": row.slot_number,
        "user_id": row.user_id,
        "camera_enabled": bool(row.camera_enabled),
        "is_host": row.slot_number == HOST_SLOT
    }


def reserve_host(db, room, actor_id):
    require_mode(db, room)

    if not can_manage(room.owner_id, actor_id):
        raise PermissionError(
            "camera_owner_required"
        )

    row = db.get(
        RoomCameraSlot, (room.id, HOST_SLOT)
    )

    if row:
        if row.user_id != actor_id:
            raise CameraSessionError(
                "invalid_camera_host"
            )
        return slot_view(row)

    row = RoomCameraSlot(
        room_id=room.id,
        slot_number=HOST_SLOT,
        user_id=actor_id,
        camera_enabled=False
    )

    db.add(row)
    db.flush()
    return slot_view(row)


def require_host(db, room):
    row = db.get(
        RoomCameraSlot, (room.id, HOST_SLOT)
    )

    if not row or row.user_id != room.owner_id:
        raise CameraSessionError(
            "camera_host_required"
        )

    return row


def request_view(row):
    return {
        "id": row.id,
        "kind": row.kind,
        "status": row.status,
        "requester_id": row.requester_id,
        "recipient_id": row.recipient_id,
        "expires_at": row.expires_at.isoformat()
    }


def expire_requests(db, room):
    db.execute(
        update(RoomCameraRequest)
        .where(
            RoomCameraRequest.room_id == room.id,
            RoomCameraRequest.status == "pending",
            RoomCameraRequest.expires_at <= now()
        )
        .values(
            status="expired",
            decided_at=now()
        )
        .execution_options(
            synchronize_session="fetch"
        )
    )


def create_request(
    db, room, actor_id, target_id, kind
):
    config = require_mode(db, room)
    require_host(db, room)

    if not actor_id or not target_id or actor_id == target_id:
        raise CameraSessionError("invalid_camera_target")

    if kind == "invite":
        if actor_id != room.owner_id:
            raise PermissionError("camera_owner_required")
        guest_id = target_id

    elif kind == "join":
        if target_id != room.owner_id:
            raise PermissionError("camera_owner_required")
        if not config.requests_enabled:
            raise CameraSessionError("camera_requests_disabled")
        guest_id = actor_id

    else:
        raise CameraSessionError("invalid_camera_request")

    occupied = slots(db, room)

    if any(row.user_id == guest_id for row in occupied):
        raise CameraSessionError("camera_already_reserved")

    if next_guest_slot(row.slot_number for row in occupied) is None:
        raise CameraSessionError("camera_room_full")

    expire_requests(db, room)

    previous = db.scalar(
        select(RoomCameraRequest)
        .where(
            RoomCameraRequest.room_id == room.id,
            RoomCameraRequest.status == "pending",
            or_(
                (RoomCameraRequest.requester_id == actor_id)
                & (RoomCameraRequest.recipient_id == target_id),
                (RoomCameraRequest.requester_id == target_id)
                & (RoomCameraRequest.recipient_id == actor_id)
            )
        )
        .limit(1)
    )

    if previous:
        if previous.requester_id == actor_id and previous.kind == kind:
            return request_view(previous)

        raise CameraSessionError("camera_request_already_pending")

    count = db.scalar(
        select(func.count())
        .select_from(RoomCameraRequest)
        .where(
            RoomCameraRequest.room_id == room.id,
            RoomCameraRequest.status == "pending"
        )
    )

    if count >= MAX_PENDING_REQUESTS:
        raise CameraSessionError("camera_pending_limit")

    created = now()

    row = RoomCameraRequest(
        id=uuid4().hex,
        room_id=room.id,
        requester_id=actor_id,
        recipient_id=target_id,
        kind=kind,
        status="pending",
        created_at=created,
        expires_at=created + timedelta(seconds=REQUEST_TTL)
    )

    db.add(row)
    db.flush()

    return request_view(row)


def get_request(db, room, request_id):
    row = db.scalar(
        select(RoomCameraRequest)
        .where(
            RoomCameraRequest.id == request_id,
            RoomCameraRequest.room_id == room.id
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )

    if row is None:
        raise CameraSessionError("camera_request_not_found")

    return row


def decide_request(
    db, room, actor_id, request_id, accept
):
    config = require_mode(db, room)

    if type(accept) is not bool:
        raise CameraSessionError("invalid_camera_decision")

    row = get_request(db, room, request_id)

    if row.recipient_id != actor_id:
        raise PermissionError("camera_recipient_required")

    expire_requests(db, room)
    db.refresh(row)

    if row.status != "pending":
        raise CameraSessionError("camera_request_not_pending")

    if not accept:
        row.status = "rejected"
        row.decided_at = now()
        db.flush()
        return request_view(row)

    require_host(db, room)

    if row.kind == "invite":
        if row.requester_id != room.owner_id:
            raise PermissionError("camera_invalid_invite")
        guest_id = row.recipient_id

    elif row.kind == "join":
        if row.recipient_id != room.owner_id:
            raise PermissionError("camera_invalid_join")
        if not config.requests_enabled:
            raise CameraSessionError("camera_requests_disabled")
        guest_id = row.requester_id

    else:
        raise CameraSessionError("invalid_camera_request")

    if guest_id == room.owner_id:
        raise CameraSessionError("camera_invalid_guest")

    occupied = slots(db, room)

    if any(item.user_id == guest_id for item in occupied):
        raise CameraSessionError("camera_already_reserved")

    number = next_guest_slot(
        item.slot_number for item in occupied
    )

    if number is None:
        raise CameraSessionError("camera_room_full")

    slot = RoomCameraSlot(
        room_id=room.id,
        slot_number=number,
        user_id=guest_id,
        camera_enabled=False
    )

    db.add(slot)

    row.status = "accepted"
    row.decided_at = now()

    db.flush()

    return {
        **request_view(row),
        "slot": slot_view(slot)
    }


def release_slot(db, room, actor_id, target_id):
    require_mode(db, room)

    if actor_id != target_id and actor_id != room.owner_id:
        raise PermissionError("camera_remove_forbidden")

    occupied = slots(db, room)

    selected = next(
        (row for row in occupied if row.user_id == target_id),
        None
    )

    if selected is None:
        return {"released": False}

    host_ended = selected.slot_number == HOST_SLOT
    removing = occupied if host_ended else [selected]

    if any(row.camera_enabled for row in removing):
        raise CameraSessionError("camera_revoke_required")

    for row in removing:
        db.delete(row)

    if host_ended:
        db.execute(
            update(RoomCameraRequest)
            .where(
                RoomCameraRequest.room_id == room.id,
                RoomCameraRequest.status == "pending"
            )
            .values(
                status="cancelled",
                decided_at=now()
            )
        )

    db.flush()

    return {
        "released": True,
        "host_ended": host_ended
    }


def session_view(db, room, actor_id):
    occupied = slots(db, room)

    pending = list(db.scalars(
        select(RoomCameraRequest)
        .where(
            RoomCameraRequest.room_id == room.id,
            RoomCameraRequest.status == "pending",
            RoomCameraRequest.expires_at > now(),
            or_(
                RoomCameraRequest.requester_id == actor_id,
                RoomCameraRequest.recipient_id == actor_id
            )
        )
        .order_by(RoomCameraRequest.created_at)
        .limit(MAX_PENDING_REQUESTS)
    ))

    return {
        "slots": [slot_view(row) for row in occupied],
        "layout": layout_size(len(occupied)),
        "available_slots": MAX_CAMERAS - len(occupied),
        "host_reserved": any(
            row.slot_number == HOST_SLOT
            for row in occupied
        ),
        "requests": [
            request_view(row) for row in pending
        ]
    }


def set_requests_enabled(db, room, actor_id, enabled):
    from sqlalchemy import update

    if actor_id != room.owner_id:
        raise PermissionError("camera_owner_required")

    if type(enabled) is not bool:
        raise CameraSessionError("invalid_camera_policy")

    require_mode(db, room)

    config = db.get(RoomCameraSettings, room.id)
    config.requests_enabled = enabled

    if not enabled:
        db.execute(
            update(RoomCameraRequest)
            .where(
                RoomCameraRequest.room_id == room.id,
                RoomCameraRequest.kind == "join",
                RoomCameraRequest.status == "pending"
            )
            .values(
                status="cancelled",
                decided_at=now()
            )
        )

    db.flush()

    return {"requests_enabled": enabled}
