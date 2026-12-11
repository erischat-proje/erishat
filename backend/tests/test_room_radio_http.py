import os
import unittest

from types import SimpleNamespace
from unittest.mock import Mock, patch

assert os.environ.get("DATABASE_URL") == "sqlite://", (
    "Isolated SQLite environment required"
)

from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from app import room_radio_api as api


PREFIX = "/v1/rooms/room1/radio"
EPOCH = "radio_test_epoch_123"
SID = "a" * 32
RID = "b" * 32

AUTH = {
    "Authorization": "Bearer radio_test_only"
}


class RadioHTTPTests(unittest.TestCase):

    def setUp(self):
        self.db = Mock()
        self.user = SimpleNamespace(id="owner1")
        self.room = SimpleNamespace(id="room1")

        def auth(
            authorization: str | None = Header(None)
        ):
            if authorization != AUTH["Authorization"]:
                raise HTTPException(
                    401, "test_unauthorized"
                )

            return self.user

        app = FastAPI()

        app.include_router(
            api.register_auth(auth)
        )

        app.dependency_overrides[api.get_db] = (
            lambda: self.db
        )

        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def session(self, **extra):
        return {
            "session_id": SID,
            "expected_revision": 7,
            **extra,
        }

    def mode(self, **extra):
        return {
            "active": True,
            "expected_epoch": EPOCH,
            "expected_revision": 7,
            **extra,
        }

    def send(self, method, path="", data=None,
             authorized=True):

        kwargs = {
            "headers": AUTH if authorized else {}
        }

        if data is not None:
            kwargs["json"] = data

        return self.client.request(
            method,
            PREFIX + path,
            **kwargs,
        )

    def test_all_routes_require_auth(self):
        cases = [
            ("GET", "", None),
            ("PUT", "/mode", self.mode()),
            ("PUT", "/dj", self.session(
                user_id="dj2"
            )),
            ("POST", "/requests", self.session(
                title="Song"
            )),
            (
                "POST",
                "/requests/"+RID+"/decision",
                self.session(action="approve"),
            ),
            ("POST", "/playback", self.session(
                action="stop"
            )),
        ]

        for method, path, payload in cases:
            with self.subTest(path=path):
                r = self.send(
                    method, path, payload,
                    authorized=False,
                )

                self.assertEqual(
                    r.status_code, 401
                )

        self.db.commit.assert_not_called()

    def test_disabled_radio(self):
        with patch.object(
            api, "activation_epoch",
            return_value=None,
        ):
            r = self.send("GET")

        self.assertEqual(r.status_code, 200)
        self.assertEqual(
            r.json(), {"available": False}
        )

        self.db.commit.assert_not_called()

    def test_state_requires_live_room_access(self):
        with patch.object(
            api, "activation_epoch",
            return_value=EPOCH,
        ), patch.object(
            api, "require_room",
            side_effect=HTTPException(
                403, "radio_live_member_required"
            ),
        ):
            r = self.send("GET")

        self.assertEqual(r.status_code, 403)
        self.db.commit.assert_not_called()
        self.db.rollback.assert_called_once()

    def test_state_response_is_private(self):
        with patch.object(
            api, "activation_epoch",
            return_value=EPOCH,
        ), patch.object(
            api, "require_room",
            return_value=self.room,
        ) as room_access, patch.object(
            api, "build_state",
            return_value={"available": True},
        ):
            r = self.send("GET")

        self.assertEqual(r.status_code, 200)
        self.assertEqual(
            r.headers["cache-control"],
            "private, no-store",
        )

        room_access.assert_called_once_with(
            self.db, "room1",
            self.user, lock=True,
        )

        self.db.commit.assert_called_once()

    def test_strict_mode_validation(self):
        payloads = [
            self.mode(active="true"),
            self.mode(active=1),
            self.mode(expected_revision=True),
            self.mode(expected_revision="7"),
            self.mode(expected_revision=-1),
            self.mode(expected_epoch="short"),
            self.mode(extra_field="invalid"),
        ]

        with patch.object(
            api.modes, "set_mode"
        ) as mutation:

            for payload in payloads:
                with self.subTest(payload=payload):
                    r = self.send(
                        "PUT", "/mode", payload
                    )

                    self.assertEqual(
                        r.status_code, 422,
                        r.text,
                    )

            mutation.assert_not_called()

        self.db.commit.assert_not_called()

    def test_mode_transaction(self):
        with patch.object(
            api, "require_room",
            return_value=self.room,
        ), patch.object(
            api.modes, "set_mode",
            return_value={"active": True},
        ) as mutation:

            r = self.send(
                "PUT", "/mode", self.mode()
            )

        self.assertEqual(r.status_code, 200)

        mutation.assert_called_once_with(
            self.db, self.room, self.user,
            True, EPOCH, 7,
        )

        self.db.commit.assert_called_once()
        self.db.rollback.assert_not_called()

    def test_dj_removal_accepts_null(self):
        with patch.object(
            api.dj, "set_dj",
            return_value={"ok": True},
        ) as mutation:

            r = self.send(
                "PUT", "/dj",
                self.session(user_id=None),
            )

        self.assertEqual(r.status_code, 200)

        mutation.assert_called_once_with(
            self.db, "room1", self.user,
            SID, 7, None,
        )

    def test_invalid_session_rejected(self):
        for sid in (
            "", "../invalid", "A"*32,
            "a"*31, "a"*33,
        ):
            r = self.send(
                "POST", "/requests",
                self.session(
                    title="Song",
                    session_id=sid,
                ),
            )

            self.assertEqual(
                r.status_code, 422, r.text
            )

        self.db.commit.assert_not_called()

    def test_song_request_validation(self):
        for payload in (
            self.session(title=""),
            self.session(title="x"*129),
            self.session(title=123),
            self.session(
                title="Song",
                artist="x"*129,
            ),
        ):
            r = self.send(
                "POST", "/requests", payload
            )

            self.assertEqual(
                r.status_code, 422, r.text
            )

        self.db.commit.assert_not_called()

    def test_playback_validation(self):
        payloads = [
            self.session(action="unknown"),
            self.session(action="start"),
            self.session(action="seek"),
            self.session(
                action="seek",
                position_ms=True,
            ),
            self.session(
                action="seek",
                position_ms=-1,
            ),
            self.session(
                action="stop",
                source_id="track1",
            ),
            self.session(
                action="pause",
                request_id=RID,
            ),
            self.session(
                action="start",
                source_id="https://example.org/a",
            ),
        ]

        with patch.object(
            api.playback, "change_playback"
        ) as mutation:

            for payload in payloads:
                with self.subTest(payload=payload):
                    r = self.send(
                        "POST", "/playback", payload
                    )

                    self.assertEqual(
                        r.status_code, 422,
                        r.text,
                    )

            mutation.assert_not_called()

        self.db.commit.assert_not_called()

    def test_queue_dispatch_contract(self):
        with patch.object(
            api.playback, "change_playback",
            return_value={"ok": True},
        ) as mutation:

            r = self.send(
                "POST", "/playback",
                self.session(
                    action="start",
                    source_id="track1",
                    request_id=RID,
                ),
            )

        self.assertEqual(r.status_code, 200)

        mutation.assert_called_once_with(
            self.db, "room1", self.user,
            SID, 7, "start",
            source_id="track1",
            position_ms=None,
            request_id=RID,
        )

        self.db.commit.assert_called_once()

    def test_stale_revision_rolls_back(self):
        with patch.object(
            api.playback, "change_playback",
            side_effect=HTTPException(
                409, "radio_revision_conflict"
            ),
        ):
            r = self.send(
                "POST", "/playback",
                self.session(action="stop"),
            )

        self.assertEqual(r.status_code, 409)

        self.db.commit.assert_not_called()
        self.db.rollback.assert_called_once()

    def test_unapproved_media_denied(self):
        with patch.object(
            api.playback, "change_playback",
            side_effect=HTTPException(
                422, "radio_unapproved_source"
            ),
        ):
            r = self.send(
                "POST", "/playback",
                self.session(
                    action="start",
                    source_id="unknown_track",
                ),
            )

        self.assertEqual(r.status_code, 422)

        self.db.commit.assert_not_called()
        self.db.rollback.assert_called_once()


if __name__ == "__main__":
    unittest.main(verbosity=2)
