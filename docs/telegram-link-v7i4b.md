# Telegram account association — V7I.4B (backend foundation)

Default off. No login provider, wallet, payment, permissions, moderation or account ownership changes.

Environment (only for a future isolated deployment; do not activate during this stage):
- `TELEGRAM_LINKING_ENABLED=false`
- `TELEGRAM_LINK_SERVICE_SECRET` (independent random URL-safe secret; never a Telegram token or WooCommerce key)
- `TELEGRAM_LINK_BOT_ID` (verified bot numeric identifier)

Proposed new routes added to the existing FastAPI app:
1. `POST /v1/me/telegram-link/ticket` — active LidyaChat bearer session, returns 43-character ticket, five-minute TTL.
2. `POST /v1/telegram-link/claim` — trusted bot backend only, header `X-LidyaChat-Telegram-Secret`, JSON `ticket`, `bot_id`, `telegram_user_id` (strict positive integers for IDs). The Telegram ID must be extracted from an authentic private chat update, never user-supplied text. Returns a 22-character confirmation code, not a linked account. Deliver that code only to the same user's private chat. Do not log or persist either raw code in the bot.
3. `GET /v1/me/telegram-link/status` — authenticated user; pending confirmation visible only to the issuing session; show the Telegram ID and request explicit user confirmation.
4. `POST /v1/me/telegram-link/confirm` — same live LidyaChat bearer session, JSON `confirmation`, finalizes only after the second code. Three incorrect confirmation attempts exhaust the pending ticket. A new ticket invalidates the old one.

All identifiers returned to the browser are strings. No user credentials are sent to Telegram. Claim never provides LidyaChat user ID, login credential or role. SQL uniqueness prevents concurrent confirmation from associating the same Telegram user with multiple LidyaChat accounts under the configured bot. Both new tables have user FKs with cascade deletion. Session revocation is checked at claim and confirm. Expired pending rows are unusable; replacement/deletion removes them. Periodic retention cleanup, unlink, bot command integration, app UI, live authorization checks, full app tests and PostgreSQL concurrency tests remain separate stages. Do not enable until both-sided unlink, deletion, retention, and actual end-to-end tests are verified.

The included isolated tests use real User/UserSession models and SQLite foreign keys, with a mocked rate-counter call. They do not establish PostgreSQL lock behavior or full API startup. Real service counter, account deletion workflow, revocation races and app policy integration must be verified before activation.
