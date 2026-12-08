import unittest

from pydantic import ValidationError

from app.room_versus_api import (
    InviteRequest, DecisionRequest, register_auth,
)


class RoomVersusAPITests(unittest.TestCase):

    def test_strict_duration(self):
        for value in (True,"90",90.0):
            with self.assertRaises(ValidationError):
                InviteRequest(
                    rival_room_id="r2",
                    duration=value,
                )

    def test_strict_decision(self):
        for value in (1,"true","yes"):
            with self.assertRaises(ValidationError):
                DecisionRequest(accept=value)

    def test_client_score_rejected(self):
        with self.assertRaises(ValidationError):
            InviteRequest(
                rival_room_id="r2",
                duration=180,
                left_score=100000,
            )

        with self.assertRaises(ValidationError):
            DecisionRequest(
                accept=True,
                actor_id="owner",
            )

    def test_routes(self):
        router = register_auth(lambda:None)

        prefix = "/v1/rooms/{room_id}/versus"

        expected = {
            (prefix,"GET"),
            (prefix+"/candidates","GET"),
            (prefix+"/invite","POST"),
            (prefix+"/{battle_id}/decision","POST"),
            (prefix+"/{battle_id}/cancel","POST"),
            (prefix+"/permissions","GET"),
            (prefix+"/permissions/{target_id}","PUT"),
        }

        actual = {
            (r.path,method)
            for r in router.routes
            for method in r.methods
        }

        self.assertEqual(actual,expected)
