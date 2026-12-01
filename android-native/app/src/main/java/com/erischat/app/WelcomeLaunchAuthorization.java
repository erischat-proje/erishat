package com.erischat.app;

import android.os.SystemClock;
import org.json.JSONObject;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;

final class WelcomeLaunchAuthorization {

    private static final String BASE =
        "https://erischat-api-production.up.railway.app"
        + "/v1/welcome-packages/";

    private WelcomeLaunchAuthorization() {}

    static final class Grant {

        final String productId;
        final String accountHash;
        final String currency;
        final long priceMicros;
        final long aznPriceMicros;

        private final String permitId;
        private final String requestId;

        private final long expiresAt;
        private final long monotonicExpiry;

        private final WelcomePermitState state =
            new WelcomePermitState();

        private Grant(
            String productId,
            String accountHash,
            String currency,
            long priceMicros,
            long aznPriceMicros,
            String permitId,
            String requestId,
            long expiresAt,
            long monotonicExpiry
        ) {
            this.productId = productId;
            this.accountHash = accountHash;
            this.currency = currency;
            this.priceMicros = priceMicros;
            this.aznPriceMicros = aznPriceMicros;
            this.permitId = permitId;
            this.requestId = requestId;
            this.expiresAt = expiresAt;
            this.monotonicExpiry = monotonicExpiry;
        }

        boolean matchesPrice(String currency, long micros) {
            return WelcomeLaunchPolicy.matchesPlayPrice(
                this.currency, this.priceMicros,
                currency, micros
            ) || WelcomeLaunchPolicy.matchesAznPrice(
                aznPriceMicros, currency, micros
            );
        }

        String attemptProfileId() {
            return "welcome-attempt:" + permitId;
        }

        boolean isFresh() {
            return state.usable()
                && System.currentTimeMillis() < expiresAt
                && SystemClock.elapsedRealtime()
                    < monotonicExpiry;
        }

        boolean claim() {
            return isFresh() && state.claim();
        }

        private boolean transition(
            String accessToken,
            boolean commit
        ) {

            try {

                JSONObject payload = new JSONObject()
                    .put("tier",
                        PlayProductPolicy.welcomeTier(productId))
                    .put("permit_id", permitId)
                    .put("request_id", requestId);

                JSONObject result = post(
                    commit ? "launch-commit" : "launch-release",
                    accessToken,
                    payload
                );

                if (result == null)
                    return false;

                return permitId.equals(
                        result.getString("permit_id"))
                    && requestId.equals(
                        result.getString("request_id"))
                    && productId.equals(
                        result.getString("product_id"))
                    && accountHash.equals(
                        result.getString("account_hash"))
                    && (commit ? "committed" : "released")
                        .equals(result.getString("status"))
                    && Boolean.valueOf(commit).equals(
                        result.get("launch_allowed"))
                    && Boolean.FALSE.equals(
                        result.get("credited"))
                    && Boolean.FALSE.equals(
                        result.get("wallet_changed"));

            } catch (Exception ignored) {
                return false;
            }
        }

        boolean reportCancellation(String accessToken) {

            try {

                JSONObject result = post(
                    "launch-cancel-reported",
                    accessToken,
                    new JSONObject()
                        .put("tier",
                            PlayProductPolicy.welcomeTier(productId))
                        .put("permit_id", permitId)
                        .put("request_id", requestId)
                );

                return result != null
                    && permitId.equals(result.getString("permit_id"))
                    && requestId.equals(result.getString("request_id"))
                    && "client_retry_released".equals(
                        result.getString("status"))
                    && Boolean.TRUE.equals(
                        result.get("repurchase_unlocked"))
                    && Boolean.FALSE.equals(
                        result.get("google_live_verified"))
                    && Boolean.FALSE.equals(
                        result.get("credited"))
                    && Boolean.FALSE.equals(
                        result.get("wallet_changed"))
                    && Boolean.FALSE.equals(
                        result.get("automatic_reissue"));

            } catch (Exception ignored) {
                return false;
            }
        }

        boolean commit(String accessToken) {

            if (!isFresh() || !state.beginCommit())
                return false;

            return state.finishCommit(
                transition(accessToken, true)
            ) && isFresh();
        }

        boolean release(String accessToken) {

            if (!state.beginRelease())
                return false;

            return state.finishRelease(
                transition(accessToken, false)
            );
        }
    }

