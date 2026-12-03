package com.erischat.app;

import android.app.Activity;
import android.webkit.WebView;

import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.rewarded.RewardedAd;
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback;
import com.google.android.gms.ads.rewarded.ServerSideVerificationOptions;

import java.util.function.BooleanSupplier;
import java.util.function.IntSupplier;
import org.json.JSONObject;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;

/**
 * V15.4.1: Native rewarded ads.
 * Only verified server callbacks can credit Lidya.
 */
final class LidyaRewardedAds {

    private static final String TEST_REWARDED_AD_UNIT =
        "ca-app-pub-3940256099942544/5224354917";

    private static final String REAL_REWARDED_AD_UNIT =
        "ca-app-pub-9842221080536523/8782909853";

    private final Activity activity;
    private final WebView webView;
    private final BooleanSupplier trusted;
    private final BooleanSupplier foreground;
    private final IntSupplier pageGeneration;

    private boolean loading;
    private boolean closed;

    private final ConsentInformation consent;
    private boolean consentBusy;
    private boolean consentChecked;
    private boolean sdkInitializing;
    private boolean sdkReady;

    LidyaRewardedAds(
        Activity activity,
        WebView webView,
        BooleanSupplier trusted,
        BooleanSupplier foreground,
        IntSupplier pageGeneration
    ) {
        this.activity = activity;
        this.webView = webView;
        this.trusted = trusted;
        this.foreground = foreground;
        this.pageGeneration = pageGeneration;

        consent = UserMessagingPlatform
            .getConsentInformation(activity);
    }

    void onResume() {
        if (!closed && !consentChecked && !consentBusy) {
            prepareConsent();
        }
    }

    private void initializeAdsIfAllowed() {

        if (closed || !consentChecked
                || consentBusy || !consent.canRequestAds()
                || sdkInitializing || sdkReady) {
            return;
        }

        sdkInitializing = true;

        new Thread(() -> {
            try {
                MobileAds.initialize(activity, status ->
                    activity.runOnUiThread(() -> {
                        sdkInitializing = false;
                        if (!closed) sdkReady = true;
                    })
                );
            } catch (RuntimeException error) {
                activity.runOnUiThread(() ->
                    sdkInitializing = false
                );
            }
        }, "lidya-ads-init").start();
    }

    private void prepareConsent() {

        if (closed || consentBusy
                || !foreground.getAsBoolean()) {
            return;
        }

        consentBusy = true;
        consentChecked = false;

        ConsentRequestParameters params =
            new ConsentRequestParameters.Builder()
                .build();

        try {
            consent.requestConsentInfoUpdate(
                activity,
                params,
                () -> {
                    if (closed) return;

                    UserMessagingPlatform
                        .loadAndShowConsentFormIfRequired(
                            activity,
                            error -> {
                                consentBusy = false;
                                consentChecked = true;

                                initializeAdsIfAllowed();
                            }
                        );
                },

                error -> {
                    consentBusy = false;
                    consentChecked = true;

                    initializeAdsIfAllowed();
                }
            );

        } catch (RuntimeException error) {
            consentBusy = false;
            consentChecked = false;
        }
    }

    // Shared UMP and SDK readiness for native/banner ads.
    boolean canRequestPassiveAds() {
        return !closed
            && trusted.getAsBoolean()
            && foreground.getAsBoolean()
            && consentChecked
            && !consentBusy
            && consent.canRequestAds()
            && sdkReady
            && !loading;
    }

    void showPrivacyOptions() {

        if (closed || !trusted.getAsBoolean()
                || !foreground.getAsBoolean()) {
            return;
        }

        if (loading || consentBusy) {
            privacyEvent("busy");
            return;
        }

        if (!consentChecked) {
            prepareConsent();
            privacyEvent("pending");
            return;
        }

        if (consent.getPrivacyOptionsRequirementStatus()
                != ConsentInformation
                    .PrivacyOptionsRequirementStatus.REQUIRED) {

            privacyEvent("not_required");
            return;
        }

        consentBusy = true;

        try {
            UserMessagingPlatform.showPrivacyOptionsForm(
                activity,
                error -> {
                    consentBusy = false;

                    initializeAdsIfAllowed();

                    privacyEvent(
                        error == null ? "updated" : "error"
                    );
                }
            );
        } catch (RuntimeException error) {
            consentBusy = false;
            privacyEvent("error");
        }
    }

