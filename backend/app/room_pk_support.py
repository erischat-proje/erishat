"""Explicit PK gift requests: same wallet transaction, scoped and replay-safe."""
import json
from .room_pk_models import RoomPKSupportRequest
from . import room_pk_service as pk
from .room_pk_policy import eligible_event


def signature(room_id, battle_id, recipient, gift_key, quantity, bag_request_id):
    return json.dumps([room_id, battle_id, recipient, gift_key, quantity, bag_request_id],
                      separators=(',', ':'), ensure_ascii=False)


def reserve(db, uid, request_id, sig):
    """Caller holds room then sorted user locks. Replay never debits again."""
    row = db.get(RoomPKSupportRequest, (uid, request_id), populate_existing=True)
    if row is not None:
        if row.signature != sig or not row.result:
            raise pk.PKError('pk_support_request_conflict')
        return row, json.loads(row.result)
    row = RoomPKSupportRequest(sender_id=uid, request_id=request_id, signature=sig, result='')
    db.add(row)
    db.flush()
    return row, None


def validate_window(battle, battle_id, room_id, recipient, at):
    if (battle is None or battle.id != battle_id or battle.room_id != room_id
            or battle.status != 'running' or recipient not in (battle.left_id, battle.right_id)
            or not eligible_event(battle.starts_at, battle.ends_at, at)):
        raise pk.PKError('pk_support_closed')


def complete(row, result):
    if row.result:
        raise pk.PKError('pk_support_request_conflict')
    row.result = json.dumps(result, separators=(',', ':'), ensure_ascii=False)


def self_support(battle, sender, recipient):
    return bool(battle is not None and sender == recipient and sender in (battle.left_id, battle.right_id))
