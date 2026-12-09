"""Authenticated account-scoped Cinema search protection."""

from fastapi import HTTPException

from .room_cinema_cache import CinemaSearchStore
from .security_limits import enforce_limit


SEARCH_MINUTE_LIMIT = 6
SEARCH_HOUR_LIMIT = 20
UPSTREAM_DAILY_LIMIT = 15


def account_actor(user_id):
    if (
        not isinstance(user_id, str)
        or not user_id
        or len(user_id) > 64
        or not user_id.isascii()
        or not all(
            c.isalnum() or c in "-_"
            for c in user_id
        )
    ):
        raise HTTPException(
            status_code=401,
            detail="cinema_authentication_required",
        )

    return "account:" + user_id


class AccountCinemaSearchStore(CinemaSearchStore):
    """One authenticated actor per search-store instance."""

    def __init__(self, user_id, *args, **kwargs):
        self.actor = account_actor(user_id)
        super().__init__(*args, **kwargs)

    def search(
        self,
        query,
        category="all",
        language="tr",
    ):
        enforce_limit(
            self.actor,
            "cinema_search_minute",
            SEARCH_MINUTE_LIMIT,
            60,
        )

        enforce_limit(
            self.actor,
            "cinema_search_hour",
            SEARCH_HOUR_LIMIT,
            3600,
        )

        return super().search(
            query,
            category,
            language,
        )

    def reserve_quota(self, endpoint):
        # Cache hits never reach the upstream quota
        # reservation path.

        if endpoint == "search":
            enforce_limit(
                self.actor,
                "cinema_youtube_upstream_daily",
                UPSTREAM_DAILY_LIMIT,
                86400,
            )

        # Retain the existing shared global quota.
        return super().reserve_quota(endpoint)


def search_for_user(
    user_id,
    query,
    category="all",
    language="tr",
):
    # user_id must come from the authenticated server
    # identity, never a client-provided user ID.

    store = AccountCinemaSearchStore(user_id)

    return store.search(
        query,
        category,
        language,
    )
