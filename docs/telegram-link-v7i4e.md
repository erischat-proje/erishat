# V7I.4E — own-profile Telegram association panel

Uses existing ErisPlatform bearer transport and `/me/telegram-link/{status,ticket,confirm}` routes. No service secret, new endpoint, storage entry, login provider or payment/role changes. Existing backend defaults remain OFF. 503/404 hides issue action. No activation or deployment in this stage.

Open from own profile, create a ticket, copy the `/linkaccount` command explicitly, open the fixed bot link (no code in URL), send the command privately, return and manually refresh status. Pending confirmation shows the server-provided Telegram ID as a string. Enter the second code received in the bot and confirm; success requires API success and matching ID. Only locally issued tickets have a known countdown; restored pending state relies on server expiry. New ticket invalidates previous one. Close, view exit, auth changes, pagehide clear UI state; external clipboard and Telegram history cannot be erased by this page. No automatic write retries. Status errors are localized and do not display raw API error text.

Uses shared theme variables and separate right-side SVG icons; TR/AZ translation keys added to existing AZ dictionary. No new approved PNG motifs, global palette edits or other language additions. Full browser/WebView, visual appearance, packaging and real HTTPS tests remain pending.

**Before activation:** strengthen the confirmation request to bind the displayed Telegram ID to the transaction under server lock (current backend contract accepts only the confirmation code; response mismatch is detected only after server processing). Unlink, account deletion workflow, retention and live two-sided tests remain pending. Do not enable this feature until these are complete.

Run `node scripts/telegram-link-v7i4e-test.js` for isolated controller tests. These are mocked transport tests, not a full browser or real service test.