    private void privacyEvent(String status) {
        if (closed || !trusted.getAsBoolean()) return;

        webView.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent("
            + "'lidyachat:ad-privacy',{detail:{status:"
            + JSONObject.quote(status)
            + "}}));",
            null
        );
    }

    private boolean valid(int generation) {
        return !closed
            && trusted.getAsBoolean()
            && generation == pageGeneration.getAsInt();
    }

    void showAd(String customData, boolean requestReal) {

        final int generation = pageGeneration.getAsInt();

        if (!valid(generation)) return;

        final String claim =
            customData == null ? "" : customData;

        if ((!claim.isEmpty()
                && !claim.matches("[A-Za-z0-9_-]{24,128}"))
                || (requestReal && claim.isEmpty())) {
            event("invalid_custom_data", claim, generation);
            return;
        }

        if (!foreground.getAsBoolean() || loading) {
            event("unavailable", claim, generation);
            return;
        }

        if (requestReal && !BuildConfig.LIDYA_REAL_REWARDED_ADS) {
            event("release_disabled", claim, generation);
            return;
        }

        if (!consentChecked || consentBusy
                || !consent.canRequestAds()) {

            if (!consentBusy) prepareConsent();

            event("consent_required", claim, generation);
            return;
        }

        if (!sdkReady) {
            initializeAdsIfAllowed();
            event("sdk_preparing", claim, generation);
            return;
        }

        final boolean realAd =
            requestReal
            && BuildConfig.LIDYA_REAL_REWARDED_ADS
            && !claim.isEmpty();

        loading = true;

        event("loading", claim, generation);

        try {

            RewardedAd.load(
                activity,
                realAd
                    ? REAL_REWARDED_AD_UNIT
                    : TEST_REWARDED_AD_UNIT,

                new AdRequest.Builder().build(),

                new RewardedAdLoadCallback() {

                    @Override
                    public void onAdFailedToLoad(
                        LoadAdError error
                    ) {
                        loading = false;

                        android.util.Log.e(
                            "LidyaAdMob",
                            "Rewarded load failed: code="
                            + error.getCode()
                        );

                        event(
                            "load_error_" + error.getCode(),
                            claim,
                            generation
                        );
                    }

                    @Override
                    public void onAdLoaded(RewardedAd ad) {

                        if (!valid(generation)
                                || !foreground.getAsBoolean()
                                || consentBusy
                                || !consent.canRequestAds()) {
                            loading = false;

                            event(
                                "unavailable",
                                claim,
                                generation
                            );

                            return;
                        }

                        try {

                            if (realAd) {
                                ad.setServerSideVerificationOptions(
                                    new ServerSideVerificationOptions
                                        .Builder()
                                        .setCustomData(claim)
                                        .build()
                                );
                            }

                            ad.setFullScreenContentCallback(
                                new FullScreenContentCallback() {

                                    @Override
                                    public void
                                    onAdDismissedFullScreenContent() {

                                        loading = false;

                                        event(
                                            "closed",
                                            claim,
                                            generation
                                        );
                                    }

                                    @Override
                                    public void
                                    onAdFailedToShowFullScreenContent(
                                        AdError error
                                    ) {

                                        loading = false;

                                        event(
                                            "unavailable",
                                            claim,
                                            generation
                                        );
                                    }
                                }
                            );

                            // Keep the lock until ad dismissal.
                            ad.show(activity, reward -> {

                                // Never credit currency here.
                                event(
                                    realAd
                                        ? "reward_pending_ssv"
                                        : "test_completed_no_credit",

                                    claim,
                                    generation
                                );

                            });

                        } catch (RuntimeException error) {

                            loading = false;

                            event(
                                "unavailable",
                                claim,
                                generation
                            );
                        }
                    }
                }
            );

        } catch (RuntimeException error) {

            loading = false;

            event("unavailable", claim, generation);
        }
    }

    private void event(
        String status,
        String claim,
        int generation
    ) {

        // Events must survive Activity pause during an ad.
        // Never deliver events into a different document.

        if (!valid(generation)) return;

        webView.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent("
            + "'lidyachat:rewarded-ad',{detail:{status:"
            + JSONObject.quote(status)
            + ",claim:"
            + JSONObject.quote(claim)
            + "}}));",

            null
        );
    }

    void close() {
        closed = true;
        loading = false;
    }
}
