"""Real PostgreSQL advisory-lock integration."""

import os
import unittest

from concurrent.futures import ThreadPoolExecutor
from threading import Event
from unittest.mock import patch

from app import room_sfu_reconcile as reconcile


class PostgreSQLVoiceTests(unittest.TestCase):

    def setUp(self):

        from sqlalchemy import create_engine
        from sqlalchemy.engine import make_url

        raw = os.environ.get(
            "VOICE_TEST_DATABASE_URL", ""
        )

        self.assertTrue(raw)

        url = make_url(raw)

        self.assertTrue(
            url.drivername.startswith("postgresql")
        )

        self.assertIn(
            url.host,
            ("127.0.0.1", "localhost")
        )

        self.assertEqual(
            url.database,
            "lidyachat_voice_test"
        )

        self.engine = create_engine(
            raw,
            pool_size=4,
            max_overflow=0
        )

        self.addCleanup(
            self.engine.dispose
        )

    def test_exclusive_reconciliation_leader(self):

        entered = Event()
        release = Event()

        counts = {
            "checked": 2,
            "revoked": 1,
            "removed": 1,
            "errors": 0
        }

        def scan(node, room):

            entered.set()

            if not release.wait(15):
                raise RuntimeError(
                    "Test synchronization timeout"
                )

            return counts.copy()

        with (
            patch(
                "app.db.engine",
                self.engine
            ),
            patch.object(
                reconcile,
                "configured_rooms",
                return_value=("room-test",)
            ),
            patch.object(
                reconcile,
                "load_cluster",
                return_value={}
            ),
            patch.object(
                reconcile,
                "route_room",
                return_value="node-test"
            ),
            patch.object(
                reconcile,
                "scan_room",
                side_effect=scan
            ) as mock_scan,
            ThreadPoolExecutor(
                max_workers=2
            ) as pool
        ):

            first = pool.submit(
                reconcile.sweep
            )

            try:

                self.assertTrue(
                    entered.wait(10)
                )

                second = pool.submit(
                    reconcile.sweep
                )

                self.assertIsNone(
                    second.result(timeout=10)
                )

                self.assertEqual(
                    mock_scan.call_count, 1
                )

            finally:

                release.set()

            self.assertEqual(
                first.result(timeout=15),
                counts
            )

            self.assertEqual(
                reconcile.sweep(),
                counts
            )

            self.assertEqual(
                mock_scan.call_count, 2
            )

    def test_lock_released_after_failure(self):

        with (
            patch(
                "app.db.engine",
                self.engine
            ),
            patch.object(
                reconcile,
                "configured_rooms",
                return_value=("room-test",)
            ),
            patch.object(
                reconcile,
                "load_cluster",
                side_effect=ValueError(
                    "Synthetic failure"
                )
            )
        ):

            with self.assertRaises(ValueError):
                reconcile.sweep()

        from sqlalchemy import text

        with self.engine.begin() as conn:

            self.assertTrue(
                conn.scalar(
                    text(
                        "SELECT "
                        "pg_try_advisory_xact_lock(:id)"
                    ),
                    {"id": reconcile.LEADER_LOCK}
                )
            )


if __name__ == "__main__":
    unittest.main(verbosity=2)
