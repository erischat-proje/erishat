from sqlalchemy import text


CREDIT_FUNCTION = """
CREATE OR REPLACE FUNCTION lidya_room_fire_credit_v1()
RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
BEGIN
    INSERT INTO room_fire_states (
        room_id,
        gift_progress,
        purple_rights,
        updated_at
    )
    VALUES (
        NEW.room_id,
        mod(NEW.total_price::bigint, 1500),
        NEW.total_price::bigint / 1500,
        now()
    )
    ON CONFLICT (room_id) DO UPDATE SET
        purple_rights =
            room_fire_states.purple_rights
            + EXCLUDED.purple_rights
            + (
                room_fire_states.gift_progress
                + EXCLUDED.gift_progress
            ) / 1500,
        gift_progress = mod(
            room_fire_states.gift_progress
            + EXCLUDED.gift_progress,
            1500
        ),
        updated_at = now();

    RETURN NEW;
END;
$$
"""

CREDIT_TRIGGER = """
CREATE OR REPLACE TRIGGER lidya_room_fire_credit_v1
AFTER INSERT ON room_gift_events
FOR EACH ROW
WHEN (
    NEW.room_id IS NOT NULL
    AND NEW.total_price > 0
)
EXECUTE FUNCTION lidya_room_fire_credit_v1()
"""


def install_room_fire_credit(conn):
    if conn.dialect.name != "postgresql":
        return False

    conn.execute(text(
        "SELECT pg_advisory_xact_lock(74150030)"
    ))

    conn.execute(text(CREDIT_FUNCTION))
    conn.execute(text(CREDIT_TRIGGER))

    return True
