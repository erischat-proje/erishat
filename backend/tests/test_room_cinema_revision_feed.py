import unittest

from unittest.mock import AsyncMock, Mock

from app.room_cinema_revision_feed import (
    CinemaRevisionFeed,
)


class CinemaRevisionFeedTests(
    unittest.IsolatedAsyncioTestCase
):

    def setUp(self):
        self.feed = CinemaRevisionFeed()
        self.deliver = AsyncMock()

        self.reader = Mock(return_value={
            "room-a": ("epoch-a", 1),
        })

    async def tick(self, active):
        await self.feed.tick(
            active,
            self.deliver,
            reader=self.reader,
        )

    async def test_initial_hint(self):
        await self.tick({
            "room-a": {"socket-a"},
        })

        self.deliver.assert_awaited_once_with(
            "room-a",
            frozenset({"socket-a"}),
        )

    async def test_unchanged_revision_no_hint(self):
        active = {
            "room-a": {"socket-a"},
        }

        await self.tick(active)
        self.deliver.reset_mock()

        await self.tick(active)

        self.deliver.assert_not_awaited()

    async def test_changed_room_only(self):
        active = {
            "room-a": {"socket-a"},
            "room-b": {"socket-b"},
        }

        self.reader.return_value = {
            "room-a": ("epoch-a", 1),
            "room-b": ("epoch-a", 2),
        }

        await self.tick(active)
        self.deliver.reset_mock()

        self.reader.return_value = {
            "room-a": ("epoch-a", 2),
            "room-b": ("epoch-a", 2),
        }

        await self.tick(active)

        self.deliver.assert_awaited_once_with(
            "room-a",
            frozenset({"socket-a"}),
        )

    async def test_new_subscriber_catchup(self):
        await self.tick({
            "room-a": {"socket-a"},
        })

        self.deliver.reset_mock()

        await self.tick({
            "room-a": {
                "socket-a",
                "socket-b",
            },
        })

        self.deliver.assert_awaited_once_with(
            "room-a",
            frozenset({"socket-b"}),
        )

    async def test_empty_rooms_no_database(self):
        await self.tick({})

        self.reader.assert_not_called()
        self.deliver.assert_not_awaited()

        self.assertEqual(
            self.feed.seen, {}
        )

    async def test_failed_delivery_retried(self):
        active = {
            "room-a": {"socket-a"},
        }

        self.deliver.side_effect = RuntimeError(
            "Delivery failed"
        )

        with self.assertRaises(RuntimeError):
            await self.tick(active)

        self.assertEqual(self.feed.seen, {})

        self.deliver.side_effect = None
        self.deliver.reset_mock()

        await self.tick(active)

        self.deliver.assert_awaited_once()

    async def test_activation_epoch_changed(self):
        active = {
            "room-a": {"socket-a"},
        }

        await self.tick(active)
        self.deliver.reset_mock()

        self.reader.return_value = {
            "room-a": ("epoch-b", 1),
        }

        await self.tick(active)

        self.deliver.assert_awaited_once()

    async def test_disabled_clears_tracking(self):
        active = {
            "room-a": {"socket-a"},
        }

        await self.tick(active)

        self.reader.return_value = {}
        self.deliver.reset_mock()

        await self.tick(active)

        self.assertEqual(self.feed.seen, {})
        self.deliver.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