    private static JSONObject post(
        String action,
        String accessToken,
        JSONObject payload
    ) {

        if (!PlayProductPolicy.validSessionToken(accessToken))
            return null;

        if (!"launch-authorize".equals(action)
            && !"launch-commit".equals(action)
            && !"launch-release".equals(action)
            && !"launch-cancel-reported".equals(action))
            return null;

        HttpsURLConnection connection = null;

        try {

            connection = (HttpsURLConnection)
                new URL(BASE + action).openConnection();

            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(10000);
            connection.setReadTimeout(10000);
            connection.setUseCaches(false);
            connection.setRequestMethod("POST");
            connection.setDoOutput(true);

            connection.setRequestProperty(
                "Authorization",
                "Bearer " + accessToken
            );

            connection.setRequestProperty(
                "Content-Type",
                "application/json"
            );

            byte[] body = payload.toString()
                .getBytes(StandardCharsets.UTF_8);

            connection.setFixedLengthStreamingMode(
                body.length
            );

            try (OutputStream out =
                     connection.getOutputStream()) {
                out.write(body);
            }

            if (connection.getResponseCode() != 200)
                return null;

            ByteArrayOutputStream response =
                new ByteArrayOutputStream();

            byte[] buffer = new byte[4096];

            try (InputStream in =
                     connection.getInputStream()) {

                int count;

                while ((count = in.read(buffer)) != -1) {

                    if (response.size() + count > 16384)
                        return null;

                    response.write(buffer, 0, count);
                }
            }

            return new JSONObject(
                response.toString("UTF-8")
            );

        } catch (Exception ignored) {
            return null;

        } finally {

            if (connection != null)
                connection.disconnect();
        }
    }

    static Grant authorize(
        String productId,
        String accessToken,
        String requestId
    ) {

        String tier =
            PlayProductPolicy.welcomeTier(productId);

        if (tier == null
            || !PlayProductPolicy.validSessionToken(accessToken)
            || !WelcomeLaunchPolicy.validRequest(requestId))
            return null;

        long started = SystemClock.elapsedRealtime();

        try {

            JSONObject data = post(
                "launch-authorize",
                accessToken,
                new JSONObject()
                    .put("tier", tier)
                    .put("request_id", requestId)
            );

            if (data == null
                || !Boolean.FALSE.equals(
                    data.get("launch_allowed"))
                || !Boolean.TRUE.equals(
                    data.get("reservation_created"))
                || !Boolean.TRUE.equals(
                    data.get("commit_required"))
                || !Boolean.FALSE.equals(
                    data.get("credited")))
                return null;

            String accountHash =
                data.getString("account_hash");

            String permitId =
                data.getString("permit_id");

            if (!WelcomeLaunchPolicy.validBinding(
                productId,
                requestId,
                data.getString("product_id"),
                data.getString("tier"),
                data.getString("request_id"),
                accountHash,
                permitId,
                data.getString("intent_id")
            )) return null;

            Object rawPrice =
                data.get("catalog_price_kurus");

            Object rawMicros =
                data.get("price_micros");

            if (!(rawPrice instanceof Integer)
                || !(rawMicros instanceof Integer
                    || rawMicros instanceof Long))
                return null;

            int priceKurus = (Integer) rawPrice;

            long priceMicros =
                ((Number) rawMicros).longValue();

            String currency =
                data.getString("currency");

            if (!WelcomeLaunchPolicy.validServerPrice(
                currency, priceKurus, priceMicros
            )) return null;

            long aznPriceMicros = 0L;

            if (data.has("azn_price_micros")) {
                Object rawAzn = data.get("azn_price_micros");

                if (!(rawAzn instanceof Integer
                    || rawAzn instanceof Long))
                    return null;

                aznPriceMicros =
                    ((Number) rawAzn).longValue();

                if (!WelcomeLaunchPolicy.validAznPrice(
                    aznPriceMicros
                )) return null;
            }

            long expiresAt = OffsetDateTime.parse(
                data.getString("expires_at")
            ).toInstant().toEpochMilli();

            long now = System.currentTimeMillis();

            if (!WelcomeLaunchPolicy.validWindow(
                now, expiresAt
            )) return null;

            long monotonicExpiry = Math.min(
                started + 90000L,
                SystemClock.elapsedRealtime()
                    + expiresAt - now
            );

            if (monotonicExpiry <=
                SystemClock.elapsedRealtime())
                return null;

            return new Grant(
                productId,
                accountHash,
                currency,
                priceMicros,
                aznPriceMicros,
                permitId,
                requestId,
                expiresAt,
                monotonicExpiry
            );

        } catch (Exception ignored) {
            return null;
        }
    }
}
