package com.erischat.app;

import android.app.Activity;
import android.webkit.WebView;
import com.android.billingclient.api.*;
import org.json.JSONObject;
import java.util.Collections;
import java.util.List;

/** Single Play Billing client: catalog, checkout and recovery; backend alone grants entitlements. */
public final class PlayBillingCatalog {
    private final Activity activity;
    private final WebView webView;
    private final BillingClient billing;
    private volatile boolean closed = false;

    // Capability only: backend allowlist and committed launch grant remain mandatory.
    private static final boolean
        WELCOME_NATIVE_LAUNCH_ENABLED = true;

    private final PaymentFlowGate paymentGate =
        new PaymentFlowGate();

    private final android.os.Handler paymentHandler =
        new android.os.Handler(
            android.os.Looper.getMainLooper()
        );


    private static final class WelcomeCancelContext {

        final PaymentFlowGate.Ticket ticket;
        final WelcomeLaunchAuthorization.Grant grant;
        final String accessToken;

        final long started =
            android.os.SystemClock.elapsedRealtime();

        WelcomeCancelContext(
            PaymentFlowGate.Ticket ticket,
            WelcomeLaunchAuthorization.Grant grant,
            String accessToken
        ) {
            this.ticket = ticket;
            this.grant = grant;
            this.accessToken = accessToken;
        }
    }

    private volatile WelcomeCancelContext cancelContext;

