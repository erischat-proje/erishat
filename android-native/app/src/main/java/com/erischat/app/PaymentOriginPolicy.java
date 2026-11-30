package com.erischat.app;

/**
 * V23: Strict separation between commercial and E2E origins.
 * E2E mode remains disabled until infrastructure is ready.
 */
final class PaymentOriginPolicy {

    static final boolean ISOLATED = false;

    static final String PROD_HOST =
        "www.lidyachat.com";

    static final String PROD_API =
        "https://erischat-api-production.up.railway.app";

    static final String TEST_HOST =
        "welcome-e2e.lidyachat.com";

    static final String TEST_API =
        "https://welcome-e2e-api.lidyachat.com";

    private PaymentOriginPolicy() {}

    static String webHost(boolean isolated) {
        return isolated ? TEST_HOST : PROD_HOST;
    }

    static String apiBase(boolean isolated) {
        return isolated ? TEST_API : PROD_API;
    }

    static boolean trusted(
        String scheme,
        String host,
        int port,
        String userInfo,
        boolean isolated
    ) {
        if (!"https".equals(scheme)
                || host == null
                || userInfo != null
                || (port != -1 && port != 443)) {
            return false;
        }

        if (isolated) {
            return TEST_HOST.equals(host);
        }

        return PROD_HOST.equals(host)
            || "lidyachat.com".equals(host);
    }
}
