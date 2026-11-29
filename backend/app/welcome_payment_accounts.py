"""Server-authoritative Google Play account binding."""

import re

from fastapi import HTTPException
from sqlalchemy import select

from .models import User
from .play_billing import _account_hash
from .welcome_purchase_models import WelcomePaymentAccount


def bind_account(db, user_id):
    """Caller owns transaction. Never accepts client hashes."""

    user = db.scalar(
        select(User)
        .where(User.id == user_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )

    if user is None or not user.is_active:
        raise HTTPException(403, "Invalid account")

    expected = _account_hash(user.id)

    existing = db.scalar(
        select(WelcomePaymentAccount)
        .where(
            WelcomePaymentAccount.user_id == user.id
        )
        .execution_options(populate_existing=True)
    )

    if existing is not None:

        if existing.account_hash != expected:
            raise HTTPException(
                409, "Account binding conflict"
            )

        return existing

    collision = db.get(
        WelcomePaymentAccount,
        expected,
        populate_existing=True,
    )

    if collision is not None:
        raise HTTPException(
            409, "Account binding conflict"
        )

    binding = WelcomePaymentAccount(
        account_hash=expected,
        user_id=user.id,
    )

    db.add(binding)
    db.flush()

    return binding


def resolve_account(db, account_hash):
    """Resolve a Google-verified account identifier."""

    if (
        not isinstance(account_hash, str)
        or re.fullmatch(
            r"[a-f0-9]{64}", account_hash
        ) is None
    ):
        raise HTTPException(
            422, "Invalid account identifier"
        )

    binding = db.get(
        WelcomePaymentAccount,
        account_hash,
        populate_existing=True,
    )

    if binding is None:
        raise HTTPException(
            404, "Account binding not found"
        )

    user = db.get(
        User,
        binding.user_id,
        populate_existing=True,
    )

    if user is None or not user.is_active:
        raise HTTPException(403, "Invalid account")

    if _account_hash(user.id) != account_hash:
        raise HTTPException(
            409, "Account binding conflict"
        )

    return user.id
