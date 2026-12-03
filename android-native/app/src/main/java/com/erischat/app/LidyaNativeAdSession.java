package com.erischat.app;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.webkit.WebView;
import android.widget.FrameLayout;

import com.google.android.gms.ads.nativead.NativeAdView;

import java.util.function.BooleanSupplier;
import java.util.function.IntSupplier;

import org.json.JSONObject;

/**
 * V3.3: Test-only native ad preparation.
 * No automatic display, click or reward.
 */
final class LidyaNativeAdSession {

    private static final long LOAD_TIMEOUT = 15000L;
    private static final long READY_TIMEOUT = 30000L;
    private static final long REQUEST_INTERVAL = 30000L;

    private final Activity activity;
    private final WebView webView;

    private final BooleanSupplier trusted;
    private final BooleanSupplier allowed;
    private final IntSupplier pageGeneration;

    private final Handler handler =
        new Handler(Looper.getMainLooper());

    private final LidyaNativeAdCard card;
    private final LidyaNativeAdPreview preview;
    private final LidyaNativeInlineSurface inline;
    private boolean inlineMode;
    private boolean activeLive;

    private boolean activeDark;
    private boolean activeAz;

    private String activeId;
    private int activePage = -1;

    private long lastRequestAt = -REQUEST_INTERVAL;

    private NativeAdView preparedView;

    private boolean closed;
    private Runnable timeout;
    private static final long POLICY_LEASE_MS = 20000L;
    private long policyUntil;
    private final Runnable policyCheck = new Runnable() {
        @Override public void run() {
            if (activeId == null) return;
            if (!validPage(activePage) || !allowed.getAsBoolean()
                    || SystemClock.elapsedRealtime() >= policyUntil) {
                clear();
                return;
            }
            handler.postDelayed(this, 500L);
        }
    };

    LidyaNativeAdSession(
        Activity activity,
        WebView webView,
        FrameLayout viewport,
        BooleanSupplier trusted,
        BooleanSupplier allowed,
        IntSupplier pageGeneration
    ) {
        this.activity = activity;
        this.webView = webView;
        this.trusted = trusted;
        this.allowed = allowed;
        this.pageGeneration = pageGeneration;

        preview = new LidyaNativeAdPreview(
            activity, viewport, webView
        );

        inline = new LidyaNativeInlineSurface(
            viewport, webView
        );

        card = new LidyaNativeAdCard(
            activity,
            () -> activeId != null
                && validPage(activePage)
                && allowed.getAsBoolean()
        );
    }

    private boolean validPage(int page) {
        return !closed
            && !activity.isFinishing()
            && !activity.isDestroyed()
            && trusted.getAsBoolean()
            && page == pageGeneration.getAsInt();
    }

    private boolean matches(String id, int page) {
        return id != null
            && id.equals(activeId)
            && activePage == page;
    }

    private boolean validId(String id) {
        return id != null
            && id.matches("[A-Za-z0-9_-]{16,64}");
    }

    void request(
        String id,
        boolean dark,
        boolean az,
        int page
    ) {
        request(id,dark,az,page,false);
    }

    void request(
        String id,
        boolean dark,
        boolean az,
        int page,
        boolean live
    ) {
        if(live && (
            !BuildConfig.LIDYA_REAL_PASSIVE_ADS
            || BuildConfig.DEBUG
        ))return;

        if (!validId(id) || !validPage(page)) {
            return;
        }

        if (!allowed.getAsBoolean()) {
            event(id, "unavailable", page);
            return;
        }

        if (activeId != null) {
            if (!matches(id, page)) {
                event(id, "busy", page);
            }
            return;
        }

        long now = SystemClock.elapsedRealtime();

        if (now - lastRequestAt < REQUEST_INTERVAL) {
            event(id, "cooldown", page);
            return;
        }

        lastRequestAt = now;
        activeId = id;
        activePage = page;
        activeLive = live;
        activeDark = dark;
        activeAz = az;
        policyUntil = now + POLICY_LEASE_MS;
        handler.removeCallbacks(policyCheck);
        handler.postDelayed(policyCheck, 500L);

        armTimeout(id, page, LOAD_TIMEOUT);

        event(id, "loading", page);

        card.load(
            dark,
            az,
            live,
            view -> {
                if (!matches(id, page)) return;

                if (!validPage(page)
                        || !allowed.getAsBoolean()) {
                    clear();
                    return;
                }

                preparedView = view;

                armTimeout(
                    id, page, READY_TIMEOUT
                );

                event(id, "ready", page);
            },
            () -> {
                if (!matches(id, page)) return;

                clear();

                event(id, "unavailable", page);
            }
        );
    }

