package com.erischat.app;

final class WelcomeSessionPolicy {

    private WelcomeSessionPolicy() {}

    static boolean matches(
        String expectedToken,
        String webViewResult
    ) {

        if (!PlayProductPolicy.validSessionToken(
                expectedToken))
            return false;

        if (webViewResult == null)
            return false;

        // Session tokens contain only safe ASCII characters.
        // WebView returns JavaScript strings as JSON strings.

        return ("\"" + expectedToken + "\"")
            .equals(webViewResult);
    }

    static boolean allowed(
        int expectedPage,
        int currentPage,
        int expectedGeneration,
        int currentGeneration,
        boolean trusted,
        boolean resumed,
        boolean finishing,
        boolean destroyed
    ) {

        return expectedPage == currentPage
            && expectedGeneration == currentGeneration
            && trusted
            && resumed
            && !finishing
            && !destroyed;
    }
}
