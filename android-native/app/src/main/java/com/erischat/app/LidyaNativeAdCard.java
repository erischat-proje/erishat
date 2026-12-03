package com.erischat.app;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdLoader;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.nativead.MediaView;
import com.google.android.gms.ads.nativead.NativeAd;
import com.google.android.gms.ads.nativead.NativeAdOptions;
import com.google.android.gms.ads.nativead.NativeAdView;

import java.util.function.BooleanSupplier;
import java.util.function.Consumer;

/**
 * LidyaChat Native Ad V3.1.
 *
 * Test-only renderer.
 * No currency rewards, custom click handlers
 * or automatic production placement.
 *
 * All public operations must run on the UI thread.
 */
final class LidyaNativeAdCard {

    static final String TEST_NATIVE_UNIT =
        "ca-app-pub-3940256099942544/2247696110";

    private final Activity activity;
    private final BooleanSupplier allowed;

    private NativeAd nativeAd;
    private NativeAdView nativeView;

    private boolean closed;
    private boolean loading;
    private int generation;

    LidyaNativeAdCard(
        Activity activity,
        BooleanSupplier allowed
    ) {
        this.activity = activity;
        this.allowed = allowed;
    }

    private boolean valid(int expected) {
        return !closed
            && expected == generation
            && !activity.isFinishing()
            && !activity.isDestroyed()
            && allowed.getAsBoolean();
    }

    void load(
        boolean dark,
        boolean az,
        Consumer<NativeAdView> onReady,
        Runnable onUnavailable
    ) {
        load(dark, az, false, onReady, onUnavailable);
    }

    void load(
        boolean dark,
        boolean az,
        boolean live,
        Consumer<NativeAdView> onReady,
        Runnable onUnavailable
    ) {
        if (live && (!BuildConfig.LIDYA_REAL_PASSIVE_ADS
                || BuildConfig.DEBUG)) {
            onUnavailable.run();
            return;
        }

        if (closed || loading || nativeAd != null) {
            return;
        }

        if (!valid(generation)) {
            onUnavailable.run();
            return;
        }

        final int request = ++generation;
        loading = true;

        try {
            AdLoader loader = new AdLoader.Builder(
                activity, live
                    ? BuildConfig.LIDYA_NATIVE_AD_UNIT
                    : TEST_NATIVE_UNIT
            )
            .forNativeAd(ad -> {
                if (!valid(request)) {
                    ad.destroy();

                    if (request == generation) {
                        loading = false;
                        onUnavailable.run();
                    }
                    return;
                }

                loading = false;
                nativeAd = ad;

                try {
                    nativeView = render(ad, dark, az);
                    onReady.accept(nativeView);
                } catch (RuntimeException error) {
                    clear();
                    onUnavailable.run();
                }
            })
            .withAdListener(new AdListener() {
                @Override
                public void onAdFailedToLoad(
                    LoadAdError error
                ) {
                    if (request != generation) return;

                    loading = false;

                    if (!closed) {
                        onUnavailable.run();
                    }
                }
            })
            .withNativeAdOptions(
                new NativeAdOptions.Builder()
                    .setAdChoicesPlacement(
                        NativeAdOptions.ADCHOICES_TOP_RIGHT
                    )
                    .build()
            )
            .build();

            loader.loadAd(
                new AdRequest.Builder().build()
            );

        } catch (RuntimeException error) {
            loading = false;
            onUnavailable.run();
        }
    }

    private int dp(int value) {
        return Math.round(
            value * activity.getResources()
                .getDisplayMetrics().density
        );
    }

    private int color(String hex) {
        return Color.parseColor(hex);
    }

    private GradientDrawable background(
        int fill, int border, int radius
    ) {
        GradientDrawable drawable =
            new GradientDrawable();

        drawable.setColor(fill);
        drawable.setCornerRadius(dp(radius));

        if (border != Color.TRANSPARENT) {
            drawable.setStroke(dp(1), border);
        }

        return drawable;
    }

    private TextView label(
        String value, int size, int ink,
        boolean bold
    ) {
        TextView text = new TextView(activity);

        text.setText(value == null ? "" : value);
        text.setTextColor(ink);
        text.setTextSize(size);

        if (bold) {
            text.setTypeface(
                Typeface.DEFAULT, Typeface.BOLD
            );
        }

        return text;
    }

    private LinearLayout.LayoutParams row() {
        LinearLayout.LayoutParams params =
            new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            );

