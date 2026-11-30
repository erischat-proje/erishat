package com.erischat.app;

public final class PaymentOriginPolicyTest {

    private static int passed = 0;

    private static void check(boolean ok, String name) {
        if (!ok) throw new AssertionError(name);
        passed++;
        System.out.println("PASS: " + name);
    }

    private static boolean allowed(
        String scheme, String host,
        int port, String userInfo, boolean test
    ) {
        return PaymentOriginPolicy.trusted(
            scheme, host, port, userInfo, test
        );
    }

    public static void main(String[] args) {

        String prod = PaymentOriginPolicy.PROD_HOST;
        String test = PaymentOriginPolicy.TEST_HOST;

        check(!PaymentOriginPolicy.ISOLATED,
            "Production remains default");

        check(allowed("https", prod, -1, null, false),
            "Production origin accepted");

        check(allowed("https", "lidyachat.com", 443, null, false),
            "Production domain alias accepted");

        check(!allowed("https", test, -1, null, false),
            "Production rejects staging");

        check(allowed("https", test, 443, null, true),
            "Isolated origin accepted");

        check(!allowed("https", prod, 443, null, true),
            "Isolated build rejects production");

        check(!allowed("https", "lidyachat.com", -1, null, true),
            "Isolated build rejects production alias");

        for (boolean mode : new boolean[]{false, true}) {

            String host = PaymentOriginPolicy.webHost(mode);

            check(!allowed("http", host, -1, null, mode),
                "HTTP rejected: " + mode);

            check(!allowed("https", host, 8443, null, mode),
                "Unexpected port rejected: " + mode);

            check(!allowed("https", host, 443, "user", mode),
                "Userinfo rejected: " + mode);

            check(!allowed("https", host + ".evil.example",
                443, null, mode),
                "Fake domain rejected: " + mode);

            check(!allowed("https", null, 443, null, mode),
                "Missing host rejected: " + mode);
        }

        check(!PaymentOriginPolicy.apiBase(false).equals(
            PaymentOriginPolicy.apiBase(true)),
            "Production and staging APIs separated");

        check(PaymentOriginPolicy.apiBase(false).equals(
            "https://erischat-api-production.up.railway.app"),
            "Production API preserved");

        check(PaymentOriginPolicy.apiBase(true).equals(
            "https://welcome-e2e-api.lidyachat.com"),
            "Dedicated staging API");

        check(!PaymentOriginPolicy.webHost(false).equals(
            PaymentOriginPolicy.webHost(true)),
            "Web origins separated");

        System.out.println(
            "=== PAYMENT ORIGIN POLICY: "
            + passed + "/21 PASS ==="
        );
    }
}
