"""Strict Google Play RTDN parser.

Parsing alone does not authenticate Google.
No database, network or wallet operations.
"""

import base64
import binascii
import json
import re

from dataclasses import dataclass, field

from .welcome_play_verifier import PRODUCTS


@dataclass(frozen=True)
class RTDNEvent:

    message_id: str
    event_time_ms: int
    kind: str

    product_id: str = ""

    purchase_token: str = field(
        default="",
        repr=False,
    )


def invalid():
    return ValueError("Invalid RTDN notification")


def unique_object(pairs):

    result = {}

    for key, value in pairs:

        if key in result:
            raise invalid()

        result[key] = value

    return result


def reject_constant(value):
    raise invalid()


def parse_rtdn(
    envelope,
    expected_package,
    expected_subscription,
):
    if not isinstance(envelope, dict):
        raise invalid()

    if (
        not expected_package
        or not expected_subscription
        or envelope.get("subscription")
            != expected_subscription
    ):
        raise invalid()

    message = envelope.get("message")

    if not isinstance(message, dict):
        raise invalid()

    message_id = message.get("messageId")

    if (
        not isinstance(message_id, str)
        or re.fullmatch(
            r"[!-~]{1,128}", message_id
        ) is None
    ):
        raise invalid()

    encoded = message.get("data")

    if (
        not isinstance(encoded, str)
        or not 1 <= len(encoded) <= 16384
    ):
        raise invalid()

    try:

        raw = base64.b64decode(
            encoded,
            validate=True,
        )

        data = json.loads(
            raw.decode("utf-8"),
            object_pairs_hook=unique_object,
            parse_constant=reject_constant,
        )

    except (
        ValueError,
        UnicodeError,
        binascii.Error,
        RecursionError,
    ):
        raise invalid() from None

    if not isinstance(data, dict):
        raise invalid()

    if (
        data.get("version") != "1.0"
        or data.get("packageName")
            != expected_package
    ):
        raise invalid()

    event_time = data.get("eventTimeMillis")

    if (
        not isinstance(event_time, str)
        or re.fullmatch(
            r"[0-9]{1,16}", event_time
        ) is None
        or int(event_time) <= 0
    ):
        raise invalid()

    notification_fields = [
        key for key in data
        if key.endswith("Notification")
    ]

    if len(notification_fields) != 1:
        raise invalid()

    name = notification_fields[0]
    notification = data[name]

    if not isinstance(notification, dict):
        raise invalid()

    if name == "testNotification":

        if notification.get("version") != "1.0":
            raise invalid()

        return RTDNEvent(
            message_id,
            int(event_time),
            "test",
        )

    if name != "oneTimeProductNotification":

        return RTDNEvent(
            message_id,
            int(event_time),
            "unhandled",
        )

    if notification.get("version") != "1.0":
        raise invalid()

    notification_type = notification.get(
        "notificationType"
    )

    if (
        type(notification_type) is not int
        or notification_type not in (1, 2)
    ):
        raise invalid()

    product_id = notification.get("sku")
    token = notification.get("purchaseToken")

    if (
        not isinstance(product_id, str)
        or not 1 <= len(product_id) <= 128
        or not isinstance(token, str)
        or not 8 <= len(token) <= 4096
        or re.fullmatch(r"[!-~]+", token) is None
    ):
        raise invalid()

    if product_id not in PRODUCTS:

        return RTDNEvent(
            message_id,
            int(event_time),
            "unhandled",
        )

    return RTDNEvent(
        message_id=message_id,
        event_time_ms=int(event_time),
        kind=(
            "purchase"
            if notification_type == 1
            else "cancel"
        ),
        product_id=product_id,
        purchase_token=token,
    )
