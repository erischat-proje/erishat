"""Durable finalization and empty-rain refund; caller owns transaction."""
import json
from sqlalchemy import select
from .gift_bag_core import insert_for
from .room_rain_sessions import locked_session, RainConflict, require_transaction
from .room_rain_settlement import validate_result
from .room_rain_wallet import verify_funding, funding_amount, apply_delta


def finish_empty(db, tables, settlements, operations, users, ledger, *, rain_id):
    require_transaction(db)
    with db.begin_nested():
        row = locked_session(db, tables, rain_id)
        if row['status'] != 'planned':
            raise RainConflict('Rain not planned')
        result = json.loads(row['result'])
        if validate_result(row, result):
            raise RainConflict('Nonempty rain cannot be refunded')
        if db.scalar(select(tables[1].c.user_id).where(tables[1].c.rain_id == rain_id).limit(1)) is not None:
            raise RainConflict('Unexpected entries')
        verify_funding(db, operations, row)
        if db.scalar(select(settlements.c.rain_id).where(settlements.c.rain_id == rain_id)) is not None:
            return False
        if not apply_delta(db, operations, users, ledger, user_id=row['payer_id'], rain_id=rain_id,
                           operation_id=f'rain:{rain_id}:refund', delta=funding_amount(row['kind'], json.loads(row['payload']))):
            raise RainConflict('Unexpected refund replay')
        db.execute(insert_for(db, settlements).values(rain_id=rain_id))
        return True
