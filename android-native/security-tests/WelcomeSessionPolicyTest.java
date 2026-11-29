package com.erischat.app;

public class WelcomeSessionPolicyTest {

    private static int passed = 0;

    private static void check(
        boolean result, String name
    ) {

        if (!result)
            throw new AssertionError(name);

        passed++;

        System.out.println("PASS: " + name);
    }

    public static void main(String[] args) {

        String token = "a".repeat(48);
        String other = "b".repeat(48);
        String quoted = "\"" + token + "\"";

        check(
            WelcomeSessionPolicy.matches(token, quoted),
            "Active session accepted"
        );

        check(
            !WelcomeSessionPolicy.matches(
                token, "\"" + other + "\""
            ),
            "Different account rejected"
        );

        check(
            !WelcomeSessionPolicy.matches(token, null),
            "Missing WebView result rejected"
        );

        check(
            !WelcomeSessionPolicy.matches(token, "null"),
            "Logged out session rejected"
        );

        check(
            !WelcomeSessionPolicy.matches(token, "\"\""),
            "Empty active session rejected"
        );

        check(
            !WelcomeSessionPolicy.matches(null, quoted),
            "Missing expected token rejected"
        );

        check(
            !WelcomeSessionPolicy.matches("", quoted),
            "Empty expected token rejected"
        );

        check(
            !WelcomeSessionPolicy.matches(
                "short", "\"short\""
            ),
            "Short token rejected"
        );

        String oversized = "a".repeat(513);

        check(
            !WelcomeSessionPolicy.matches(
                oversized, "\"" + oversized + "\""
            ),
            "Oversized token rejected"
        );

        String unsafe = token + "<script>";

        check(
            !WelcomeSessionPolicy.matches(
                unsafe, "\"" + unsafe + "\""
            ),
            "Unsafe token rejected"
        );

        check(
            !WelcomeSessionPolicy.matches(token, token),
            "Malformed JSON result rejected"
        );

        check(
            !WelcomeSessionPolicy.matches(token, "true"),
            "Boolean result rejected"
        );

        check(
            !WelcomeSessionPolicy.matches(token, "{}"),
            "Object result rejected"
        );

        check(
            !WelcomeSessionPolicy.matches(
                token, "[\"" + token + "\"]"
            ),
            "Array result rejected"
        );

        check(
            !WelcomeSessionPolicy.matches(
                token, quoted + " "
            ),
            "Unexpected response suffix rejected"
        );

        check(
            WelcomeSessionPolicy.allowed(
                1, 1, 2, 2,
                true, true, false, false
            ),
            "Valid payment context accepted"
        );

        check(
            !WelcomeSessionPolicy.allowed(
                1, 2, 2, 2,
                true, true, false, false
            ),
            "Page navigation rejected"
        );

        check(
            !WelcomeSessionPolicy.allowed(
                1, 1, 2, 3,
                true, true, false, false
            ),
            "Cancelled request rejected"
        );

        check(
            !WelcomeSessionPolicy.allowed(
                1, 1, 2, 2,
                false, true, false, false
            ),
            "Untrusted origin rejected"
        );

        check(
            !WelcomeSessionPolicy.allowed(
                1, 1, 2, 2,
                true, false, false, false
            ),
            "Background activity rejected"
        );

        check(
            !WelcomeSessionPolicy.allowed(
                1, 1, 2, 2,
                true, true, true, false
            ),
            "Finishing activity rejected"
        );

        check(
            !WelcomeSessionPolicy.allowed(
                1, 1, 2, 2,
                true, true, false, true
            ),
            "Destroyed activity rejected"
        );

        check(
            !WelcomeSessionPolicy.allowed(
                1, 2, 2, 3,
                false, false, true, true
            ),
            "Invalid combined context rejected"
        );

        check(
            !WelcomeSessionPolicy.allowed(
                1, 1, 2, 3,
                true, true, false, false
            ),
            "Old request after resume rejected"
        );

        if (passed != 24)
            throw new AssertionError("Wrong test count");

        System.out.println(
            "=== WELCOME SESSION POLICY: 24/24 PASS ==="
        );
    }
}
