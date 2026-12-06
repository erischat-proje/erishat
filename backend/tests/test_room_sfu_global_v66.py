import json
import unittest
from unittest.mock import patch

from app.room_sfu import (
    load_cluster, route_room,
    room_name, listener_token,
    pilot_allowed
)

from app.room_sfu_mode import (
    client_allowed, voice_provider
)

from app.room_sfu_ingress import (
    validate_listener_ingress,
    IngressDenied, decode
)

from app.room_sfu_policy import lifecycle_enabled

from app.room_sfu_reconcile import (
    dynamic_jobs, reconciliation_enabled,
    reconciliation_configured
)

from app import room_sfu_control as control


class GlobalVoiceTests(unittest.TestCase):

    def setUp(self):

        self.env = {
            "LIDYA_VOICE_GLOBAL_ENABLED": "true",
            "LIDYA_VOICE_PILOT_ENABLED": "true",
            "LIDYA_VOICE_CLIENT_ENABLED": "true",
            "LIDYA_VOICE_COHORT_ENABLED": "true",
            "LIDYA_VOICE_RECONCILE_ENABLED": "true",
            "LIDYA_VOICE_LIFECYCLE_ENABLED": "true",
            "LIDYA_VOICE_SFU_SHARDS": "abcd",
            "LIDYA_VOICE_SFU_CONFIG": json.dumps({
                shard: {
                    "url": (
                        f"wss://voice-{shard}.up.railway.app"
                    ),
                    "key": f"test-key-{shard}",
                    "secret": shard * 40
                }
                for shard in "abcd"
            })
        }

        self.nodes = load_cluster(
            environ=self.env
        )

    def test_thousand_new_rooms_without_allowlist(self):

        for i in range(1000):

            rid = f"new-room-{i}"

            self.assertTrue(
                client_allowed(
                    rid, "user", "sfu-v1", self.env
                )
            )

            self.assertTrue(
                lifecycle_enabled(rid, self.env)
            )

            self.assertTrue(
                reconciliation_configured(rid, self.env)
            )

    def test_signed_dynamic_room(self):

        rid = "new-room"
        node = route_room(rid, self.nodes)

        token = listener_token(
            node, rid, "user", now=1000
        )

        self.assertEqual(
            validate_listener_ingress(
                node.shard, token, self.env,
                now=1000
            ),
            (rid, "user")
        )

        for shard in self.nodes:

            if shard != node.shard:

                with self.assertRaises(IngressDenied):
                    validate_listener_ingress(
                        shard, token, self.env,
                        now=1000
                    )

    def test_emergency_disable(self):

        env = {
            **self.env,
            "LIDYA_VOICE_CLIENT_ENABLED": "false"
        }

        self.assertEqual(
            voice_provider("new", env),
            "webrtc"
        )

        self.assertFalse(
            pilot_allowed("new", "user", env)
        )

        self.assertTrue(
            reconciliation_enabled(env)
        )

    def test_bad_topology_denied(self):

        env = {
            **self.env,
            "LIDYA_VOICE_SFU_SHARDS": "abcdefgh"
        }

        self.assertFalse(
            client_allowed(
                "new", "user", "sfu-v1", env
            )
        )

    def test_legacy_client_denied(self):

        self.assertFalse(
            client_allowed(
                "new", "user", None, self.env
            )
        )

    def test_missing_reconciliation_denied(self):

        env = {
            **self.env,
            "LIDYA_VOICE_RECONCILE_ENABLED": "false"
        }

        self.assertFalse(
            client_allowed(
                "new", "user", "sfu-v1", env
            )
        )

    def test_active_discovery_thousand_rooms(self):

        active = [
            f"active-{i}"
            for i in range(1000)
        ]

        inactive = [
            f"inactive-{i}"
            for i in range(5000)
        ]

        discovered = {
            shard: []
            for shard in self.nodes
        }

        for rid in active:

            shard = route_room(
                rid, self.nodes
            ).shard

            discovered[shard].append(
                room_name(rid)
            )

        jobs = dynamic_jobs(
            self.nodes,
            discovered,
            active + inactive
        )

        self.assertEqual(len(jobs), 1000)

        self.assertEqual(
            {rid for _, _, rid in jobs},
            set(active)
        )

    def test_unknown_room_discovered(self):

        jobs = dynamic_jobs(
            self.nodes,
            {"a": [room_name("deleted-room")]},
            []
        )

        self.assertIsNone(jobs[0][2])

    def test_wrong_shard_discovered(self):

        rid = "wrong-shard"

        expected = route_room(
            rid, self.nodes
        ).shard

        other = next(
            shard for shard in self.nodes
            if shard != expected
        )

        jobs = dynamic_jobs(
            self.nodes,
            {other: [room_name(rid)]},
            [rid]
        )

        self.assertIsNone(jobs[0][2])

    def test_discovery_token_read_only(self):

        token = control.admin_token(
            self.nodes["a"], None,
            now=1000,
            list_rooms=True
        )

        claims = json.loads(
            decode(token.split(".")[1])
        )

        video = claims["video"]

        self.assertTrue(video["roomList"])
        self.assertFalse(video["roomAdmin"])
        self.assertFalse(video["canPublish"])
        self.assertFalse(video["roomJoin"])
        self.assertNotIn("room", video)

    @patch.object(control, "rpc")
    def test_discovery_validation(self, rpc):

        rpc.return_value = {
            "rooms": [
                {"name": room_name("new")}
            ]
        }

        self.assertEqual(
            control.list_active_rooms(
                self.nodes["a"]
            ),
            (room_name("new"),)
        )

        rpc.return_value = {
            "rooms": [{"name": "invalid"}]
        }

        with self.assertRaises(control.SFUControlError):
            control.list_active_rooms(
                self.nodes["a"]
            )


if __name__ == "__main__":
    unittest.main()