    private void armTimeout(
        String id, int page, long delay
    ) {
        cancelTimeout();

        timeout = () -> {
            if (!matches(id, page)) return;

            clear();

            event(id, "expired", page);
        };

        handler.postDelayed(timeout, delay);
    }

    private void cancelTimeout() {
        if (timeout != null) {
            handler.removeCallbacks(timeout);
            timeout = null;
        }
    }

    void renew(String id, int page) {
        if (!matches(id, page) || !validPage(page)) return;
        long now = SystemClock.elapsedRealtime();
        if (!allowed.getAsBoolean() || now >= policyUntil) { clear(); return; }
        policyUntil = now + POLICY_LEASE_MS;
    }

    NativeAdView getPreparedView(
        String id, int page
    ) {
        if (!matches(id, page)
                || !validPage(page)
                || !allowed.getAsBoolean()
                || SystemClock.elapsedRealtime() >= policyUntil) {
            return null;
        }

        return preparedView;
    }

    void measureInline(
        String id,int page,double width,double vw
    ) {
        NativeAdView view=getPreparedView(id,page);
        if(view==null || preview.isShowing())return;

        inlineMode=true;
        int h=inline.measure(view,width,vw);

        if(h<=0){
            clear();
            return;
        }

        event(id,"inline_size:"+h,page);
    }

    void positionInline(
        String id,int page,double x,double y,
        double w,double h,double vw,double vh
    ) {
        NativeAdView view=getPreparedView(id,page);

        if(view==null || !inlineMode ||
                preview.isShowing())return;

        if(inline.show(view,x,y,w,h,vw,vh)){
            cancelTimeout();
            event(id,"inline_aligned",page);
        }
    }

    void touchInline(android.view.MotionEvent event) {
        inline.touch(event);
    }

    void hideInline(String id,int page) {
        if(matches(id,page))inline.hide();
    }

    void showPreview(String id, int page) {
        NativeAdView view = getPreparedView(id, page);

        if (activeLive || view == null || preview.isShowing() || inlineMode) {
            return;
        }

        try {
            preview.show(
                view,
                activeDark,
                activeAz,
                () -> release(id, page)
            );

            cancelTimeout();

            event(id, "shown", page);

        } catch (RuntimeException error) {
            clear();
            event(id, "unavailable", page);
        }
    }

    boolean dismissPreview() {
        if (!preview.isShowing()) return false;

        clear();

        return true;
    }

    void release(String id, int page) {
        if (!validId(id) || !matches(id, page)) {
            return;
        }

        boolean displayed = preview.isShowing() || inlineMode;

        clear();

        if (!displayed) {
            event(id, "released", page);
        }
    }

    void clear() {
        cancelTimeout();
        handler.removeCallbacks(policyCheck);
        policyUntil = 0;

        boolean displayed = preview.isShowing() || inlineMode;

        String previousId = activeId;
        int previousPage = activePage;

        inline.clear();
        inlineMode=false;
        activeLive=false;
        preview.clear();

        activeId = null;
        activePage = -1;
        preparedView = null;

        card.clear();

        if (displayed && previousId != null) {
            event(
                previousId,
                "released",
                previousPage
            );
        }
    }

    void close() {
        clear();

        closed = true;

        inline.close();
        card.close();
    }

    private void event(
        String id, String status, int page
    ) {
        if (!validPage(page)) return;

        webView.evaluateJavascript(
            "window.dispatchEvent(new CustomEvent("
            + "'lidyachat:native-ad-v3',{detail:{id:"
            + JSONObject.quote(id)
            + ",status:"
            + JSONObject.quote(status)
            + "}}));",
            null
        );
    }
}
