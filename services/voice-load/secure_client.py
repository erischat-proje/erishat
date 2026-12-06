"""Authenticated staging voice load client."""

import asyncio
import base64
import hashlib
import json
import os
import urllib.request
import urllib.error
import random

from urllib.parse import urlsplit
from secure_cohort import build_cohort


class NoRedirect(urllib.request.HTTPRedirectHandler):

    def redirect_request(self, *args, **kwargs):
        return None


class CohortOverloaded(RuntimeError):
    pass


class SecureClient:

    def __init__(self, env):

        if env.get("RAILWAY_ENVIRONMENT_NAME") != "staging":
            raise RuntimeError("Staging required")

        self.base = env["LOAD_SECURE_API_URL"].rstrip("/")
        parsed = urlsplit(self.base)

        if (
            parsed.scheme != "https"
            or not parsed.hostname
            or not parsed.hostname.endswith(
                "-staging.up.railway.app"
            )
            or parsed.netloc != parsed.hostname
            or parsed.path
            or parsed.query
            or parsed.fragment
        ):
            raise ValueError("Invalid staging API")

        shard = int(env["LOAD_SHARD"])

        if not 0 <= shard < 4:
            raise ValueError("Invalid secure shard")

        self.rooms = {
            r["index"]: r
            for r in build_cohort(
                env["LOAD_COHORT_RUN_ID"]
            )
            if r["shard"] == "abcd"[shard]
        }

        self.names = {
            self.room_name(r["id"]): r
            for r in self.rooms.values()
        }

        prefix = "LOAD_SECURE_AUTH_PART_"

        parts = {
            name for name in env
            if name.startswith(prefix)
        }

        if parts:

            if "LOAD_SECURE_AUTH_JSON" in env:
                raise ValueError("Mixed credentials")

            expected = {
                prefix + f"{i:02d}"
                for i in range(len(self.rooms))
            }

            if parts != expected:
                raise ValueError("Incomplete chunks")

            self.auth = {}

            for name, room in zip(
                sorted(parts), self.rooms.values()
            ):

                raw = env[name]

                if len(raw.encode()) > 4096:
                    raise ValueError("Oversized chunk")

                chunk = json.loads(raw)

                required = {
                    m["id"] for m in room["members"]
                }

                if (
                    not isinstance(chunk, dict)
                    or set(chunk) != required
                    or set(chunk) & set(self.auth)
                ):
                    raise ValueError("Invalid chunk")

                self.auth.update(chunk)

        else:

            self.auth = json.loads(
                env["LOAD_SECURE_AUTH_JSON"]
            )

        required = {
            m["id"]
            for r in self.rooms.values()
            for m in r["members"]
        }

        if (
            not isinstance(self.auth, dict)
            or set(self.auth) != required
            or any(
                not isinstance(v, str)
                for v in self.auth.values()
            )
            or len(set(self.auth.values())) != len(required)
            or any(
                not isinstance(v, str)
                or not 16 <= len(v) <= 8192
                or any(c.isspace() for c in v)
                for v in self.auth.values()
            )
        ):
            raise ValueError("Invalid cohort credentials")

        self.opener = urllib.request.build_opener(
            NoRedirect()
        )

    @staticmethod
    def room_name(room_id):

        return "lidya-room-" + hashlib.sha256(
            room_id.encode()
        ).hexdigest()

    def participant(self, number, member):

        room = self.rooms[number]

        if type(member) is not int or not 0 <= member < 20:
            raise ValueError("Invalid participant")

        return room["id"], room["members"][member]["id"]

    def identity(self, name, member):

        room = self.names[name]

        return self.participant(
            room["index"], member
        )[1]

    def _post(self, rid, uid, action, payload):

        if action not in (
            "sfu-admission", "sfu-microphone"
        ):
            raise ValueError("Invalid operation")

        request = urllib.request.Request(
            self.base + "/v1/rooms/" + rid + "/" + action,
            data=json.dumps(payload).encode(),
            headers={
                "Authorization": "Bearer " + self.auth[uid],
                "Content-Type": "application/json"
            },
            method="POST"
        )

        try:

            with self.opener.open(
                request,
                timeout=(
                    20 if action == "sfu-admission"
                    else 10
                )
            ) as response:

                if response.status != 200:
                    raise RuntimeError("API denied")

                raw = response.read(32769)

                if len(raw) > 32768:
                    raise RuntimeError("Invalid response")

                return json.loads(raw)

        except urllib.error.HTTPError as exc:

            overloaded = (
                exc.code == 503
                and exc.headers is not None
                and exc.headers.get(
                    "X-Lidya-Cohort-Overload"
                ) == "1"
                and exc.headers.get("Retry-After") == "1"
            )

            exc.close()

            if overloaded:
                raise CohortOverloaded(
                    "Cohort queue busy"
                ) from None

            raise RuntimeError(
                "Secure voice API denied"
            ) from None

        except Exception:
            raise RuntimeError(
                "Secure voice API failed"
            ) from None

    async def _request(self, rid, uid, action, payload):

        for attempt in range(4):

            try:
                return await asyncio.to_thread(
                    self._post,
                    rid, uid, action, payload
                )

            except CohortOverloaded:

                if attempt == 3:
                    raise

                print(
                    "COHORT_OVERLOAD_RETRY",
                    action, attempt + 1,
                    flush=True
                )

                await asyncio.sleep(
                    min(4, 2 ** attempt)
                    + random.uniform(0.25, 0.75)
                )

    async def admission(self, number, member, expected_url):

        rid, uid = self.participant(number, member)

        data = await self._request(
            rid, uid, "sfu-admission", {}
        )

        if (
            data.get("provider") != "livekit"
            or data.get("can_publish") is not False
            or data.get("url", "").rstrip("/")
                != expected_url.rstrip("/")
        ):
            raise RuntimeError("Invalid admission")

        try:

            token = data["token"]

            if not isinstance(token, str) or len(token) > 8192:
                raise ValueError("Invalid token")

            _, body, _ = token.split(".")

            claims = json.loads(
                base64.urlsafe_b64decode(
                    body + "=" * (-len(body) % 4)
                )
            )

            video = claims["video"]

            if (
                claims["sub"] != uid
                or video["room"] != self.room_name(rid)
                or video["roomJoin"] is not True
                or video["canPublish"] is not False
                or video["canSubscribe"] is not True
                or video["canPublishData"] is not False
            ):
                raise ValueError("Invalid token claims")

        except Exception:
            raise RuntimeError(
                "Invalid listener credential"
            ) from None

        return token

    async def microphone(self, name, member, enabled):

        if type(enabled) is not bool:
            raise ValueError("Invalid microphone state")

        room = self.names[name]

        rid, uid = self.participant(
            room["index"], member
        )

        if enabled and member >= 16:
            raise RuntimeError("Seat required")

        data = await self._request(
            rid, uid, "sfu-microphone",
            {"enabled": enabled}
        )

        if (
            data.get("can_publish") is not enabled
            or data.get("can_subscribe") is not True
        ):
            raise RuntimeError(
                "Microphone authorization unconfirmed"
            )
