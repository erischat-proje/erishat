package com.erischat.app;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;

import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.LoadAdError;

import java.util.function.BooleanSupplier;

/**
 * V4.1: Dedicated adaptive banner surface.
 *
 * Test unit only.
 * No overlay, reward or custom ad click handling.
 * All operations run on the UI thread.
 */
final class LidyaBannerAds {

    static final String TEST_BANNER_UNIT =
        "ca-app-pub-3940256099942544/9214589741";

    private static final long MIN_REQUEST_INTERVAL =
        60000L;

    private static final long LOAD_TIMEOUT =
        15000L;

    private final Activity activity;
    private final FrameLayout host;
    private final View widthSource;
    private final BooleanSupplier allowed;

    private final Handler handler =
        new Handler(Looper.getMainLooper());

    private AdView banner;

    private int generation;
    private int requestedWidth;

    private boolean closed;

    private long lastRequestAt =
        -MIN_REQUEST_INTERVAL;

    private Runnable timeout;

    private String activeId;
    private long leaseUntil;
    private long sessionUntil;

    private static final long LEASE_MS = 3500L;
    private static final long SESSION_MS = 60000L;
    private static final long LIVE_SESSION_MS = 1800000L;

    private final Runnable leaseCheck = new Runnable() {
        @Override
        public void run() {
            long now = SystemClock.elapsedRealtime();

            if (activeId == null) return;

            if (!valid(generation)
                    || now >= leaseUntil
                    || now >= sessionUntil) {
                clear();
                return;
            }

            handler.postDelayed(this, 500L);
        }
    };

    private final View.OnLayoutChangeListener resizeListener;

    LidyaBannerAds(
        Activity activity,
        FrameLayout host,
        View widthSource,
        BooleanSupplier allowed
    ) {
        this.activity = activity;
        this.host = host;
        this.widthSource = widthSource;
        this.allowed = allowed;

        host.setVisibility(View.GONE);

        resizeListener = (
            view, left, top, right, bottom,
            oldLeft, oldTop, oldRight, oldBottom
        ) -> {
            if (banner != null
                    && widthDp() != requestedWidth) {
                clear();
            }
        };

        widthSource.addOnLayoutChangeListener(
            resizeListener
        );
    }

    private int widthDp() {
        float density = activity.getResources()
            .getDisplayMetrics().density;

        return (int) (
            widthSource.getWidth() / density
        );
    }

    private boolean valid(int expected) {
        return !closed
            && generation == expected
            && !activity.isFinishing()
            && !activity.isDestroyed()
            && allowed.getAsBoolean();
    }

    boolean isActive() {
        return banner != null;
    }

    private boolean validId(String id) {
        return id != null
            && id.matches("[A-Za-z0-9_-]{16,64}");
    }

    void renew(String id) {
        if (!validId(id)
                || !id.equals(activeId)) return;

        long now = SystemClock.elapsedRealtime();

        if (!valid(generation)
                || now >= leaseUntil
                || now >= sessionUntil) {
            clear();
            return;
        }

        leaseUntil = Math.min(
            now + LEASE_MS, sessionUntil
        );
    }

    void release(String id) {
        if (validId(id) && id.equals(activeId)) {
            clear();
        }
    }

    boolean request(String id) {
        return request(id, false);
    }

    boolean request(String id, boolean live) {
        if (live && (!BuildConfig.LIDYA_REAL_PASSIVE_ADS
                || BuildConfig.DEBUG)) return false;

        if (!validId(id)) return false;
        if (!valid(generation)) {
            clear();
            return false;
        }

        if (banner != null) {
            return false;
        }

        int width = widthDp();

        if (width < 200) {
            return false;
        }

        long now = SystemClock.elapsedRealtime();

        if (now - lastRequestAt
                < MIN_REQUEST_INTERVAL) {
            return false;
        }

        lastRequestAt = now;

        activeId = id;
        sessionUntil = now + (live ? LIVE_SESSION_MS : SESSION_MS);
        leaseUntil = now + LEASE_MS;

        handler.removeCallbacks(leaseCheck);
        handler.postDelayed(leaseCheck, 500L);

        final int request = ++generation;

        requestedWidth = width;

        try {
            AdView ad = new AdView(activity);

            banner = ad;

            ad.setAdUnitId(live
                ? BuildConfig.LIDYA_BANNER_AD_UNIT
                : TEST_BANNER_UNIT);

            ad.setAdSize(
                AdSize
                  .getCurrentOrientationAnchoredAdaptiveBannerAdSize(
                      activity, width
                  )
            );

            ad.setAdListener(new AdListener() {
                @Override
                public void onAdLoaded() {
                    if (banner != ad
                            || generation != request) {
                        return;
                    }

                    if (!valid(request)
                            || widthDp() != requestedWidth) {
                        clear();
                        return;
                    }

                    cancelTimeout();

                    host.setVisibility(View.VISIBLE);
                }

                @Override
                public void onAdFailedToLoad(
                    LoadAdError error
                ) {
                    if (banner == ad
                            && request == generation) {
                        clear();
                    }
                }
            });

            host.addView(
                ad,
                new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                    FrameLayout.LayoutParams.WRAP_CONTENT,
                    Gravity.CENTER
                )
            );

            // Hidden until the SDK reports a loaded ad.
            host.setVisibility(View.GONE);

            timeout = () -> {
                if (request == generation) {
                    clear();
                }
            };

            handler.postDelayed(
                timeout, LOAD_TIMEOUT
            );

            ad.loadAd(
                new AdRequest.Builder().build()
            );

            return true;

        } catch (RuntimeException error) {
            clear();
            return false;
        }
    }

    private void cancelTimeout() {
        if (timeout != null) {
            handler.removeCallbacks(timeout);
            timeout = null;
        }
    }

    void clear() {
        generation++;

        activeId = null;
        leaseUntil = 0;
        sessionUntil = 0;

        handler.removeCallbacks(leaseCheck);

        cancelTimeout();

        AdView previous = banner;

        banner = null;
        requestedWidth = 0;

        host.setVisibility(View.GONE);
        host.removeAllViews();

        if (previous != null) {
            previous.destroy();
        }
    }

    void close() {
        closed = true;

        clear();

        widthSource.removeOnLayoutChangeListener(
            resizeListener
        );
    }
}