        params.bottomMargin = dp(10);
        return params;
    }

    private boolean present(String value) {
        return value != null
            && !value.trim().isEmpty();
    }

    private NativeAdView render(
        NativeAd ad, boolean dark, boolean az
    ) {
        int panel = color(
            dark ? "#211813" : "#FFF8E9"
        );

        int ink = color(
            dark ? "#F5E7D5" : "#392719"
        );

        int secondary = color(
            dark ? "#D9BA98" : "#70543B"
        );

        int line = color(
            dark ? "#95643F" : "#D6B375"
        );

        int accent = color(
            dark ? "#865B37" : "#856126"
        );

        if (!present(ad.getHeadline())
                || !present(ad.getCallToAction())
                || ad.getMediaContent() == null) {
            throw new IllegalArgumentException(
                "Missing native ad assets"
            );
        }

        NativeAdView view =
            new NativeAdView(activity);

        view.setBackground(
            background(panel, line, 18)
        );

        LinearLayout content =
            new LinearLayout(activity);

        content.setOrientation(
            LinearLayout.VERTICAL
        );

        content.setPadding(
            dp(14), dp(12), dp(14), dp(14)
        );

        view.addView(content,
            new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        );

        // Reserved space for SDK AdChoices.
        FrameLayout attribution =
            new FrameLayout(activity);

        content.addView(
            attribution,
            new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(32)
            )
        );

        TextView badge = label(
            az ? "Reklam" : "Reklam",
            12, Color.WHITE, true
        );

        badge.setMinHeight(dp(24));
        badge.setMinWidth(dp(54));
        badge.setGravity(Gravity.CENTER);

        badge.setPadding(
            dp(8), dp(3), dp(8), dp(3)
        );

        badge.setBackground(
            background(
                accent, Color.TRANSPARENT, 6
            )
        );

        attribution.addView(
            badge,
            new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.LEFT
            )
        );

        LinearLayout header =
            new LinearLayout(activity);

        header.setGravity(
            Gravity.CENTER_VERTICAL
        );

        content.addView(header, row());

        ImageView icon =
            new ImageView(activity);

        icon.setScaleType(
            ImageView.ScaleType.FIT_CENTER
        );

        LinearLayout.LayoutParams iconSize =
            new LinearLayout.LayoutParams(
                dp(48), dp(48)
            );

        iconSize.rightMargin = dp(10);
        header.addView(icon, iconSize);

        if (ad.getIcon() != null
                && ad.getIcon().getDrawable() != null) {
            icon.setImageDrawable(
                ad.getIcon().getDrawable()
            );
        } else {
            icon.setVisibility(View.GONE);
        }

        view.setIconView(icon);

        LinearLayout titles =
            new LinearLayout(activity);

        titles.setOrientation(
            LinearLayout.VERTICAL
        );

        header.addView(
            titles,
            new LinearLayout.LayoutParams(
                0,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                1
            )
        );

        TextView headline = label(
            ad.getHeadline(), 17, ink, true
        );

        titles.addView(headline);
        view.setHeadlineView(headline);

        TextView advertiser = label(
            ad.getAdvertiser(),
            12, secondary, false
        );

        titles.addView(advertiser);

        if (!present(ad.getAdvertiser())) {
            advertiser.setVisibility(View.GONE);
        }

        view.setAdvertiserView(advertiser);

        MediaView media = new MediaView(activity);

        media.setImageScaleType(
            ImageView.ScaleType.FIT_CENTER
        );

        LinearLayout.LayoutParams mediaSize =
            new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                dp(190)
            );

        mediaSize.bottomMargin = dp(10);

        content.addView(media, mediaSize);
        view.setMediaView(media);
        media.setMediaContent(ad.getMediaContent());

        TextView body = label(
            ad.getBody(), 14, ink, false
        );

        content.addView(body, row());

        if (!present(ad.getBody())) {
            body.setVisibility(View.GONE);
        }

        view.setBodyView(body);

        TextView rating = label(
            ad.getStarRating() == null
                ? ""
                : "★ " + ad.getStarRating(),
            12, secondary, false
        );

        content.addView(rating, row());

        if (ad.getStarRating() == null) {
            rating.setVisibility(View.GONE);
        }

        view.setStarRatingView(rating);

        TextView store = label(
            ad.getStore(), 12, secondary, false
        );

        content.addView(store, row());

        if (!present(ad.getStore())) {
            store.setVisibility(View.GONE);
        }

        view.setStoreView(store);

        TextView price = label(
            ad.getPrice(), 12, secondary, false
        );

        content.addView(price, row());

        if (!present(ad.getPrice())) {
            price.setVisibility(View.GONE);
        }

        view.setPriceView(price);

        TextView cta = label(
            ad.getCallToAction(),
            15, Color.WHITE, true
        );

        cta.setGravity(Gravity.CENTER);
        cta.setMinHeight(dp(46));

        cta.setPadding(
            dp(12), dp(10), dp(12), dp(10)
        );

        cta.setBackground(
            background(
                accent, Color.TRANSPARENT, 12
            )
        );

        content.addView(cta, row());
        view.setCallToActionView(cta);

        // All clicks and impressions are SDK-managed.
        view.setNativeAd(ad);

        return view;
    }

    void clear() {
        generation++;
        loading = false;

        if (nativeView != null) {
            if (nativeView.getParent()
                    instanceof ViewGroup) {
                ((ViewGroup) nativeView.getParent())
                    .removeView(nativeView);
            }

            nativeView.destroy();
            nativeView = null;
        }

        if (nativeAd != null) {
            nativeAd.destroy();
            nativeAd = null;
        }
    }

    void close() {
        closed = true;
        clear();
    }
}
