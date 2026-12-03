package com.erischat.app;

import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.MotionEvent;
import android.view.ViewTreeObserver;
import android.os.SystemClock;
import android.view.Gravity;
import android.webkit.WebView;
import android.widget.FrameLayout;
import com.google.android.gms.ads.nativead.NativeAdView;

final class LidyaNativeInlineSurface {
    private final FrameLayout viewport, host;
    private final WebView web;
    private final Handler handler =
        new Handler(Looper.getMainLooper());
    private final Runnable expiry = this::hide;
    private boolean gestureActive;
    private boolean gestureInside;
    private float downX,downY;
    private final int touchSlop;
    private long blockedUntil;

    private final ViewTreeObserver.OnScrollChangedListener
        scrollListener = this::invalidatePosition;

    private final View.OnLayoutChangeListener
        layoutListener = (v,l,t,r,b,ol,ot,or,ob)
            -> invalidatePosition();

    LidyaNativeInlineSurface(FrameLayout viewport, WebView web) {
        this.viewport = viewport;
        this.web = web;
        touchSlop=android.view.ViewConfiguration
            .get(viewport.getContext())
            .getScaledTouchSlop();
        host = new FrameLayout(viewport.getContext());
        host.setVisibility(View.INVISIBLE);
        host.setClipChildren(true);
        web.getViewTreeObserver()
            .addOnScrollChangedListener(scrollListener);
        web.addOnLayoutChangeListener(layoutListener);
    }

    private double scale(double vw) {
        return Double.isFinite(vw) && vw >= 200
            ? web.getWidth() / vw : 0;
    }

    int measure(NativeAdView ad,double w,double vw) {
        double s = scale(vw);
        if (s <= 0 || !Double.isFinite(w)
                || w < 200 || w > vw) return 0;
        ad.measure(
            View.MeasureSpec.makeMeasureSpec(
                (int)Math.round(w*s), View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(
                0, View.MeasureSpec.UNSPECIFIED));
        int h = ad.getMeasuredHeight();
        return h > 0 && h <= web.getHeight()
            ? (int)Math.ceil(h/s)+2 : 0;
    }

    boolean show(NativeAdView ad,double x,double y,
                 double w,double h,double vw,double vh) {
        if(gestureActive) return false;

        if(SystemClock.elapsedRealtime()<blockedUntil){
            hide();
            return false;
        }

        double s = scale(vw);
        if (s <= 0 || !Double.isFinite(x+y+w+h+vh)
                || x < 0 || y < 0 || w < 200 || h <= 0
                || x+w > vw || y+h > vh
                || Math.abs(web.getHeight()-vh*s)>4
                || web.getVisibility()!=View.VISIBLE) {
            hide(); return false;
        }

        int width = (int)Math.round(w*s);
        int height = ad.getMeasuredHeight();

        if (width != ad.getMeasuredWidth()
                || height <= 0 || height > h*s) {
            hide(); return false;
        }

        int[] a = new int[2], b = new int[2];
        web.getLocationInWindow(a);
        viewport.getLocationInWindow(b);

        int left = a[0]-b[0]-viewport.getPaddingLeft()
            +(int)Math.round(x*s);
        int top = a[1]-b[1]-viewport.getPaddingTop()
            +(int)Math.round(y*s);

        if (left<0 || top<0 ||
            left+width>viewport.getWidth()
                -viewport.getPaddingLeft()
                -viewport.getPaddingRight() ||
            top+height>viewport.getHeight()
                -viewport.getPaddingTop()
                -viewport.getPaddingBottom()) {
            hide(); return false;
        }

        if (ad.getParent()!=null && ad.getParent()!=host)
            return false;

        if (ad.getParent()==null)
            host.addView(ad,new FrameLayout.LayoutParams(width,height));

        FrameLayout.LayoutParams p =
            new FrameLayout.LayoutParams(
                width,height,Gravity.TOP|Gravity.LEFT);
        p.leftMargin=left;
        p.topMargin=top;

        if (host.getParent()==null) {
            hide();
            viewport.addView(host,p);
        } else {
            FrameLayout.LayoutParams old =
                (FrameLayout.LayoutParams)host.getLayoutParams();
            if(old.leftMargin!=left || old.topMargin!=top
                    || old.width!=width || old.height!=height) {
                hide();
                host.setLayoutParams(p);
            }
        }

        boolean aligned =
            host.getLeft()==left+viewport.getPaddingLeft()
            && host.getTop()==top+viewport.getPaddingTop()
            && host.getWidth()==width
            && host.getHeight()==height;

        host.setVisibility(aligned?View.VISIBLE:View.INVISIBLE);
        handler.removeCallbacks(expiry);
        handler.postDelayed(expiry,650L);
        return aligned;
    }

    void invalidatePosition() {
        blockedUntil=SystemClock.elapsedRealtime()+400L;
        hide();
    }

    void touch(MotionEvent e) {
        switch(e.getActionMasked()){
            case MotionEvent.ACTION_DOWN:
                gestureActive=true;
                downX=e.getRawX();
                downY=e.getRawY();

                int[] pos=new int[2];
                host.getLocationOnScreen(pos);

                gestureInside=
                    host.getVisibility()==View.VISIBLE
                    && downX>=pos[0]
                    && downY>=pos[1]
                    && downX<pos[0]+host.getWidth()
                    && downY<pos[1]+host.getHeight();

                if(!gestureInside)
                    invalidatePosition();
                break;

            case MotionEvent.ACTION_MOVE:
                if(!gestureInside ||
                   Math.hypot(
                       e.getRawX()-downX,
                       e.getRawY()-downY
                   )>touchSlop){
                    gestureInside=false;
                    invalidatePosition();
                }
                break;

            case MotionEvent.ACTION_POINTER_DOWN:
                gestureInside=false;
                invalidatePosition();
                break;

            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                if(!gestureInside ||
                   e.getActionMasked()==MotionEvent.ACTION_CANCEL)
                    invalidatePosition();

                gestureActive=false;
                gestureInside=false;
                break;
        }
    }

    void close() {
        clear();
        web.removeOnLayoutChangeListener(layoutListener);
        if(web.getViewTreeObserver().isAlive())
            web.getViewTreeObserver()
                .removeOnScrollChangedListener(scrollListener);
    }

    void hide() {
        handler.removeCallbacks(expiry);
        host.setVisibility(View.INVISIBLE);
    }

    void clear() {
        gestureInside=false;
        blockedUntil=Math.max(
            blockedUntil,
            SystemClock.elapsedRealtime()+400L
        );
        hide();
        host.removeAllViews();
        if(host.getParent()==viewport)
            viewport.removeView(host);
    }
}
