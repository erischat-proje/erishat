package com.erischat.app;

import android.app.Activity;
import android.content.ClipData;
import android.provider.MediaStore;
import android.webkit.ValueCallback;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import java.io.File;
import java.io.IOException;
import java.io.FileInputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import android.Manifest;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.graphics.Bitmap;
import android.content.Intent;
import android.os.Bundle;
import android.os.Build;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.common.api.ApiException;
import com.google.firebase.messaging.FirebaseMessaging;

public class MainActivity extends Activity {

    private static final String ERISCHAT_HOST = "www.lidyachat.com";
    private static final String ERISCHAT_URL = "https://" + ERISCHAT_HOST + "/";

    /*
     * ID token audience.
     * Backend /v1/auth/google bu Web OAuth Client ID'yi doğruluyor.
     */
    private static final String SERVER_CLIENT_ID =
            "764753830690-jskeljid0thn9jsuldbfmrtnm73krpuo.apps.googleusercontent.com";

    private static final int GOOGLE_SIGN_IN = 9001;
    private static final int MICROPHONE_PERMISSION = 9002;
    private static final int NOTIFICATION_PERMISSION = 9006;
    private PermissionRequest pendingMicrophone;
    private boolean microphoneDialogOpen;
    private volatile int pageGeneration;
    private long screenProtectionRevision;

    private final java.util.concurrent.atomic.AtomicBoolean
        welcomePreflightBusy =
            new java.util.concurrent.atomic.AtomicBoolean(false);

    private volatile int welcomePreflightGeneration = 0;
    private volatile int welcomeLaunchGeneration = 0;

    private static final int DOCUMENT_SAVE = 9005;
    private MessageFileDownloads documentDownloads;
    private volatile MessageFileDownloads.Pending pendingDocument;
    private volatile int documentGeneration;
    private volatile boolean documentPageTrusted;
    private int permissionPageGeneration;

    private static final int MEDIA_PICK = 9003;
    private static final int FILE_CAMERA_PERMISSION = 9004;
    private Intent pendingCameraIntent;
    private ValueCallback<Uri[]> mediaCallback;
    private Uri captureUri;
    private File captureFile;
    private int mediaPageGeneration;
    private volatile boolean viewportInsetsHandled;
    private WebView webView;
    private LocalMusicLibrary localMusicLibrary;
    private PlayBillingCatalog playBillingCatalog;
    private LidyaRewardedAds lidyaRewardedAds;
    private LidyaNativeAdSession lidyaNativeAdSession;
    private LidyaBannerAds lidyaBannerAds;
    private BundledContent bundledContent;
    private GoogleSignInClient googleClient;
    private boolean screenAwakeEnabled = false;
    private boolean activityResumed;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        screenAwakeEnabled = false;

        GoogleSignInOptions options =
                new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
                        .requestIdToken(SERVER_CLIENT_ID)
                        .requestEmail()
                        .build();

        googleClient = GoogleSignIn.getClient(this, options);

        documentDownloads = new MessageFileDownloads(getCacheDir());
        bundledContent = new BundledContent(this, ERISCHAT_HOST);
        webView = new WebView(this);
        playBillingCatalog = new PlayBillingCatalog(this, webView);
        lidyaRewardedAds = new LidyaRewardedAds(
            this,
            webView,
            () -> trustedPage()
                && !isFinishing()
                && !isDestroyed(),
            () -> activityResumed,
            () -> pageGeneration
        );
        FrameLayout viewport = new FrameLayout(this);

        lidyaNativeAdSession = new LidyaNativeAdSession(
            this,
            webView,
            viewport,
            () -> trustedPage()
                && !isFinishing()
                && !isDestroyed(),
            () -> activityResumed
                && lidyaRewardedAds != null
                && lidyaRewardedAds.canRequestPassiveAds(),
            () -> pageGeneration
        );

        // Modern edge-to-edge with one native safe-area owner.
        WindowCompat.enableEdgeToEdge(getWindow());



        // Dedicated banner area outside the WebView.
        LinearLayout webSurface = new LinearLayout(this);

        webSurface.setOrientation(
            LinearLayout.VERTICAL
        );

        FrameLayout bannerHost = new FrameLayout(this);

        bannerHost.setVisibility(View.GONE);

        int bannerGap = Math.round(
            24 * getResources()
                .getDisplayMetrics().density
        );

        bannerHost.setPadding(
            0, 0, 0, bannerGap
        );

