"""Google Cloud Pub/Sub push authentication."""

import os
import re

from fastapi import HTTPException
from google.auth.transport.requests import Request
from google.oauth2 import id_token


def enabled():

    return os.getenv(
        "LIDYACHAT_WELCOME_RTDN_ENABLED",
        "false",
    ).strip().lower() == "true"


class BoundedGoogleRequest(Request):

    def __call__(self, *args, **kwargs):

        kwargs["timeout"] = 10

        return super().__call__(*args, **kwargs)


def authenticate_push(authorization):

    if not enabled():

        raise HTTPException(
            503, "RTDN disabled"
        )

    audience = os.getenv(
        "LIDYACHAT_RTDN_AUDIENCE", ""
    ).strip()

    email = os.getenv(
        "LIDYACHAT_RTDN_SERVICE_EMAIL", ""
    ).strip()

    subject = os.getenv(
        "LIDYACHAT_RTDN_SERVICE_SUBJECT", ""
    ).strip()

    if (
        not audience
        or len(audience) > 2048
        or not email.endswith(".gserviceaccount.com")
        or re.fullmatch(
            r"[0-9]{1,64}", subject
        ) is None
    ):

        raise HTTPException(
            503, "RTDN configuration unavailable"
        )

    if (
        not isinstance(authorization, str)
        or len(authorization) > 8192
    ):

        raise HTTPException(
            401, "RTDN authentication failed"
        )

    match = re.fullmatch(
        r"Bearer ([A-Za-z0-9_-]+\."
        r"[A-Za-z0-9_-]+\."
        r"[A-Za-z0-9_-]+)",
        authorization,
        flags=re.IGNORECASE,
    )

    if match is None:

        raise HTTPException(
            401, "RTDN authentication failed"
        )

    try:

        claims = id_token.verify_oauth2_token(
            match.group(1),
            BoundedGoogleRequest(),
            audience=audience,
            clock_skew_in_seconds=0,
        )

    except Exception:

        # Never expose JWTs, credentials or Google
        # authentication diagnostics to the caller.

        raise HTTPException(
            401, "RTDN authentication failed"
        ) from None

    if (
        not isinstance(claims, dict)
        or claims.get("iss") not in (
            "accounts.google.com",
            "https://accounts.google.com",
        )
        or claims.get("aud") != audience
        or claims.get("email") != email
        or claims.get("email_verified") is not True
        or claims.get("sub") != subject
    ):

        raise HTTPException(
            403, "RTDN sender rejected"
        )

    return True
