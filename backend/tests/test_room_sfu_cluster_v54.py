import json
import unittest

from collections import Counter

from app.room_sfu import (
    SHARDS,
    FOUR_SHARDS,
    configured_shards,
    load_cluster,
    route_room,
    listener_token,
)

from app.room_sfu_ingress import (
    validate_listener_ingress,
    IngressDenied,
)


def config(shards):
    return {
        shard: {
            "url": (
                f"wss://voice-{shard}.up.railway.app"
            ),
            "key": f"test-key-{shard}-123456",
            "secret": shard * 64,
        }
        for shard in shards
    }


def environment(shards):
    return {
        "LIDYA_VOICE_SFU_SHARDS": "".join(shards),
        "LIDYA_VOICE_SFU_CONFIG": json.dumps(
            config(shards)
        ),
        "LIDYA_VOICE_PILOT_ENABLED": "true",
        "LIDYA_VOICE_PILOT_ROOMS": "room-1",
        "LIDYA_VOICE_PILOT_USERS": "user-1",
        "LIDYA_VOICE_INGRESS_SECRET": "x" * 40,
    }


class ClusterV54Tests(unittest.TestCase):

    def setUp(self):
        self.env = environment(FOUR_SHARDS)
        self.nodes = load_cluster(
            environ=self.env
        )

    def test_four_nodes(self):
        self.assertEqual(
            tuple(self.nodes), FOUR_SHARDS
        )

    def test_legacy_eight_nodes(self):
        env = environment(SHARDS)

        env.pop("LIDYA_VOICE_SFU_SHARDS")

        nodes = load_cluster(environ=env)

        self.assertEqual(
            tuple(nodes), SHARDS
        )

    def test_invalid_topologies(self):
        for value in (
            "", "abc", "abcde",
            "abce", "abcdabcd", "4"
        ):
            with self.subTest(value=value):
                with self.assertRaises(ValueError):
                    configured_shards({
                        "LIDYA_VOICE_SFU_SHARDS":
                            value
                    })

    def test_no_implicit_downgrade(self):
        env = dict(self.env)

        env.pop("LIDYA_VOICE_SFU_SHARDS")

        with self.assertRaises(ValueError):
            load_cluster(environ=env)

    def test_missing_node(self):
        data = config(FOUR_SHARDS)
        del data["d"]

        with self.assertRaises(ValueError):
            load_cluster(
                json.dumps(data),
                environ=self.env
            )

    def test_unexpected_node(self):
        with self.assertRaises(ValueError):
            load_cluster(
                json.dumps(config(SHARDS)),
                environ=self.env
            )

    def test_duplicate_endpoint(self):
        data = config(FOUR_SHARDS)

        data["b"]["url"] = (
            data["a"]["url"] + "/"
        )

        with self.assertRaises(ValueError):
            load_cluster(
                json.dumps(data),
                environ=self.env
            )

    def test_duplicate_secret(self):
        data = config(FOUR_SHARDS)

        data["b"]["secret"] = data["a"]["secret"]

        with self.assertRaises(ValueError):
            load_cluster(
                json.dumps(data),
                environ=self.env
            )

    def test_deterministic_routing(self):
        for number in range(1000):
            room = f"room-{number}"

            first = route_room(room, self.nodes)

            second = route_room(
                room,
                dict(reversed(
                    list(self.nodes.items())
                ))
            )

            self.assertEqual(first, second)

    def test_distribution(self):
        counts = Counter(
            route_room(
                f"room-{number}", self.nodes
            ).shard
            for number in range(1000)
        )

        self.assertEqual(
            set(counts), set(FOUR_SHARDS)
        )

        for count in counts.values():
            self.assertTrue(
                180 <= count <= 320
            )

        print(
            "FOUR SFU ROOM DISTRIBUTION:",
            dict(sorted(counts.items()))
        )

    def test_same_room_same_node(self):
        rooms = {
            route_room(
                "shared-room", self.nodes
            ).shard
            for _ in range(1000)
        }

        self.assertEqual(len(rooms), 1)

    def test_valid_ingress(self):
        node = route_room(
            "room-1", self.nodes
        )

        token = listener_token(
            node, "room-1", "user-1",
            now=1000
        )

        self.assertEqual(
            validate_listener_ingress(
                node.shard,
                token,
                self.env,
                now=1000
            ),
            ("room-1", "user-1")
        )

    def test_cross_shard_rejected(self):
        node = route_room(
            "room-1", self.nodes
        )

        token = listener_token(
            node, "room-1", "user-1",
            now=1000
        )

        for shard in SHARDS:
            if shard == node.shard:
                continue

            with self.subTest(shard=shard):
                with self.assertRaises(
                    IngressDenied
                ):
                    validate_listener_ingress(
                        shard,
                        token,
                        self.env,
                        now=1000
                    )

    def test_topology_mismatch_rejected(self):
        node = route_room(
            "room-1", self.nodes
        )

        token = listener_token(
            node, "room-1", "user-1",
            now=1000
        )

        env = {
            **self.env,
            "LIDYA_VOICE_SFU_SHARDS":
                "abcdefgh"
        }

        with self.assertRaises(IngressDenied):
            validate_listener_ingress(
                node.shard,
                token,
                env,
                now=1000
            )

    def test_incomplete_routing_rejected(self):
        nodes = dict(self.nodes)
        del nodes["d"]

        with self.assertRaises(ValueError):
            route_room("room-1", nodes)


if __name__ == "__main__":
    unittest.main()
