import unittest

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from app import room_versus_access as access


class RoomVersusDiscoveryTests(unittest.TestCase):

    def room(self, rid):
        return SimpleNamespace(
            id=rid,
            public_id=rid,
            name=rid,
            owner_id="owner-"+rid,
            seat_count=12,
        )

    def test_unavailable_rooms_remain_visible(self):
        db = MagicMock()

        db.execute.return_value = [
            (self.room("ready"), 5),
            (self.room("passive"), 3),
            (self.room("empty"), 0),
        ]

        db.get.return_value = SimpleNamespace(
            avatar_asset="avatar-test",
            avatar=None,
        )

        with patch.object(
            access, "public_room"
        ), patch.object(
            access, "available_manager",
            side_effect=[True, False],
        ) as manager:

            result = access.candidates(
                db,self.room("source"),"actor"
            )

        self.assertEqual(manager.call_count, 2)

        self.assertEqual(
            [r["ready"] for r in result["rooms"]],
            [True, False, False],
        )

        self.assertEqual(
            [r["member_count"] for r in result["rooms"]],
            [5, 3, 0],
        )

        self.assertEqual(
            result["rooms"][0]["owner_avatar"],
            "avatar-test",
        )

    def test_restricted_rooms_not_disclosed(self):
        db = MagicMock()

        db.execute.return_value = [
            (self.room("restricted"), 5),
        ]

        with patch.object(
            access, "public_room",
            side_effect=HTTPException(403),
        ), patch.object(
            access, "available_manager"
        ) as manager:

            result = access.candidates(
                db,self.room("source"),"actor"
            )

        self.assertEqual(result["rooms"], [])
        manager.assert_not_called()
        db.get.assert_not_called()