        webSurface.addView(
            bannerHost,
            new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            )
        );

        webSurface.addView(
            webView,
            new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1
            )
        );

        viewport.addView(
            webSurface,
            new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        );

        lidyaBannerAds = new LidyaBannerAds(
            this,
            bannerHost,
            webView,
            () -> activityResumed
                && trustedPage()
                && webView.getVisibility() == View.VISIBLE
                && lidyaRewardedAds != null
                && lidyaRewardedAds.canRequestPassiveAds()
        );

        ViewCompat.setOnApplyWindowInsetsListener(
            viewport,
            (view, insets) -> {
                Insets bars = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout()
                );

                Insets keyboard = insets.getInsets(
                    WindowInsetsCompat.Type.ime()
                );

                view.setPadding(
                    bars.left,
                    bars.top,
                    bars.right,
                    Math.max(bars.bottom, keyboard.bottom)
                );

                viewportInsetsHandled = true;

                return WindowInsetsCompat.CONSUMED;
            }
        );

        setContentView(viewport);
        ViewCompat.requestApplyInsets(viewport);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);

        settings.setUserAgentString(
                settings.getUserAgentString() + " ErisChatAndroid/2.0"
        );

        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(
                new AndroidBridge(),
                "ErisChatAndroid"
        );

        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                    FileChooserParams params) {
                cancelMedia();
                if (!trustedPage() || microphoneDialogOpen ||
                        pendingMicrophone != null) {
                    callback.onReceiveValue(null);
                    return true;
                }
                mediaCallback = callback;
                mediaPageGeneration = pageGeneration;
                try {
                    String[] types = MessageFileDownloads.acceptedTypes(params.getAcceptTypes());
                    String type = types.length > 0 ? types[0] : "";
                    Intent intent;
                    if (params.isCaptureEnabled() && type.startsWith("image/")) {
                        intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                        File dir = new File(getCacheDir(), "captures");
                        if (!dir.exists() && !dir.mkdirs()) throw new IOException("Capture directory");
                        captureFile = File.createTempFile("photo-", ".jpg", dir);
                        captureUri = FileProvider.getUriForFile(MainActivity.this,
                                getPackageName() + ".media", captureFile);
                        intent.putExtra(MediaStore.EXTRA_OUTPUT, captureUri);
                        intent.setClipData(ClipData.newRawUri("photo", captureUri));
                        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    } else if (params.isCaptureEnabled() && type.startsWith("video/")) {
                        intent = new Intent(MediaStore.ACTION_VIDEO_CAPTURE);
                        intent.putExtra(MediaStore.EXTRA_DURATION_LIMIT, 30);
                        intent.putExtra(MediaStore.EXTRA_VIDEO_QUALITY, 1);
                    } else {
                        intent = new Intent(Intent.ACTION_GET_CONTENT);
                        intent.addCategory(Intent.CATEGORY_OPENABLE);
                        intent.setType("*/*");
                        intent.putExtra(Intent.EXTRA_MIME_TYPES, types.length > 0 && !types[0].isEmpty()
                                ? types : new String[]{"image/*", "video/*"});
                        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    }
                    launchMediaIntent(intent);
                } catch (RuntimeException | IOException error) {
                    cancelMedia();
                    android.widget.Toast.makeText(MainActivity.this,
                            LidyaNativeLanguage.text(MainActivity.this, "Kamera veya galeri açılamadı.", "Kamera və ya qalereya açıla bilmədi."), android.widget.Toast.LENGTH_LONG).show();
                }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> handleMicrophoneRequest(request));
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                runOnUiThread(() -> {
                    if (pendingMicrophone == request) pendingMicrophone = null;
                });
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override public android.webkit.WebResourceResponse shouldInterceptRequest(
                    WebView view, WebResourceRequest request) {
                return bundledContent.intercept(request);
            }
            @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
                bundledContent.refresh();
                pageGeneration++;

                if (localMusicLibrary != null)
                    localMusicLibrary.invalidate();
                screenProtectionRevision++;
                getWindow().addFlags(
                    WindowManager.LayoutParams.FLAG_SECURE
                );

                if (lidyaBannerAds != null) {
                    lidyaBannerAds.clear();
                }

                if (lidyaNativeAdSession != null) {
                    lidyaNativeAdSession.clear();
                }
                welcomeLaunchGeneration++;
                welcomePreflightGeneration++;
                documentPageTrusted = trustedOrigin(Uri.parse(url));
                documentDownloads.cancelAll(); pendingDocument = null;
                cancelMedia();
                denyPendingMicrophone();
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                // Only the fixed support number, with user gesture.
                if ("tel".equals(uri.getScheme())) {
                    if (request.isForMainFrame()
                            && request.hasGesture()
                            && documentPageTrusted
                            && trustedOrigin(Uri.parse(view.getUrl()))
                            && "tel:08502418453".equals(uri.toString())) {
                        try {
                            startActivity(new Intent(
                                Intent.ACTION_DIAL,
                                Uri.parse("tel:08502418453")
                            ));
                        } catch (RuntimeException ignored) {}
                    }
                    return true;
                }
                if (trustedOrigin(uri)) return false;
                if (request.isForMainFrame() && ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme()))) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (RuntimeException ignored) {}
                }
                return true;
            }
        });

        localMusicLibrary = new LocalMusicLibrary(
            this,
            webView,
            () -> activityResumed &&
                documentPageTrusted &&
                trustedPage() &&
                !isFinishing() &&
                !isDestroyed()
        );

        localMusicLibrary.install();

        webView.loadUrl(ERISCHAT_URL);
        requestLidyaNotificationPermission();
    }


    private void requestLidyaNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(
                Manifest.permission.POST_NOTIFICATIONS
            ) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(
                new String[]{
                    Manifest.permission.POST_NOTIFICATIONS
                },
                NOTIFICATION_PERMISSION
            );
        }
    }

    private void refreshScreenProtection() {

        if (!trustedPage() ||
            !documentPageTrusted ||
            !activityResumed ||
            isFinishing() || isDestroyed()) return;

        final long revision = ++screenProtectionRevision;
        final int generation = pageGeneration;
        final WebView current = webView;

        getWindow().addFlags(
            WindowManager.LayoutParams.FLAG_SECURE
        );

        current.evaluateJavascript(
            "(function(){try{"
            + "return window.ErisScreenProtection"
            + "?.shouldProtect?.()!==false;"
            + "}catch(e){return true;}})()",
            result -> {
                if (revision != screenProtectionRevision ||
                    generation != pageGeneration ||
                    current != webView ||
                    !trustedPage() ||
                    !documentPageTrusted ||
                    !activityResumed ||
                    isFinishing() || isDestroyed()) return;

                if ("false".equals(result)) {
                    getWindow().clearFlags(
                        WindowManager.LayoutParams.FLAG_SECURE
                    );
                }
            }
        );
    }

    private void applyScreenAwake() {
        if (screenAwakeEnabled && activityResumed) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } else {
            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
    }

    @Override protected void onResume() {
        super.onResume();
        activityResumed = true;
        notifyLocalMusicResume();
        notifyCameraLifecycle(true);
        if (!microphoneDialogOpen)
            completePendingMediaPermission();

        if (lidyaRewardedAds != null) {
            lidyaRewardedAds.onResume();
        }

        applyScreenAwake();
        refreshScreenProtection();
        // Recheck FCM token after returning from background.
        new AndroidBridge().requestPushToken();
    }

    @Override
    public boolean dispatchTouchEvent(
        android.view.MotionEvent event
    ) {
        if(lidyaNativeAdSession!=null)
            lidyaNativeAdSession.touchInline(event);

        return super.dispatchTouchEvent(event);
    }

    @Override protected void onPause() {
        screenProtectionRevision++;
        getWindow().addFlags(
            WindowManager.LayoutParams.FLAG_SECURE
        );
        activityResumed = false;

        if (localMusicLibrary != null)
            localMusicLibrary.invalidate();
        if (!microphoneDialogOpen)
            notifyCameraLifecycle(false);

        if (lidyaBannerAds != null) {
            lidyaBannerAds.clear();
        }

        if (lidyaNativeAdSession != null) {
            lidyaNativeAdSession.clear();
        }
        welcomeLaunchGeneration++;
        applyScreenAwake();
        super.onPause();
    }

    private void notifyLocalMusicResume() {
        if (webView == null ||
            !activityResumed ||
            !trustedPage()) return;

        webView.evaluateJavascript(
            "window.dispatchEvent(new Event('lidya:local-music-resume'))",
            null
        );
    }

    private void notifyCameraLifecycle(boolean foreground) {
        if (webView == null || !trustedPage()) return;

        String event = foreground
                ? "lidya:camera-native-resume"
                : "lidya:camera-native-pause";

        webView.evaluateJavascript(
                "window.dispatchEvent(new Event('" + event + "'))",
                null
        );
    }

    @Override protected void onStop() {
        notifyCameraLifecycle(false);
        PermissionRequest request = pendingMicrophone;

        if (request != null) {
            for (String resource : requestedMediaResources(request)) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) {
                    denyPendingMicrophone();
                    break;
                }
            }
        }

        super.onStop();
    }

    public class AndroidBridge {

        @JavascriptInterface
        public void requestScreenProtectionRefresh() {
            final int generation = pageGeneration;

            runOnUiThread(() -> {
                if (generation == pageGeneration) {
                    refreshScreenProtection();
                }
            });
        }


        @JavascriptInterface
        public boolean supportsLidyaLiveBannerV11() {
            return BuildConfig.LIDYA_REAL_PASSIVE_ADS
                && !BuildConfig.DEBUG;
        }

        @JavascriptInterface
        public void requestLidyaBannerV11(String id) {
            final int page = pageGeneration;

            runOnUiThread(() -> {
                if (!BuildConfig.LIDYA_REAL_PASSIVE_ADS
                        || BuildConfig.DEBUG
                        || lidyaBannerAds == null
                        || !trustedPage()
                        || !activityResumed
                        || isFinishing()
                        || isDestroyed()
                        || webView.getVisibility() != View.VISIBLE
                        || page != pageGeneration) return;

                lidyaBannerAds.request(id, true);
            });
        }

        @JavascriptInterface
        public void requestLidyaBannerV4(String id) {
            final int page = pageGeneration;

            runOnUiThread(() -> {
                if (lidyaBannerAds == null
                        || !trustedPage()
                        || !activityResumed
                        || isFinishing()
                        || isDestroyed()
                        || webView.getVisibility() != View.VISIBLE
                        || page != pageGeneration) {
                    return;
                }

                lidyaBannerAds.request(id);
            });
        }

        @JavascriptInterface
        public void renewLidyaBannerV4(String id) {
            final int page = pageGeneration;

            runOnUiThread(() -> {
                if (lidyaBannerAds != null
                        && trustedPage()
                        && activityResumed
                        && page == pageGeneration) {
                    lidyaBannerAds.renew(id);
                }
            });
        }

        @JavascriptInterface
        public void releaseLidyaBannerV4(String id) {
            final int page = pageGeneration;

            runOnUiThread(() -> {
                if (lidyaBannerAds != null
                        && trustedPage()
                        && page == pageGeneration) {
                    lidyaBannerAds.release(id);
                }
            });
        }




        private boolean inlineAllowed(int page) {
            return lidyaNativeAdSession != null
                && trustedPage()
                && activityResumed
                && !isFinishing()
                && !isDestroyed()
                && page == pageGeneration;
        }

        @JavascriptInterface
        public void measureLidyaNativeInlineV11(
            String id,double width,double vw
        ) {
            final int page = pageGeneration;
            runOnUiThread(() -> {
                if(inlineAllowed(page))
                    lidyaNativeAdSession.measureInline(
                        id,page,width,vw
                    );
            });
        }

        @JavascriptInterface
        public void positionLidyaNativeInlineV11(
            String id,double x,double y,
            double w,double h,double vw,double vh
        ) {
            final int page = pageGeneration;
            runOnUiThread(() -> {
                if(inlineAllowed(page))
                    lidyaNativeAdSession.positionInline(
                        id,page,x,y,w,h,vw,vh
                    );
            });
        }

        @JavascriptInterface
        public void hideLidyaNativeInlineV11(String id) {
            final int page = pageGeneration;
            runOnUiThread(() -> {
                if(inlineAllowed(page))
                    lidyaNativeAdSession.hideInline(id,page);
            });
        }

        @JavascriptInterface
        public boolean supportsLidyaLiveNativeV12() {
            return BuildConfig.LIDYA_REAL_PASSIVE_ADS
                && !BuildConfig.DEBUG;
        }

        @JavascriptInterface
        public void requestLidyaNativeAdV12(
            String id,
            boolean dark,
            boolean az
        ) {
            final int page = pageGeneration;

            runOnUiThread(() -> {
                if(!BuildConfig.LIDYA_REAL_PASSIVE_ADS
                    || BuildConfig.DEBUG
                    || !inlineAllowed(page)
                    || webView.getVisibility()!=View.VISIBLE)
                    return;

                lidyaNativeAdSession.request(
                    id,dark,az,page,true
                );
            });
        }

        // V3.3: Prepare a test native ad only.
        @JavascriptInterface
        public void requestLidyaNativeAdV3(
            String requestId,
            boolean dark,
            boolean az
        ) {
            final int page = pageGeneration;

            runOnUiThread(() -> {
                if (lidyaNativeAdSession == null
                        || !trustedPage()
                        || !activityResumed
                        || isFinishing()
                        || isDestroyed()
                        || page != pageGeneration) {
                    return;
                }

                lidyaNativeAdSession.request(
                    requestId, dark, az, page
                );
            });
        }

        @JavascriptInterface
        public void showLidyaNativePreviewV3(
            String requestId
        ) {
            final int page = pageGeneration;

            runOnUiThread(() -> {
                if (lidyaNativeAdSession == null
                        || !trustedPage()
                        || !activityResumed
                        || isFinishing()
                        || isDestroyed()
                        || page != pageGeneration) {
                    return;
                }

                if (lidyaBannerAds != null) {
                    lidyaBannerAds.clear();
                }

                lidyaNativeAdSession.showPreview(
                    requestId, page
                );
            });
        }

        @JavascriptInterface
        public void renewLidyaNativeAdV3(String requestId) {
            final int page = pageGeneration;
            runOnUiThread(() -> {
                if (lidyaNativeAdSession != null && trustedPage()
                        && activityResumed && page == pageGeneration) {
                    lidyaNativeAdSession.renew(requestId, page);
                }
            });
        }

        @JavascriptInterface
        public void releaseLidyaNativeAdV3(
            String requestId
        ) {
            final int page = pageGeneration;

            runOnUiThread(() -> {
                if (lidyaNativeAdSession != null
                        && trustedPage()
                        && page == pageGeneration) {
                    lidyaNativeAdSession.release(
                        requestId, page
                    );
                }
            });
        }


        /** Only a trusted LidyaChat page may set a local language preference. */
        @JavascriptInterface
        public void setLidyaLanguagePreference(String preference) {
            if (!LidyaNativeLanguage.valid(preference)) return;
            runOnUiThread(() -> {
                if (!trustedPage() || isFinishing() || isDestroyed()) return;
                LidyaNativeLanguage.set(MainActivity.this, preference);
            });
        }


        /** TEST ADS ONLY. No client event ever creates Lidya credits. */
        @JavascriptInterface
        public void showLidyaRewardedAd() {
            showLidyaRewardedAdWithClaim("");
        }

        /** Pass only a server-issued opaque claim; TEST unit still earns no Lidya. */
        @JavascriptInterface
        public void showLidyaRewardedAdWithClaim(String customData) {
            runOnUiThread(() -> {
                if (lidyaRewardedAds != null && trustedPage() && activityResumed
                        && !isFinishing() && !isDestroyed()) {
                    if (lidyaNativeAdSession != null) {
                        lidyaNativeAdSession.clear();
                    }

                    if (lidyaBannerAds != null) {
                        lidyaBannerAds.clear();
                    }

                    lidyaRewardedAds.showAd(customData, false);
                }
            });
        }


        @JavascriptInterface
        public void showLidyaRewardedAdV15(
            String customData,
            boolean realAd
        ) {

            runOnUiThread(() -> {
                if (lidyaRewardedAds != null
                        && trustedPage()
                        && !isFinishing()
                        && !isDestroyed()) {

                    if (lidyaNativeAdSession != null) {
                        lidyaNativeAdSession.clear();
                    }

                    if (lidyaBannerAds != null) {
                        lidyaBannerAds.clear();
                    }

                    lidyaRewardedAds.showAd(
                        customData,
                        realAd
                    );
                }
            });
        }


        @JavascriptInterface
        public void showLidyaAdPrivacyOptions() {
            runOnUiThread(() -> {
                if (lidyaRewardedAds != null
                        && trustedPage()
                        && activityResumed
                        && !isFinishing()
                        && !isDestroyed()) {

                    if (lidyaNativeAdSession != null) {
                        lidyaNativeAdSession.clear();
                    }

                    if (lidyaBannerAds != null) {
                        lidyaBannerAds.clear();
                    }

                    lidyaRewardedAds.showPrivacyOptions();
                }
            });
        }


        @JavascriptInterface
        public void setActivePushUser(String userId) {
            runOnUiThread(() -> {
                if (!trustedPage() || isFinishing() || isDestroyed()) {
                    return;
                }

                String next = userId == null ? "" : userId;
                if (next.length() > 128
                        || (!next.isEmpty()
                        && !next.matches("[A-Za-z0-9_-]+"))) {
                    return;
                }

                android.content.SharedPreferences preferences =
                    getSharedPreferences("lidya_push", MODE_PRIVATE);

                String previous = preferences.getString(
                    "active_push_user", ""
                );

                if (!previous.equals(next)) {
                    preferences.edit()
                        .putString("active_push_user", next)
                        .apply();

                    // Clear notifications from the previous account.
                    android.app.NotificationManager manager =
                        (android.app.NotificationManager)
                        getSystemService(NOTIFICATION_SERVICE);
                    if (manager != null) manager.cancelAll();
                }
            });
        }

        @JavascriptInterface
        public void requestPushToken() {
            runOnUiThread(() -> {
                if (!trustedPage() || !activityResumed
                        || isFinishing() || isDestroyed()) return;

                final int generation = pageGeneration;

                FirebaseMessaging.getInstance().getToken()
                    .addOnSuccessListener(token -> {
                        if (token == null || token.isEmpty()) return;
                        if (generation != pageGeneration
                                || !trustedPage()
                                || !activityResumed
                                || isFinishing() || isDestroyed()) return;

                        String quoted =
                            org.json.JSONObject.quote(token);

                        String script =
                            "window.dispatchEvent(new CustomEvent("
                            + "'lidyachat:fcm-token',{detail:{token:"
                            + quoted + "}}));";

                        webView.evaluateJavascript(script, null);
                    });
            });
        }

        @JavascriptInterface public void setKeepScreenAwake(boolean enabled) {
            runOnUiThread(() -> {
                if (!trustedPage() || isFinishing() || isDestroyed()) return;
                screenAwakeEnabled = enabled;
                // Do not persist a stale screen-on setting between process launches.
                applyScreenAwake();
            });
        }

        // Catalog-only test bridge. No Google Play checkout is exposed in this build.
        @JavascriptInterface public void queryPlayCatalog(String productId) {
            runOnUiThread(() -> {
                if (!trustedPage() || !activityResumed || isFinishing() || isDestroyed()) return;
                if (!PlayProductPolicy.isKnown(productId)) return;
                playBillingCatalog.query(productId);
            });
        }
        @JavascriptInterface public void startPlayPurchase(String productId, String accountHash) {
            runOnUiThread(() -> {
                if (!trustedPage() || !activityResumed || isFinishing() || isDestroyed()) return;
                final int paymentGeneration = pageGeneration;

                playBillingCatalog.purchase(
                    productId,
                    accountHash,
                    () -> paymentGeneration == pageGeneration
                        && trustedPage()
                        && activityResumed
                        && !isFinishing()
                        && !isDestroyed()
                );
            });
        }

        @JavascriptInterface
        public void prepareWelcomePurchase(
                String productId, String accessToken, String requestId) {

            runOnUiThread(() -> {

                if (!trustedPage() || !activityResumed
                    || isFinishing() || isDestroyed())
                    return;

                if (!PlayProductPolicy.isWelcome(productId)
                    || !PlayProductPolicy.validSessionToken(accessToken))
                    return;

                if (requestId == null ||
                    !requestId.matches("[a-f0-9]{32}"))
                    return;

                if (!welcomePreflightBusy.compareAndSet(false, true))
                    return;

                final int generation = pageGeneration;
                final int requestGeneration =
                    ++welcomePreflightGeneration;

                new Thread(() -> {

                    String result;

                    try {
                        result =
                            WelcomeCheckoutPreflight.verify(
                                productId, accessToken
                            );
                    } finally {
                        welcomePreflightBusy.set(false);
                    }

                    final String state = result;

                    runOnUiThread(() -> {

                        if (generation != pageGeneration
                            || requestGeneration != welcomePreflightGeneration
                            || !trustedPage()
                            || !activityResumed
                            || isFinishing()
                            || isDestroyed())
                            return;

                        try {

                            org.json.JSONObject detail =
                                new org.json.JSONObject();

                            detail.put("productId", productId);
                            detail.put("requestId", requestId);
                            detail.put("state", state);
                            detail.put("launchAllowed", false);

                            webView.evaluateJavascript(
                                "window.dispatchEvent(new CustomEvent("
                                + "'lidyachat:welcome-preflight',"
                                + "{detail:" + detail.toString()
                                + "}));",
                                null
                            );

                        } catch (Exception ignored) {}
                    });

                }, "LidyaWelcomePreflight").start();
            });
        }

        @JavascriptInterface
        public void cancelWelcomePreflight() {
            runOnUiThread(() -> {
                welcomePreflightGeneration++;
            });
        }



        @JavascriptInterface
        public boolean welcomeLaunchAvailable() {
            return PlayBillingCatalog.welcomeLaunchAvailable();
        }

        @JavascriptInterface
        public void startWelcomePurchase(
            String productId,
            String accessToken,
            String requestId
        ) {

            runOnUiThread(() -> {

                if (!PlayBillingCatalog.welcomeLaunchAvailable())
                    return;

                if (!trustedPage()
                    || !activityResumed
                    || isFinishing()
                    || isDestroyed())
                    return;

                if (!PlayProductPolicy.isWelcome(productId)
                    || !PlayProductPolicy.validSessionToken(accessToken)
                    || !WelcomeLaunchPolicy.validRequest(requestId))
                    return;

                final int page = pageGeneration;
                final int generation = welcomeLaunchGeneration;

                java.util.function.BooleanSupplier allowed =
                    () -> WelcomeSessionPolicy.allowed(
                        page,
                        pageGeneration,
                        generation,
                        welcomeLaunchGeneration,
                        trustedPage(),
                        activityResumed,
                        isFinishing(),
                        isDestroyed()
                    );

                verifyWelcomeSession(
                    accessToken,
                    allowed,
                    confirmed -> {

                        if (!confirmed ||
                            !allowed.getAsBoolean())
                            return;

                        playBillingCatalog.purchaseWelcome(
                            productId,
                            accessToken,
                            requestId,
                            allowed,
                            result -> verifyWelcomeSession(
                                accessToken,
                                allowed,
                                result
                            )
                        );
                    }
                );
            });
        }

        @JavascriptInterface
        public void cancelWelcomeLaunch() {
            runOnUiThread(() -> {
                welcomeLaunchGeneration++;
            });
        }

        @JavascriptInterface
        public void recoverWelcomePurchases() {
            runOnUiThread(() -> {
                if (!trustedPage() || !activityResumed
                    || isFinishing() || isDestroyed())
                    return;

                playBillingCatalog.recoverWelcome();
            });
        }

        @JavascriptInterface
        public void recoverWelcomePurchasesV23(String requestId) {

            if (requestId == null ||
                !requestId.matches("[a-f0-9]{32}"))
                return;

            runOnUiThread(() -> {

                if (!trustedPage() || !activityResumed
                    || isFinishing() || isDestroyed())
                    return;

                playBillingCatalog.recoverWelcome(requestId);
            });
        }

        @JavascriptInterface public void recoverPlayPurchases() {
            runOnUiThread(() -> {
                if (!trustedPage() || !activityResumed || isFinishing() || isDestroyed()) return;
                playBillingCatalog.recover();
            });
        }
        @JavascriptInterface public String getViewportInsets() {
            return "{\"handled\":" + viewportInsetsHandled + "}";
        }
        @JavascriptInterface public String beginDocument(String filename, long size) {
            if (!documentPageTrusted || documentDownloads == null) return "";
            String id = documentDownloads.begin(filename, size);
            if (!id.isEmpty()) documentGeneration = pageGeneration;
            return id;
        }
        @JavascriptInterface public boolean appendDocument(String id, String base64) {
            if (!documentPageTrusted || documentGeneration != pageGeneration) return false;
            return documentDownloads.append(id, base64);
        }
        @JavascriptInterface public void abortDocument(String id) {
            documentDownloads.cancel(id);
            runOnUiThread(() -> { if (pendingDocument != null && pendingDocument.token.equals(id)) pendingDocument = null; });
        }
        @JavascriptInterface public void finishDocument(String id) {
            runOnUiThread(() -> {
                if (!trustedPage() || documentGeneration != pageGeneration || !activityResumed || isFinishing() || isDestroyed()) {
                    documentDownloads.cancel(id); return;
                }
                MessageFileDownloads.Pending pending = documentDownloads.prepare(id);
                if (pending == null) { sendDocumentResult(id, false); return; }
                pendingDocument = pending;
                try {
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType(pending.mime); intent.putExtra(Intent.EXTRA_TITLE, pending.name);
                    startActivityForResult(intent, DOCUMENT_SAVE);
                } catch (RuntimeException error) {
                    pendingDocument = null; documentDownloads.cancel(id); sendDocumentResult(id, false);
                }
            });
        }
        @JavascriptInterface public String cameraVersion() { return "3"; }
        @JavascriptInterface
        public void googleSignIn() {
            runOnUiThread(() -> {
                if (!trustedPage()) return;
                // Clear Google's cached choice so another account can be selected.
                googleClient.signOut().addOnCompleteListener(task -> {
                    if (isFinishing() || isDestroyed() || !trustedPage()) return;
                    Intent intent = googleClient.getSignInIntent();
                    startActivityForResult(intent, GOOGLE_SIGN_IN);
                });
            });
        }
    }

    private static boolean trustedOrigin(Uri uri) {
        return uri != null && "https".equals(uri.getScheme())
                && (uri.getPort() == -1 || uri.getPort() == 443)
                && uri.getUserInfo() == null
                && (ERISCHAT_HOST.equals(uri.getHost())
                    || "lidyachat.com".equals(uri.getHost()));
    }


    private void verifyWelcomeSession(
        String expectedToken,
        java.util.function.BooleanSupplier allowed,
        java.util.function.Consumer<Boolean> result
    ) {

        runOnUiThread(() -> {

            if (webView == null
                || allowed == null
                || !allowed.getAsBoolean()
                || !PlayProductPolicy.validSessionToken(
                    expectedToken)) {

                result.accept(false);
                return;
            }

            try {

                webView.evaluateJavascript(
                    "(function(){try{"
                    + "var p=window.ErisPlatform;"
                    + "if(!p||typeof p.getAccessToken!=='function')return null;"
                    + "var t=p.getAccessToken();"
                    + "return typeof t==='string'?t:null;"
                    + "}catch(e){return null;}})()",

                    current -> result.accept(
                        allowed.getAsBoolean()
                        && WelcomeSessionPolicy.matches(
                            expectedToken, current
                        )
                    )
                );

            } catch (RuntimeException ignored) {

                result.accept(false);
            }
        });
    }

    private boolean trustedPage() {
        return webView != null && webView.getUrl() != null
                && trustedOrigin(Uri.parse(webView.getUrl()));
    }

    private void cancelMedia() {
        ValueCallback<Uri[]> callback = mediaCallback;
        mediaCallback = null;
        pendingCameraIntent = null;
        if (callback != null) callback.onReceiveValue(null);
        captureUri = null;
        if (captureFile != null) { captureFile.delete(); captureFile = null; }
    }

    private void denyPendingMicrophone() {
        PermissionRequest request = pendingMicrophone;
        pendingMicrophone = null;
        if (request != null) request.deny();
    }

    private void launchMediaIntent(Intent intent) {
        boolean camera = MediaStore.ACTION_IMAGE_CAPTURE.equals(intent.getAction())
                || MediaStore.ACTION_VIDEO_CAPTURE.equals(intent.getAction());
        if (camera && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            pendingCameraIntent = intent;
            requestPermissions(new String[]{Manifest.permission.CAMERA}, FILE_CAMERA_PERMISSION);
        } else startActivityForResult(intent, MEDIA_PICK);
    }

    private String[] requestedMediaResources(PermissionRequest request) {
        ArrayList<String> resources = new ArrayList<>();
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)
                    || PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) resources.add(resource);
            else return new String[0];
        }
        return resources.toArray(new String[0]);
    }

    private boolean mediaPermissionsGranted(String[] resources) {
        for (String resource : resources) {
            String permission = PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)
                    ? Manifest.permission.CAMERA : Manifest.permission.RECORD_AUDIO;
            if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) return false;
        }
        return resources.length > 0;
    }

    private boolean trustedMediaRequest(PermissionRequest request) {
        if (request == null || isFinishing() ||
                isDestroyed() || !trustedPage()) return false;

        Uri page = Uri.parse(webView.getUrl());
        Uri origin = request.getOrigin();

        return trustedOrigin(origin)
                && page.getHost().equals(origin.getHost());
    }

    private void handleMicrophoneRequest(PermissionRequest request) {
        if (!activityResumed || !trustedMediaRequest(request)) {
            request.deny(); return;
        }
        String[] resources = requestedMediaResources(request);
        if (resources.length == 0 || pendingMicrophone != null || microphoneDialogOpen || pendingCameraIntent != null) {
            request.deny(); return;
        }
        if (mediaPermissionsGranted(resources)) { request.grant(resources); return; }
        ArrayList<String> permissions = new ArrayList<>();
        for (String resource : resources) {
            String permission = PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)
                    ? Manifest.permission.CAMERA : Manifest.permission.RECORD_AUDIO;
            if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED && !permissions.contains(permission))
                permissions.add(permission);
        }
        pendingMicrophone = request;
        permissionPageGeneration = pageGeneration;
        microphoneDialogOpen = true;
        try { requestPermissions(permissions.toArray(new String[0]), MICROPHONE_PERMISSION); }
        catch (RuntimeException error) { microphoneDialogOpen = false; denyPendingMicrophone(); }
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);

        if (requestCode == LocalMusicLibrary.REQUEST_PERMISSION) {
            if (localMusicLibrary != null)
                localMusicLibrary.permissionResult();

            notifyLocalMusicResume();
            return;
        }
        if (requestCode == FILE_CAMERA_PERMISSION) {
            Intent intent = pendingCameraIntent;
            pendingCameraIntent = null;
            if (intent == null) return;
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                    && mediaCallback != null && mediaPageGeneration == pageGeneration && trustedPage()
                    && !isFinishing() && !isDestroyed()) {
                try { startActivityForResult(intent, MEDIA_PICK); }
                catch (RuntimeException error) { cancelMedia(); }
            } else {
                cancelMedia();
                android.widget.Toast.makeText(this, LidyaNativeLanguage.text(this, "Kamera izni verilmedi.", "Kamera icazəsi verilmədi."), android.widget.Toast.LENGTH_LONG).show();
            }
            return;
        }
        if (requestCode != MICROPHONE_PERMISSION) return;
        microphoneDialogOpen = false;
        completePendingMediaPermission();
    }

    private void completePendingMediaPermission() {
        if (microphoneDialogOpen) return;

        PermissionRequest request = pendingMicrophone;

        if (request != null && !activityResumed) {
            for (String resource : requestedMediaResources(request)) {
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource))
                    return;
            }
        }

        pendingMicrophone = null;
        if (request == null) return;
        String[] resources = requestedMediaResources(request);
        if (mediaPermissionsGranted(resources)
                && permissionPageGeneration == pageGeneration
                && trustedMediaRequest(request)) request.grant(resources);
        else request.deny();
    }

    @Override
    protected void onActivityResult(
            int requestCode,
            int resultCode,
            Intent data
    ) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == DOCUMENT_SAVE) {
            MessageFileDownloads.Pending pending = pendingDocument;
            pendingDocument = null;
            if (pending == null) return;
            if (resultCode != RESULT_OK || data == null || data.getData() == null || !trustedPage()
                    || documentGeneration != pageGeneration || !documentDownloads.isCurrent(pending.token)) {
                documentDownloads.cancel(pending.token); sendDocumentResult(pending.token, false); return;
            }
            Uri destination = data.getData();
            new Thread(() -> {
                boolean saved = false;
                try (FileInputStream input = new FileInputStream(pending.file);
                     OutputStream output = getContentResolver().openOutputStream(destination, "w")) {
                    if (output == null) throw new IOException("No output stream");
                    byte[] buffer = new byte[65536]; int count;
                    while ((count = input.read(buffer)) != -1) {
                        if (!documentDownloads.isCurrent(pending.token) || documentGeneration != pageGeneration)
                            throw new IOException("Transfer cancelled");
                        output.write(buffer, 0, count);
                    }
                    output.flush(); saved = true;
                } catch (IOException | RuntimeException ignored) { }
                final boolean success = saved;
                documentDownloads.cancel(pending.token);
                runOnUiThread(() -> sendDocumentResult(pending.token, success));
            }, "message-document-save").start();
            return;
        }
        if (requestCode == MEDIA_PICK) {
            ValueCallback<Uri[]> callback = mediaCallback;
            mediaCallback = null;
            if (callback == null) return;
            Uri[] result = null;
            if (resultCode == RESULT_OK && trustedPage() && mediaPageGeneration == pageGeneration) {
                if (captureUri != null && captureFile != null && captureFile.length() > 0)
                    result = new Uri[]{captureUri};
                else result = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            }
            callback.onReceiveValue(result);
            if (result == null && captureFile != null) { captureFile.delete(); captureFile = null; }
            captureUri = null;
            return;
        }
        if (requestCode != GOOGLE_SIGN_IN || !trustedPage()) return;
        if (data == null) {
            sendGoogleError("Google giriş sonucu alınamadı (resultCode: " + resultCode + ").");
            return;
        }

        try {
            GoogleSignInAccount account =
                    GoogleSignIn.getSignedInAccountFromIntent(data)
                            .getResult(ApiException.class);

            String token = account.getIdToken();

            if (token == null) {
                sendGoogleError("Google ID token alınamadı.");
                return;
            }

            sendGoogleToken(token);

        } catch (ApiException e) {
            sendGoogleError(
                    "Google giriş hatası (" + e.getStatusCode() + ")"
            );
        }
    }

    private void sendDocumentResult(String id, boolean saved) {
        if (webView == null || isFinishing() || isDestroyed() || !trustedPage()) return;
        webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('erischat:document-saved',{detail:{id:"
                + quote(id) + ",saved:" + saved + "}}));", null);
    }

    private void sendGoogleToken(String token) {
        String js =
                "window.dispatchEvent(new CustomEvent(" +
                "'erischat:native-google-token'," +
                "{detail:{credential:" + quote(token) + "}}));";

        webView.evaluateJavascript(js, null);
    }

    private void sendGoogleError(String message) {
        String js =
                "window.dispatchEvent(new CustomEvent(" +
                "'erischat:native-google-error'," +
                "{detail:{message:" + quote(message) + "}}));";

        webView.evaluateJavascript(js, null);
    }

    private String quote(String value) {
        return "\"" +
                value.replace("\\", "\\\\")
                     .replace("\"", "\\\"")
                     .replace("\n", "\\n")
                     .replace("\r", "\\r") +
                "\"";
    }

    @Override protected void onDestroy() {
        if (localMusicLibrary != null) {
            localMusicLibrary.close();
            localMusicLibrary = null;
        }

        if (lidyaBannerAds != null) {
            lidyaBannerAds.close();
        }

        if (lidyaNativeAdSession != null) {
            lidyaNativeAdSession.close();
        }

        if (lidyaRewardedAds != null) lidyaRewardedAds.close();
        if (playBillingCatalog != null) playBillingCatalog.close();
        documentPageTrusted = false;
        if (documentDownloads != null) documentDownloads.cancelAll();
        pendingDocument = null;
        if (bundledContent != null) bundledContent.close();
        cancelMedia();
        denyPendingMicrophone();
        if (webView != null) {
            webView.removeJavascriptInterface("ErisChatAndroid");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (lidyaNativeAdSession != null
                && lidyaNativeAdSession.dismissPreview()) {
            return;
        }

        if (webView == null) {
            super.onBackPressed();
            return;
        }
        if (!trustedPage()) {
            if (webView.canGoBack()) webView.goBack();
            else confirmAppExit();
            return;
        }
        webView.evaluateJavascript(
            "(function(){try{return !!(window.LidyaAndroidBack && window.LidyaAndroidBack.handle());}catch(e){return false;}})()",
            result -> {
                if ("true".equals(result)) return;
                if (isFinishing() || isDestroyed()) return;
                confirmAppExit();
            }
        );
    }

    private void confirmAppExit() {
        if (isFinishing() || isDestroyed()) return;
        new android.app.AlertDialog.Builder(this)
            .setTitle("LidyaChat")
            .setMessage(LidyaNativeLanguage.text(this, "Uygulamadan çıkmak istiyor musunuz?", "Tətbiqdən çıxmaq istəyirsiniz?"))
            .setNegativeButton(LidyaNativeLanguage.text(this, "Vazgeç", "İmtina et"), (dialog, which) -> dialog.dismiss())
            .setPositiveButton(LidyaNativeLanguage.text(this, "Çıkış", "Çıxış"), (dialog, which) -> finish())
            .show();
    }
}
