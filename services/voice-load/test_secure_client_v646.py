import base64
import json
import unittest
from unittest.mock import patch

from capacity import build_plan
from secure_cohort import build_cohort
from secure_client import SecureClient, CohortOverloaded
from unittest.mock import AsyncMock


class SecureTests(unittest.IsolatedAsyncioTestCase):

    def setUp(self):

        self.run_id = "voice-v646-ci"

        self.rooms = build_cohort(self.run_id)

        self.env = {
            "RAILWAY_ENVIRONMENT_NAME": "staging",
            "LOAD_SECURE_API_URL":
                "https://voice-api-staging.up.railway.app",
            "LOAD_COHORT_RUN_ID": self.run_id,
            "LOAD_SHARD": "0",
            "LOAD_SECURE_AUTH_JSON": json.dumps({
                m["id"]: "test-session-" + m["id"]
                for r in self.rooms
                if r["shard"] == "a"
                for m in r["members"]
            })
        }

        self.client = SecureClient(self.env)

        self.rid, self.uid = self.client.participant(0, 0)

        self.url = (
            "wss://voice-a-staging.up.railway.app"
        )

    def response(self, **changes):

        claims = {
            "sub": self.uid,
            "video": {
                "room": self.client.room_name(self.rid),
                "roomJoin": True,
                "canPublish": False,
                "canSubscribe": True,
                "canPublishData": False
            }
        }

        claims["video"].update(changes)

        body = base64.urlsafe_b64encode(
            json.dumps(claims).encode()
        ).decode().rstrip("=")

        return {
            "provider": "livekit",
            "can_publish": False,
            "url": self.url,
            "token": "header." + body + ".signature"
        }

    async def test_explicit_overload_recovery(self):

        data = self.response()

        with patch.object(
            self.client, "_post",
            side_effect=[CohortOverloaded(), data]
        ) as post:

            with patch(
                "secure_client.asyncio.sleep",
                new_callable=AsyncMock
            ):

                result = await self.client.admission(
                    0, 0, self.url
                )

        self.assertEqual(result, data["token"])
        self.assertEqual(post.call_count, 2)

    async def test_security_denial_never_retried(self):

        with patch.object(
            self.client, "_post",
            side_effect=RuntimeError("Denied")
        ) as post:

            with self.assertRaises(RuntimeError):
                await self.client.admission(
                    0, 0, self.url
                )

        self.assertEqual(post.call_count, 1)

    async def test_overload_retry_is_bounded(self):

        with patch.object(
            self.client, "_post",
            side_effect=CohortOverloaded()
        ) as post:

            with patch(
                "secure_client.asyncio.sleep",
                new_callable=AsyncMock
            ):

                with self.assertRaises(CohortOverloaded):
                    await self.client.admission(
                        0, 0, self.url
                    )

        self.assertEqual(post.call_count, 4)

    async def test_listener_admission(self):

        data = self.response()

        with patch.object(
            self.client, "_post", return_value=data
        ):

            result = await self.client.admission(
                0, 0, self.url
            )

        self.assertEqual(result, data["token"])

    async def test_publish_token_denied(self):

        with patch.object(
            self.client, "_post",
            return_value=self.response(canPublish=True)
        ):

            with self.assertRaises(RuntimeError):

                await self.client.admission(
                    0, 0, self.url
                )

    async def test_wrong_room_denied(self):

        with patch.object(
            self.client, "_post",
            return_value=self.response(room="other")
        ):

            with self.assertRaises(RuntimeError):

                await self.client.admission(
                    0, 0, self.url
                )

    async def test_wrong_sfu_denied(self):

        data = self.response()
        data["url"] = (
            "wss://voice-b-staging.up.railway.app"
        )

        with patch.object(
            self.client, "_post", return_value=data
        ):

            with self.assertRaises(RuntimeError):

                await self.client.admission(
                    0, 0, self.url
                )

    async def test_microphone_confirmation(self):

        with patch.object(
            self.client, "_post",
            return_value={
                "can_publish": False,
                "can_subscribe": True
            }
        ):

            with self.assertRaises(RuntimeError):

                await self.client.microphone(
                    self.client.room_name(self.rid),
                    0, True
                )

    async def test_listener_denied(self):

        with self.assertRaises(RuntimeError):

            await self.client.microphone(
                self.client.room_name(self.rid),
                16, True
            )

    def test_production_denied(self):

        with self.assertRaises(RuntimeError):

            SecureClient({
                **self.env,
                "RAILWAY_ENVIRONMENT_NAME": "production"
            })

    def test_shared_credentials_denied(self):

        auth = json.loads(
            self.env["LOAD_SECURE_AUTH_JSON"]
        )

        with self.assertRaises(ValueError):

            SecureClient({
                **self.env,
                "LOAD_SECURE_AUTH_JSON": json.dumps({
                    key: "same-test-session"
                    for key in auth
                })
            })

    def chunk_env(self, shard=0):

        env = dict(self.env)
        env.pop("LOAD_SECURE_AUTH_JSON")
        env["LOAD_SHARD"] = str(shard)

        rooms = [
            r for r in self.rooms
            if r["shard"] == "abcd"[shard]
        ]

        for i, room in enumerate(rooms):

            env[f"LOAD_SECURE_AUTH_PART_{i:02d}"] = (
                json.dumps({
                    m["id"]: m["id"] + "." + "a" * 64
                    for m in room["members"]
                })
            )

        return env

    def test_all_chunked_shards(self):

        for shard, count in enumerate(
            (260, 240, 240, 260)
        ):
            client = SecureClient(
                self.chunk_env(shard)
            )
            self.assertEqual(len(client.auth), count)

    def test_invalid_chunks(self):

        for case in (
            "missing", "extra", "duplicate",
            "mixed", "oversized", "foreign", "swapped"
        ):
            with self.subTest(case=case):

                env = self.chunk_env()
                p = "LOAD_SECURE_AUTH_PART_"

                if case == "missing":
                    env.pop(p + "00")
                elif case == "extra":
                    env[p + "99"] = "{}"
                elif case == "duplicate":
                    env[p + "01"] = env[p + "00"]
                elif case == "mixed":
                    env["LOAD_SECURE_AUTH_JSON"] = "{}"
                elif case == "oversized":
                    env[p + "00"] = "x" * 4097
                elif case == "foreign":
                    env[p + "00"] = (
                        self.chunk_env(1)[p + "00"]
                    )
                elif case == "swapped":
                    env[p + "00"], env[p + "01"] = (
                        env[p + "01"], env[p + "00"]
                    )

                with self.assertRaises(ValueError):
                    SecureClient(env)

    def test_all_shard_assignments(self):

        for profile in ("crowded", "listeners"):

            jobs = build_plan(
                profile, 4, 1000, 16
            )

            for job in jobs:

                for room, member in job["members"]:

                    self.assertEqual(
                        self.rooms[room]["shard"],
                        "abcd"[job["shard"]]
                    )

                    self.assertEqual(
                        self.rooms[room]["members"]
                            [member]["index"],
                        member
                    )


if __name__ == "__main__":
    unittest.main()
