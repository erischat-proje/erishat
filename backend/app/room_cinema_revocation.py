"""Transaction-bound Cinema authorization revisions."""

from sqlalchemy import select, text

from .room_cinema_models import RoomCinemaRevocation


def revision_keys(room_id, user_id):
    return (
        "u:" + user_id,
        "r:" + room_id,
        f"m:{len(room_id)}:{room_id}{user_id}",
    )


def revision_snapshot(db, room_id, user_id):
    keys = revision_keys(room_id, user_id)

    rows = dict(db.execute(
        select(
            RoomCinemaRevocation.key,
            RoomCinemaRevocation.revision,
        ).where(
            RoomCinemaRevocation.key.in_(keys)
        )
    ).all())

    return [
        int(rows.get(key, 0))
        for key in keys
    ]


BUMP_FUNCTION = """
CREATE OR REPLACE FUNCTION
lidya_cinema_bump_revision_v1(
    p_room text,
    p_user text
)
RETURNS void
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
DECLARE
    revision_key text;
BEGIN
    IF p_room IS NULL AND p_user IS NULL THEN
        RETURN;
    END IF;

    IF p_room IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM rooms WHERE id = p_room
    ) THEN
        RETURN;
    END IF;

    IF p_user IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM users WHERE id = p_user
    ) THEN
        RETURN;
    END IF;

    IF p_room IS NULL THEN
        revision_key := 'u:' || p_user;
    ELSIF p_user IS NULL THEN
        revision_key := 'r:' || p_room;
    ELSE
        revision_key :=
            'm:' || CAST(char_length(p_room) AS text)
            || ':' || p_room || p_user;
    END IF;

    INSERT INTO room_cinema_revocations (
        key, room_id, user_id, revision
    )
    VALUES (
        revision_key, p_room, p_user, 1
    )
    ON CONFLICT (key) DO UPDATE
    SET revision =
        room_cinema_revocations.revision + 1;
END;
$$
"""


ACCOUNT_BAN_FUNCTION = """
CREATE OR REPLACE FUNCTION
lidya_cinema_account_ban_v1()
RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
DECLARE
    target_id text;
    target_type text;
    peer_id text;
BEGIN
    IF TG_OP = 'DELETE' THEN
        target_id := OLD.user_id;
        target_type := OLD.ban_type;
    ELSE
        target_id := NEW.user_id;
        target_type := NEW.ban_type;
    END IF;

    IF target_type = 'device' THEN
        FOR peer_id IN
            SELECT DISTINCT u.user_id
            FROM user_browser_devices u
            WHERE u.user_id = target_id
               OR u.device_hash IN (
                    SELECT device_hash
                    FROM user_browser_devices
                    WHERE user_id = target_id
               )
            ORDER BY u.user_id
        LOOP
            PERFORM lidya_cinema_bump_revision_v1(
                NULL, peer_id
            );
        END LOOP;
    END IF;

    PERFORM lidya_cinema_bump_revision_v1(
        NULL, target_id
    );

    RETURN NULL;
END;
$$
"""


ROOM_BAN_FUNCTION = """
CREATE OR REPLACE FUNCTION
lidya_cinema_room_ban_v1()
RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
DECLARE
    target_room text;
    target_user text;
BEGIN
    IF TG_OP = 'DELETE' THEN
        target_room := OLD.room_id;
    ELSE
        target_room := NEW.room_id;
    END IF;

    IF TG_TABLE_NAME = 'room_admin_bans' THEN
        target_user := NULL;
    ELSIF TG_OP = 'DELETE' THEN
        target_user := OLD.user_id;
    ELSE
        target_user := NEW.user_id;
    END IF;

    PERFORM lidya_cinema_bump_revision_v1(
        target_room, target_user
    );

    RETURN NULL;
END;
$$
"""


GHOST_FUNCTION = """
CREATE OR REPLACE FUNCTION
lidya_cinema_ghost_v1()
RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.ghost_mode THEN
            PERFORM lidya_cinema_bump_revision_v1(
                NULL, NEW.user_id
            );
        END IF;
    ELSIF TG_OP = 'DELETE' THEN
        IF OLD.ghost_mode THEN
            PERFORM lidya_cinema_bump_revision_v1(
                NULL, OLD.user_id
            );
        END IF;
    ELSIF OLD.ghost_mode IS DISTINCT FROM NEW.ghost_mode THEN
        PERFORM lidya_cinema_bump_revision_v1(
            NULL, NEW.user_id
        );
    END IF;

    RETURN NULL;
END;
$$
"""


MEMBER_GHOST_FUNCTION = """
CREATE OR REPLACE FUNCTION
lidya_cinema_member_ghost_v1()
RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
BEGIN
    PERFORM lidya_cinema_bump_revision_v1(
        NEW.room_id, NEW.user_id
    );

    RETURN NULL;
END;
$$
"""


def install_revocation_triggers(conn):
    if conn.dialect.name != "postgresql":
        return False

    conn.execute(text(
        "SELECT pg_advisory_xact_lock(74150083)"
    ))

    for statement in (
        BUMP_FUNCTION,
        ACCOUNT_BAN_FUNCTION,
        ROOM_BAN_FUNCTION,
        GHOST_FUNCTION,
        MEMBER_GHOST_FUNCTION,
    ):
        conn.execute(text(statement))

    for table, function in (
        ("user_bans", "lidya_cinema_account_ban_v1"),
        ("room_bans", "lidya_cinema_room_ban_v1"),
        ("room_admin_bans", "lidya_cinema_room_ban_v1"),
        ("room_user_admin_bans", "lidya_cinema_room_ban_v1"),
        ("admin_roles", "lidya_cinema_ghost_v1"),
    ):
        conn.execute(text(f"""
            CREATE OR REPLACE TRIGGER
                lidya_cinema_revocation_v1
            AFTER INSERT OR UPDATE OR DELETE
            ON {table}
            FOR EACH ROW
            EXECUTE FUNCTION {function}()
        """))

    conn.execute(text("""
        CREATE OR REPLACE TRIGGER
            lidya_cinema_member_ghost_v1
        AFTER UPDATE OF ghost
        ON room_members
        FOR EACH ROW
        WHEN (OLD.ghost IS DISTINCT FROM NEW.ghost)
        EXECUTE FUNCTION lidya_cinema_member_ghost_v1()
    """))

    return True
