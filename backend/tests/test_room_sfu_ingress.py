import base64
import hashlib
import hmac
import json
import unittest

from app.room_sfu import (
    SHARDS, load_cluster, route_room,
    listener_token, encode
)

from app.room_sfu_ingress import (
    guard_authorized,
    validate_listener_ingress,
    IngressDenied
)


class IngressTests(unittest.TestCase):

    def setUp(self):

        config = {
            shard: {
                "url": f"wss://voice-{shard}.up.railway.app",
                "key": f"test-key-{shard}",
                "secret": shard * 40
            }
            for shard in SHARDS
        }

        self.env = {
            "LIDYA_VOICE_PILOT_ENABLED": "true",
            "LIDYA_VOICE_PILOT_ROOMS": "room-1",
            "LIDYA_VOICE_PILOT_USERS": "user-1",
            "LIDYA_VOICE_INGRESS_SECRET": "x" * 40,
            "LIDYA_VOICE_SFU_CONFIG": json.dumps(config)
        }

        self.nodes = load_cluster(json.dumps(config))

        self.node = route_room("room-1", self.nodes)

        self.token = listener_token(
            self.node, "room-1",
            "user-1", now=1000
        )

    def validate(self, token=None, shard=None, env=None, now=1000):

        return validate_listener_ingress(
            self.node.shard if shard is None else shard,
            self.token if token is None else token,
            self.env if env is None else env,
            now=now
        )

    def signed_override(self, changes):

        head, payload, _ = self.token.split(".")

        claims = json.loads(
            base64.urlsafe_b64decode(
                payload + "=" * (-len(payload) % 4)
            )
        )

        claims["video"].update(changes)

        body = head + "." + encode(
            json.dumps(claims).encode()
        )

        return body + "." + encode(
            hmac.new(
                self.node.secret.encode(),
                body.encode(),
                hashlib.sha256
            ).digest()
        )

    def test_valid_listener(self):

        self.assertEqual(
            self.validate(),
            ("room-1", "user-1")
        )

    def test_expired(self):

        with self.assertRaises(IngressDenied):
            self.validate(now=1045)

    def test_tampered(self):

        with self.assertRaises(IngressDenied):
            self.validate(token=self.token + "x")

    def test_wrong_shard(self):

        other = next(
            x for x in SHARDS
            if x != self.node.shard
        )

        with self.assertRaises(IngressDenied):
            self.validate(shard=other)

    def test_publish_replay(self):

        with self.assertRaises(IngressDenied):
            self.validate(token=self.signed_override({
                "canPublish": True
            }))

    def test_admin_grant(self):

        with self.assertRaises(IngressDenied):
            self.validate(token=self.signed_override({
                "roomAdmin": True
            }))

    def test_removed_user(self):

        with self.assertRaises(IngressDenied):
            self.validate(env={
                **self.env,
                "LIDYA_VOICE_PILOT_USERS": "user-2"
            })

    def test_removed_room(self):

        with self.assertRaises(IngressDenied):
            self.validate(env={
                **self.env,
                "LIDYA_VOICE_PILOT_ROOMS": "room-2"
            })

    def test_emergency_disable(self):

        with self.assertRaises(IngressDenied):
            self.validate(env={
                **self.env,
                "LIDYA_VOICE_PILOT_ENABLED": "false"
            })

    def test_guard_secret(self):

        self.assertTrue(
            guard_authorized("x" * 40, self.env)
        )

        self.assertFalse(
            guard_authorized("wrong", self.env)
        )

        self.assertFalse(
            guard_authorized(None, self.env)
        )

        self.assertFalse(
            guard_authorized("", {})
        )

    def test_future_token(self):

        with self.assertRaises(IngressDenied):
            self.validate(now=994)

    def test_incomplete_cluster(self):

        with self.assertRaises(IngressDenied):
            self.validate(env={
                **self.env,
                "LIDYA_VOICE_SFU_CONFIG": "{}"
            })


if __name__ == "__main__":
    unittest.main()
