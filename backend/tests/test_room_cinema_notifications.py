import unittest

from unittest.mock import AsyncMock, Mock

from app.room_cinema_notifications import (
    notify_subscribers,
)


class CinemaNotificationTests(
    unittest.IsolatedAsyncioTestCase
):

    async def test_authorized_subscriber(self):
        send = AsyncMock()

        await notify_subscribers(
            [("socket-a", "user-a")],
            is_current=Mock(return_value=True),
            authorize=AsyncMock(return_value=True),
            send=send,
        )

        send.assert_awaited_once_with(
            "socket-a",
            {"type": "cinema_changed"},
        )

    async def test_unauthorized_subscriber(self):
        send = AsyncMock()

        await notify_subscribers(
            [("socket-a", "user-a")],
            is_current=Mock(return_value=True),
            authorize=AsyncMock(return_value=False),
            send=send,
        )

        send.assert_not_awaited()

    async def test_disconnected_subscriber(self):
        send = AsyncMock()
        authorize = AsyncMock()

        await notify_subscribers(
            [("socket-a", "user-a")],
            is_current=Mock(return_value=False),
            authorize=authorize,
            send=send,
        )

        authorize.assert_not_awaited()
        send.assert_not_awaited()

    async def test_connection_rechecked_after_auth(self):
        send = AsyncMock()

        await notify_subscribers(
            [("socket-a", "user-a")],
            is_current=Mock(
                side_effect=[True, False]
            ),
            authorize=AsyncMock(return_value=True),
            send=send,
        )

        send.assert_not_awaited()

    async def test_failed_recipient_isolated(self):
        delivered = []

        async def send(ws, payload):
            if ws == "broken":
                raise RuntimeError("Disconnected")

            delivered.append((ws, payload))

        await notify_subscribers(
            [
                ("broken", "user-a"),
                ("healthy", "user-b"),
            ],
            is_current=Mock(return_value=True),
            authorize=AsyncMock(return_value=True),
            send=send,
        )

        self.assertEqual(
            delivered,
            [
                ("healthy", {
                    "type": "cinema_changed",
                })
            ],
        )


if __name__ == "__main__":
    unittest.main()
