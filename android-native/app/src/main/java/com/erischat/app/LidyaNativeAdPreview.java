package com.erischat.app;

import android.app.Activity;
import android.graphics.Color;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import com.google.android.gms.ads.nativead.NativeAdView;

/**
 * Test-only native preview.
 * Never overlays the WebView or its touch targets.
 */
final class LidyaNativeAdPreview {

    private final Activity activity;
    private final FrameLayout viewport;
    private final WebView webView;

    private LinearLayout screen;

    LidyaNativeAdPreview(
        Activity activity,
        FrameLayout viewport,
        WebView webView
    ) {
        this.activity = activity;
        this.viewport = viewport;
        this.webView = webView;
    }

    private int dp(int value) {
        return Math.round(
            value * activity.getResources()
                .getDisplayMetrics().density
        );
    }

    boolean isShowing() {
        return screen != null;
    }

    void show(
        NativeAdView ad,
        boolean dark,
        boolean az,
        Runnable onClose
    ) {
        if (screen != null
                || ad.getParent() != null) {
            throw new IllegalStateException(
                "Native preview already attached"
            );
        }

        LinearLayout root =
            new LinearLayout(activity);

        root.setOrientation(
            LinearLayout.VERTICAL
        );

        root.setBackgroundColor(
            Color.parseColor(
                dark ? "#211813" : "#FFF8E9"
            )
        );

        root.setPadding(
            dp(16), dp(12), dp(16), dp(16)
        );

        TextView title = new TextView(activity);

        title.setText(
            az
                ? "Test reklam önizləməsi"
                : "Test reklam önizlemesi"
        );

        title.setTextSize(18);

        title.setTextColor(
            Color.parseColor(
                dark ? "#F5E7D5" : "#392719"
            )
        );

        root.addView(title);

        Button close = new Button(activity);

        close.setText(
            az ? "Bağla" : "Kapat"
        );

        close.setOnClickListener(
            view -> onClose.run()
        );

        root.addView(close);

        View space = new View(activity);

        root.addView(
            space,
            new LinearLayout.LayoutParams(
                1, dp(24)
            )
        );

        ScrollView scroll =
            new ScrollView(activity);

        scroll.addView(
            ad,
            new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        );

        root.addView(
            scroll,
            new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1
            )
        );

        screen = root;

        // The native screen replaces the web surface.
        // No advertisement overlaps web content.
        webView.setVisibility(View.GONE);

        viewport.addView(
            root,
            new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        );
    }

    void clear() {
        if (screen == null) return;

        viewport.removeView(screen);

        screen = null;

        webView.setVisibility(View.VISIBLE);
    }
}