    public PlayBillingCatalog(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
        billing = BillingClient.newBuilder(activity)
            .setListener((result, purchases) -> {

                if (closed)
                    return;

                String welcomeProduct =
                    paymentGate.launchedWelcomeProduct();

                if (welcomeProduct != null &&
                    (result.getResponseCode() !=
                        BillingClient.BillingResponseCode.OK ||
                     purchases == null ||
                     purchases.isEmpty())) {

                    String state =
                        result.getResponseCode() ==
                            BillingClient.BillingResponseCode.USER_CANCELED
                        ? "cancel_reported"
                        : "payment_unknown";

                    // No correlated receipt: retain the lock.
                    // This is advisory, never cancellation proof.

                    if (result.getResponseCode() ==
                            BillingClient.BillingResponseCode.USER_CANCELED
                        && (purchases == null ||
                            purchases.isEmpty())) {

                        // Release only the local UI gate.
                        // The backend remains authoritative.
                        WelcomeCancelContext captured =
                            cancelContext;

                        if (paymentGate.finishWelcomeCancellation(
                                welcomeProduct)) {

                            cancelContext = null;

                            if (captured != null &&
                                welcomeProduct.equals(
                                    captured.grant.productId)) {

                                scheduleCancelledWelcome(captured);
                            }
                        }
                    }

                    welcomeNotice(welcomeProduct, state);

                    return;
                }


                if (purchases != null &&
                    !purchases.isEmpty()) {

                    for (Purchase purchase : purchases) {

                        if (purchase.getProducts() != null &&
                            purchase.getProducts().size() == 1) {

                            String product =
                                purchase.getProducts().get(0);

                            if (!PlayProductPolicy.isWelcome(product)
                                || (
                                    result.getResponseCode() ==
                                        BillingClient.BillingResponseCode.OK
                                    && (
                                        purchase.getPurchaseState() ==
                                            Purchase.PurchaseState.PENDING
                                        || purchase.getPurchaseState() ==
                                            Purchase.PurchaseState.PURCHASED
                                    )
                                )) {

                                if (PlayProductPolicy.isWelcome(product)) {

                                    AccountIdentifiers identifiers =
                                        purchase.getAccountIdentifiers();

                                    String accountHash =
                                        identifiers == null
                                        ? null
                                        : identifiers.getObfuscatedAccountId();

                                    if (paymentGate.finishWelcomeCallback(
                                            product, accountHash)) {

                                        cancelContext = null;
                                    }

                                } else {

                                    paymentGate.finishCallback(
                                        product, false
                                    );
                                }
                            }
                        }
                    }

                } else if (
                    result.getResponseCode() !=
                        BillingClient.BillingResponseCode.OK
                ) {

                    paymentGate.finishCallback(null, true);
                }

                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK && purchases != null) {
                    for (Purchase purchase : purchases) onPurchase(purchase);
                } else if (result.getResponseCode() != BillingClient.BillingResponseCode.USER_CANCELED) {
                    report("", "purchase_failed", "Google Play error " + result.getResponseCode());
                } else {
                    report("", "cancelled", "Purchase cancelled");
                }
            })
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .enableAutoServiceReconnection().build();
    }

    private void emit(String event, JSONObject detail) {
        activity.runOnUiThread(() -> {
            if (closed || activity.isFinishing() || activity.isDestroyed()) return;
            try {
                android.net.Uri uri = android.net.Uri.parse(webView.getUrl());
                String host = uri.getHost();
                if (!"https".equals(uri.getScheme()) || (uri.getPort() != -1 && uri.getPort() != 443)
                    || !("lidyachat.com".equals(host) || "www.lidyachat.com".equals(host))) return;
                webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('" + event
                   + "',{detail:" + detail.toString() + "}));", null);
            } catch (Exception error) {
                android.util.Log.w("PlayBilling", "Delivery to trusted site failed", error);
            }
        });
    }

    private void report(String productId, String state, String detail) {
        try {
            JSONObject message = new JSONObject();
            message.put("productId", productId);
            message.put("state", state);
            message.put("detail", detail);
            emit("lidyachat:play-catalog", message);
            emit("lidyachat:play-payment-status", message);
        } catch (Exception ignored) { }
    }

    private void reportAvailablePrice(ProductDetails product) {
        try {
            JSONObject message = new JSONObject();
            message.put("productId", product.getProductId());
            message.put("state", "available");

            if (PlayProductPolicy.isStandard(product.getProductId())) {
                List<ProductDetails.OneTimePurchaseOfferDetails>
                    offers = product.getOneTimePurchaseOfferDetailsList();

                ProductDetails.OneTimePurchaseOfferDetails selected = null;

                if (offers != null) {
                    for (ProductDetails.OneTimePurchaseOfferDetails offer : offers) {
                        if ("standart".equals(offer.getPurchaseOptionId())
                            && offer.getOfferId() == null) {

                            if (selected != null) {
                                report(product.getProductId(),
                                    "invalid_offer", "Ambiguous price");
                                return;
                            }

                            selected = offer;
                        }
                    }
                }

                if (selected == null) {
                    report(product.getProductId(),
                        "offer_missing", "Price unavailable");
                    return;
                }

                message.put("formattedPrice",
                    selected.getFormattedPrice());

                message.put("currency",
                    selected.getPriceCurrencyCode());
            }

            emit("lidyachat:play-catalog", message);

        } catch (Exception error) {
            report(product.getProductId(),
                "query_failed", "Price unavailable");
        }
    }

    private void connect(Runnable whenReady, String productId) {
        if (closed) return;
        if (billing.isReady()) { whenReady.run(); return; }
        billing.startConnection(new BillingClientStateListener() {
            @Override public void onBillingSetupFinished(BillingResult result) {
                if (result.getResponseCode() == BillingClient.BillingResponseCode.OK) whenReady.run();
                else report(productId, "unavailable", "Billing error " + result.getResponseCode());
            }
            @Override public void onBillingServiceDisconnected() {
                report(productId, "disconnected", "Billing disconnected");
            }
        });
    }

    private static boolean validProduct(String productId) {
        return PlayProductPolicy.isKnown(productId);
    }

    public void query(String productId) {
        if (!validProduct(productId)) { report("", "invalid_product", "Invalid product"); return; }
        connect(() -> lookup(productId, false, null, null, () -> true), productId);
    }


    private PaymentFlowGate.Ticket acquirePayment(
        String productId
    ) {

        if (closed)
            return null;

        PaymentFlowGate.Ticket ticket =
            paymentGate.acquire(productId);

        if (ticket == null) {

            report(
                productId,
                "payment_busy",
                "Another payment is active"
            );

            return null;
        }

        paymentHandler.postDelayed(() -> {

            if (paymentGate.abortPreparing(ticket)) {

                report(
                    productId,
                    "preparation_timeout",
                    "Payment preparation expired"
                );
            }

        }, 30000L);

        return ticket;
    }

    private void failPreparation(
        PaymentFlowGate.Ticket ticket,
        String productId,
        String state
    ) {

        if (ticket == null ||
            paymentGate.abortPreparing(ticket)) {

            report(
                productId,
                state,
                "Payment preparation unavailable"
            );
        }
    }

    public void purchase(
        String productId,
        String accountHash,
        java.util.function.BooleanSupplier allowed
    ) {

        if (!PlayProductPolicy.canStartLegacyCheckout(
                productId)
            || !PlayProductPolicy.validAccountHash(
                accountHash)) {

            report(
                productId,
                "invalid_account",
                "Invalid product or account"
            );

            return;
        }

        PaymentFlowGate.Ticket ticket =
            acquirePayment(productId);

        if (ticket == null)
            return;

        connect(
            () -> lookup(
                productId,
                true,
                accountHash,
                ticket,
                allowed
            ),
            productId
        );
    }

    private void lookup(
        String productId,
        boolean startCheckout,
        String boundAccount,
        PaymentFlowGate.Ticket ticket,
        java.util.function.BooleanSupplier allowed
    ) {

        if (closed ||
            (startCheckout &&
             !paymentGate.isPreparing(ticket)))
            return;

        QueryProductDetailsParams.Product item =
            QueryProductDetailsParams.Product.newBuilder()
                .setProductId(productId)
                .setProductType(BillingClient.ProductType.INAPP)
                .build();

        QueryProductDetailsParams params =
            QueryProductDetailsParams.newBuilder()
                .setProductList(
                    Collections.singletonList(item)
                ).build();

        billing.queryProductDetailsAsync(
            params,
            (result, response) -> {

                if (closed ||
                    (startCheckout &&
                     !paymentGate.isPreparing(ticket)))
                    return;

                if (result.getResponseCode() !=
                        BillingClient.BillingResponseCode.OK) {

                    failPreparation(
                        ticket, productId, "query_failed"
                    );

                    return;
                }

                List<ProductDetails> products =
                    response.getProductDetailsList();

                if (products == null ||
                    products.size() != 1 ||
                    !productId.equals(
                        products.get(0).getProductId())) {

                    failPreparation(
                        ticket, productId, "not_available"
                    );

                    return;
                }

                if (!startCheckout) {

                    reportAvailablePrice(products.get(0));

                    return;
                }

                try {

                    ProductDetails p = products.get(0);

                    List<ProductDetails.OneTimePurchaseOfferDetails>
                        offers = p.getOneTimePurchaseOfferDetailsList();

                    ProductDetails.OneTimePurchaseOfferDetails
                        selected = null;

                    if (offers != null) {

                        for (ProductDetails.OneTimePurchaseOfferDetails
                                offer : offers) {

                            if ("standart".equals(
                                    offer.getPurchaseOptionId())
                                && offer.getOfferId() == null) {

                                selected = offer;
                                break;
                            }
                        }
                    }

                    if (selected == null) {

                        failPreparation(
                            ticket, productId, "offer_missing"
                        );

                        return;
                    }

                    BillingFlowParams.ProductDetailsParams line =
                        BillingFlowParams.ProductDetailsParams
                            .newBuilder()
                            .setProductDetails(p)
                            .setOfferToken(
                                selected.getOfferToken()
                            ).build();

                    BillingFlowParams flow =
                        BillingFlowParams.newBuilder()
                            .setProductDetailsParamsList(
                                Collections.singletonList(line)
                            )
                            .setObfuscatedAccountId(boundAccount)
                            .build();

                    activity.runOnUiThread(() ->
                        launchLocked(
                            ticket, flow, allowed, null, null
                        )
                    );

                } catch (RuntimeException error) {

                    failPreparation(
                        ticket, productId, "invalid_offer"
                    );
                }
            }
        );
    }

    private void launchLocked(
        PaymentFlowGate.Ticket ticket,
        BillingFlowParams flow,
        java.util.function.BooleanSupplier allowed,
        WelcomeLaunchAuthorization.Grant grant,
        String accessToken
    ) {

        if (!paymentGate.isPreparing(ticket))
            return;

        if (closed || activity.isFinishing()
            || activity.isDestroyed()
            || allowed == null
            || !allowed.getAsBoolean()
            || flow == null) {

            paymentGate.abortPreparing(ticket);
            return;
        }

        if (PlayProductPolicy.isWelcome(ticket.productId)) {

            if (!WELCOME_NATIVE_LAUNCH_ENABLED ||
                grant == null ||
                !ticket.productId.equals(grant.productId) ||
                !grant.claim()) {

                failPreparation(
                    ticket,
                    ticket.productId,
                    "welcome_disabled"
                );

                return;
            }
        }

        boolean marked = PlayProductPolicy.isWelcome(
            ticket.productId
        )
            ? paymentGate.markWelcomeLaunched(
                ticket, grant.accountHash
            )
            : paymentGate.markLaunched(ticket);

        if (!marked)
            return;

        cancelContext = grant == null
            ? null
            : new WelcomeCancelContext(
                ticket, grant, accessToken
            );

        try {

            BillingResult result =
                billing.launchBillingFlow(activity, flow);

            if (result.getResponseCode() !=
                    BillingClient.BillingResponseCode.OK) {

                cancelContext = null;
                paymentGate.launchRejected(ticket);

                report(
                    ticket.productId,
                    "launch_failed",
                    "Google Play launch rejected"
                );
            }

        } catch (RuntimeException ignored) {

            // An uncertain launch must not permit a second
            // payment automatically.

            report(
                ticket.productId,
                "payment_unknown",
                "Payment status must be checked"
            );
        }
    }

    // Internal welcome checkout engine.
    // Not exposed to JavaScript in this stage.

    static boolean welcomeLaunchAvailable() {
        return WELCOME_NATIVE_LAUNCH_ENABLED;
    }

    void purchaseWelcome(
        String productId,
        String accessToken,
        String requestId,
        java.util.function.BooleanSupplier allowed,
        java.util.function.Consumer<
            java.util.function.Consumer<Boolean>
        > sessionVerifier
    ) {

        if (!WELCOME_NATIVE_LAUNCH_ENABLED ||
            allowed == null ||
            !allowed.getAsBoolean() ||
            sessionVerifier == null ||
            !PlayProductPolicy.isWelcome(productId) ||
            !PlayProductPolicy.validSessionToken(accessToken) ||
            !WelcomeLaunchPolicy.validRequest(requestId)) {

            report(
                productId,
                "welcome_disabled",
                "Welcome checkout disabled"
            );

            return;
        }

        PaymentFlowGate.Ticket ticket =
            acquirePayment(productId);

        if (ticket == null)
            return;

        new Thread(() -> {

            WelcomeLaunchAuthorization.Grant grant =
                WelcomeLaunchAuthorization.authorize(
                    productId, accessToken, requestId
                );

            activity.runOnUiThread(() -> {

                if (!paymentGate.isPreparing(ticket)) {
                    releaseUnused(grant, accessToken);
                    return;
                }

                if (grant == null ||
                    !grant.isFresh() ||
                    allowed == null ||
                    !allowed.getAsBoolean()) {

                    releaseUnused(grant, accessToken);

                    failPreparation(
                        ticket,
                        productId,
                        "authorization_failed"
                    );

                    return;
                }

                connect(
                    () -> lookupWelcome(
                        ticket, grant, allowed,
                        accessToken, sessionVerifier
                    ),
                    productId
                );
            });

        }, "LidyaWelcomeAuthorization").start();
    }

    private void lookupWelcome(
        PaymentFlowGate.Ticket ticket,
        WelcomeLaunchAuthorization.Grant grant,
        java.util.function.BooleanSupplier allowed,
        String accessToken,
        java.util.function.Consumer<
            java.util.function.Consumer<Boolean>
        > sessionVerifier
    ) {

        if (!paymentGate.isPreparing(ticket)) {
            releaseUnused(grant, accessToken);
            return;
        }

        QueryProductDetailsParams.Product item =
            QueryProductDetailsParams.Product.newBuilder()
                .setProductId(ticket.productId)
                .setProductType(BillingClient.ProductType.INAPP)
                .build();

        QueryProductDetailsParams params =
            QueryProductDetailsParams.newBuilder()
                .setProductList(
                    Collections.singletonList(item)
                ).build();

        billing.queryProductDetailsAsync(
            params,
            (result, response) -> {

                if (!paymentGate.isPreparing(ticket)) {
                    releaseUnused(grant, accessToken);
                    return;
                }

                try {

                    List<ProductDetails> products =
                        response.getProductDetailsList();

                    if (result.getResponseCode() !=
                            BillingClient.BillingResponseCode.OK
                        || products == null
                        || products.size() != 1) {

                        releaseUnused(grant, accessToken);

                        failPreparation(
                            ticket,
                            ticket.productId,
                            "not_available"
                        );

                        return;
                    }

                    BillingFlowParams flow =
                        buildWelcomeFlow(
                            grant, products.get(0)
                        );

                    if (flow == null) {

                        releaseUnused(grant, accessToken);

                        failPreparation(
                            ticket,
                            ticket.productId,
                            "price_or_offer_mismatch"
                        );

                        return;
                    }

                    activity.runOnUiThread(() ->
                        commitWelcome(
                            ticket, flow, allowed,
                            grant, accessToken,
                            sessionVerifier
                        )
                    );

                } catch (RuntimeException ignored) {

                    releaseUnused(grant, accessToken);

                    failPreparation(
                        ticket,
                        ticket.productId,
                        "invalid_offer"
                    );
                }
            }
        );
    }


    private void releaseUnused(
        WelcomeLaunchAuthorization.Grant grant,
        String accessToken
    ) {

        if (grant == null)
            return;

        new Thread(
            () -> grant.release(accessToken),
            "LidyaWelcomeRelease"
        ).start();
    }


    private void checkWelcomeSession(
        java.util.function.Consumer<
            java.util.function.Consumer<Boolean>
        > verifier,
        java.util.function.Consumer<Boolean> callback
    ) {

        java.util.concurrent.atomic.AtomicBoolean answered =
            new java.util.concurrent.atomic.AtomicBoolean(false);

        java.util.function.Consumer<Boolean> result =
            confirmed -> {

                if (!answered.compareAndSet(false, true))
                    return;

                activity.runOnUiThread(() ->
                    callback.accept(Boolean.TRUE.equals(confirmed))
                );
            };

        try {

            if (verifier == null) {

                result.accept(false);
                return;
            }

            verifier.accept(result);

        } catch (RuntimeException ignored) {

            result.accept(false);
        }
    }

    private boolean welcomeContextValid(
        PaymentFlowGate.Ticket ticket,
        java.util.function.BooleanSupplier allowed,
        WelcomeLaunchAuthorization.Grant grant
    ) {

        return WELCOME_NATIVE_LAUNCH_ENABLED
            && !closed
            && !activity.isFinishing()
            && !activity.isDestroyed()
            && paymentGate.isPreparing(ticket)
            && allowed != null
            && allowed.getAsBoolean()
            && grant != null
            && grant.isFresh();
    }

    private void commitWelcome(
        PaymentFlowGate.Ticket ticket,
        BillingFlowParams flow,
        java.util.function.BooleanSupplier allowed,
        WelcomeLaunchAuthorization.Grant grant,
        String accessToken,
        java.util.function.Consumer<
            java.util.function.Consumer<Boolean>
        > sessionVerifier
    ) {

        if (!welcomeContextValid(ticket, allowed, grant)) {

            releaseUnused(grant, accessToken);
            paymentGate.abortPreparing(ticket);

            return;
        }

        // Verify the active session before committing.

        checkWelcomeSession(
            sessionVerifier,
            sessionConfirmed -> {

                if (!sessionConfirmed ||
                    !welcomeContextValid(
                        ticket, allowed, grant
                    )) {

                    releaseUnused(grant, accessToken);
                    paymentGate.abortPreparing(ticket);

                    return;
                }

                new Thread(() -> {

                    boolean committed =
                        grant.commit(accessToken);

                    activity.runOnUiThread(() -> {

                        if (!paymentGate.isPreparing(ticket))
                            return;

                        if (!committed) {

                            failPreparation(
                                ticket,
                                ticket.productId,
                                "payment_unknown"
                            );

                            return;
                        }

                        // A committed grant must never
                        // be released automatically.

                        if (!welcomeContextValid(
                            ticket, allowed, grant
                        )) {

                            failPreparation(
                                ticket,
                                ticket.productId,
                                "payment_unknown"
                            );

                            return;
                        }

                        // Final active account verification
                        // immediately before native launch.

                        checkWelcomeSession(
                            sessionVerifier,
                            finalConfirmed -> {

                                if (!paymentGate.isPreparing(ticket))
                                    return;

                                if (!finalConfirmed ||
                                    !welcomeContextValid(
                                        ticket, allowed, grant
                                    )) {

                                    failPreparation(
                                        ticket,
                                        ticket.productId,
                                        "payment_unknown"
                                    );

                                    return;
                                }

                                launchLocked(
                                    ticket,
                                    flow,
                                    allowed,
                                    grant,
                                    accessToken
                                );
                            }
                        );
                    });

                }, "LidyaWelcomeCommit").start();
            }
        );
    }

    // V10.17: Build validated welcome payment parameters.
    // No welcome billing launch is connected in this stage.

    static BillingFlowParams buildWelcomeFlow(
        WelcomeLaunchAuthorization.Grant grant,
        ProductDetails product
    ) {

        if (grant == null
            || !grant.isFresh()
            || product == null
            || !PlayProductPolicy.isWelcome(grant.productId)
            || !grant.productId.equals(product.getProductId())
            || !BillingClient.ProductType.INAPP.equals(
                product.getProductType()))
            return null;

        List<ProductDetails.OneTimePurchaseOfferDetails>
            offers = product.getOneTimePurchaseOfferDetailsList();

        if (offers == null)
            return null;

        ProductDetails.OneTimePurchaseOfferDetails
            selected = null;

        for (ProductDetails.OneTimePurchaseOfferDetails
                offer : offers) {

            if (!WelcomeLaunchPolicy.validPurchaseOption(
                    grant.productId, offer.getPurchaseOptionId())
                || offer.getOfferId() != null)
                continue;

            if (selected != null)
                return null;

            selected = offer;
        }

        if (selected == null)
            return null;

        if (!grant.matchesPrice(
            selected.getPriceCurrencyCode(),
            selected.getPriceAmountMicros()
        )) return null;

        String offerToken = selected.getOfferToken();

        if (offerToken == null || offerToken.isEmpty())
            return null;

        BillingFlowParams.ProductDetailsParams line =
            BillingFlowParams.ProductDetailsParams
                .newBuilder()
                .setProductDetails(product)
                .setOfferToken(offerToken)
                .build();

        return BillingFlowParams.newBuilder()
            .setProductDetailsParamsList(
                Collections.singletonList(line)
            )
            .setObfuscatedAccountId(grant.accountHash)
            .setObfuscatedProfileId(grant.attemptProfileId())
            .build();
    }

    private void scheduleCancelledWelcome(
        WelcomeCancelContext context
    ) {

        long elapsed =
            android.os.SystemClock.elapsedRealtime()
            - context.started;

        long delay = Math.max(0L, 31000L - elapsed);

        paymentHandler.postDelayed(() -> {

            if (closed || activity.isFinishing()
                || activity.isDestroyed()
                || paymentGate.isBusy()
                || !billing.isReady())
                return;

            billing.queryPurchasesAsync(
                QueryPurchasesParams.newBuilder()
                    .setProductType(
                        BillingClient.ProductType.INAPP)
                    .build(),

                (result, purchases) -> {

                    activity.runOnUiThread(() -> {

                        if (closed || paymentGate.isBusy()
                            || result.getResponseCode() !=
                                BillingClient.BillingResponseCode.OK
                            || purchases == null)
                            return;

                        boolean found = false;

                        for (Purchase purchase : purchases) {

                            if (purchase == null
                                || purchase.getProducts() == null
                                || purchase.getProducts().size() != 1)
                                return;

                            if (purchase.getProducts().contains(
                                    context.grant.productId)) {

                                found = true;
                                onPurchase(purchase);
                            }
                        }

                        if (found)
                            return;

                        new Thread(() -> {

                            if (closed)
                                return;

                            if (context.grant.reportCancellation(
                                    context.accessToken)) {

                                welcomeNotice(
                                    context.grant.productId,
                                    "retry_reported"
                                );
                            }

                        }, "LidyaWelcomeCancel").start();
                    });
                }
            );

        }, delay);
    }

    private void welcomeNotice(
        String productId, String state
    ) {

        if (!PlayProductPolicy.isWelcome(productId))
            return;

        try {

            JSONObject detail = new JSONObject();

            detail.put("productId", productId);
            detail.put("state", state);
            detail.put("advisoryOnly", true);
            detail.put("googleVerified", false);
            detail.put("repurchaseAllowed", false);
            detail.put("credited", false);

            emit(
                "lidyachat:welcome-payment-notice",
                detail
            );

        } catch (Exception ignored) {}
    }

    private void onPurchase(Purchase purchase) {
        if (purchase.getProducts() == null || purchase.getProducts().size() != 1) return;
        String product = purchase.getProducts().get(0);
        if (!validProduct(product)) return;
        if (purchase.getPurchaseState() == Purchase.PurchaseState.PENDING) {
            if (PlayProductPolicy.isWelcome(product)) {

                welcomeNotice(product, "pending");

                // Pending tokens are sent only for
                // authenticated server-side verification.
                // No native callback grants rewards.

                try {

                    String token = purchase.getPurchaseToken();

                    if (token == null ||
                        token.length() < 8 ||
                        token.length() > 4096)
                        return;

                    JSONObject detail = new JSONObject();

                    detail.put("productId", product);
                    detail.put("purchaseToken", token);

                    emit(
                        "lidyachat:welcome-play-pending",
                        detail
                    );

                } catch (Exception ignored) {}

            } else {

                report(product, "pending", "Payment pending");
            }

            return;
        }
        if (purchase.getPurchaseState() !=
                Purchase.PurchaseState.PURCHASED) {

            if (PlayProductPolicy.isWelcome(product))
                welcomeNotice(product, "payment_unknown");

            return;
        }

        if (PlayProductPolicy.isWelcome(product))
            welcomeNotice(product, "receipt_observed");
        try {
            JSONObject detail = new JSONObject();
            detail.put("productId", product);
            detail.put("purchaseToken", purchase.getPurchaseToken());
            // Token is transmitted only to the pinned trusted website's JS for authenticated server verification.
            emit(PlayProductPolicy.purchaseEvent(product), detail);
        } catch (Exception ignored) { }
    }


    public void recover() {
        recoverProducts(false);
    }

    public void recoverWelcome() {
        recoverProducts(true);
    }

    public void recoverWelcome(String requestId) {

        if (requestId == null ||
            !requestId.matches("[a-f0-9]{32}"))
            return;

        recoverProducts(true, requestId);
    }

    private void reportWelcomeRecovery(
        String requestId, String state
    ) {
        if (requestId == null || closed)
            return;

        try {
            JSONObject detail = new JSONObject();

            detail.put("requestId", requestId);
            detail.put("state", state);
            detail.put("advisoryOnly", true);
            detail.put("googleVerified", false);
            detail.put("repurchaseAllowed", false);
            detail.put("credited", false);

            emit(
                "lidyachat:welcome-recovery-result",
                detail
            );
        } catch (Exception ignored) {}
    }

    private void recoverProducts(boolean welcomeOnly) {
        recoverProducts(welcomeOnly, null);
    }

    private void recoverProducts(
        boolean welcomeOnly, String requestId
    ) {
        connect(() -> {
            QueryPurchasesParams params =
                QueryPurchasesParams.newBuilder()
                    .setProductType(BillingClient.ProductType.INAPP)
                    .build();

            billing.queryPurchasesAsync(
                params,
                (result, purchases) -> {

                    if (closed ||
                        result.getResponseCode() !=
                            BillingClient.BillingResponseCode.OK
                        || purchases == null) {

                        reportWelcomeRecovery(
                            requestId, "query_failed"
                        );

                        return;
                    }

                    boolean found = false;

                    for (Purchase purchase : purchases) {

                        if (purchase.getProducts() == null ||
                            purchase.getProducts().size() != 1)
                            continue;

                        String product =
                            purchase.getProducts().get(0);

                        boolean allowed = welcomeOnly
                            ? PlayProductPolicy.isWelcome(product)
                            : PlayProductPolicy.isStandard(product);

                        if (allowed) {
                            found = true;
                            onPurchase(purchase);
                        }
                    }

                    reportWelcomeRecovery(
                        requestId,
                        found ? "items_found" : "no_items"
                    );
                }
            );
        }, "");
    }

    public void close() {
        closed = true;
        cancelContext = null;
        paymentHandler.removeCallbacksAndMessages(null);
        billing.endConnection();
    }
}
