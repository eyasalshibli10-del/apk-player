package apkplayer.home;

import android.content.Context;
import android.view.MotionEvent;
import android.view.VelocityTracker;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.widget.Scroller;

/** Side-by-side pages that snap into place. Works from Android 2.3 on. */
class Pager extends ViewGroup {
    interface Listener { void onPage(int page); }

    Listener listener;
    private final Scroller scroller;
    private final int slop;
    private final boolean rtl;
    private VelocityTracker tracker;
    private float downX, downY, lastX;
    private boolean dragging;
    private int page;

    Pager(Context context, boolean rtl) {
        super(context);
        this.rtl = rtl;
        scroller = new Scroller(context);
        slop = ViewConfiguration.get(context).getScaledTouchSlop();
    }

    int page() { return page; }

    /** Pages run from the right in Arabic. */
    private int slot(int index) { return rtl ? getChildCount() - 1 - index : index; }

    void show(int index, boolean smooth) {
        page = Math.max(0, Math.min(index, getChildCount() - 1));
        int target = slot(page) * getWidth();
        scroller.forceFinished(true);
        if (smooth) {
            scroller.startScroll(getScrollX(), 0, target - getScrollX(), 0, 260);
            invalidate();
        } else {
            scrollTo(target, 0);
        }
        if (listener != null) listener.onPage(page);
    }

    @Override
    public void computeScroll() {
        if (!scroller.computeScrollOffset()) return;
        scrollTo(scroller.getCurrX(), 0);
        postInvalidate();
    }

    @Override
    protected void onMeasure(int widthSpec, int heightSpec) {
        int w = MeasureSpec.getSize(widthSpec), h = MeasureSpec.getSize(heightSpec);
        setMeasuredDimension(w, h);
        for (int i = 0; i < getChildCount(); i++) {
            getChildAt(i).measure(MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY));
        }
    }

    @Override
    protected void onLayout(boolean changed, int l, int t, int r, int b) {
        int w = r - l;
        for (int i = 0; i < getChildCount(); i++) {
            View child = getChildAt(i);
            child.layout(slot(i) * w, 0, (slot(i) + 1) * w, b - t);
        }
        if (scroller.isFinished() && !dragging) scrollTo(slot(page) * w, 0);
    }

    @Override
    public boolean onInterceptTouchEvent(MotionEvent e) {
        switch (e.getAction()) {
            case MotionEvent.ACTION_DOWN:
                downX = lastX = e.getX();
                downY = e.getY();
                dragging = !scroller.isFinished();
                break;
            case MotionEvent.ACTION_MOVE:
                float dx = Math.abs(e.getX() - downX);
                if (!dragging && dx > slop && dx > Math.abs(e.getY() - downY)) {
                    dragging = true;
                    lastX = e.getX();
                }
                break;
            default:
                dragging = false;
        }
        return dragging;
    }

    @Override
    public boolean onTouchEvent(MotionEvent e) {
        if (tracker == null) tracker = VelocityTracker.obtain();
        tracker.addMovement(e);
        int end = (getChildCount() - 1) * getWidth();
        switch (e.getAction()) {
            case MotionEvent.ACTION_DOWN:
                scroller.forceFinished(true);
                lastX = e.getX();
                break;
            case MotionEvent.ACTION_MOVE:
                if (!dragging && Math.abs(e.getX() - downX) > slop) dragging = true;
                if (dragging) scrollTo(Math.max(0, Math.min(end, getScrollX() + Math.round(lastX - e.getX()))), 0);
                lastX = e.getX();
                break;
            case MotionEvent.ACTION_UP:
            case MotionEvent.ACTION_CANCEL:
                tracker.computeCurrentVelocity(1000);
                float v = tracker.getXVelocity();
                tracker.recycle();
                tracker = null;
                dragging = false;
                if (getWidth() == 0) break;
                float at = getScrollX() / (float) getWidth();
                int to = Math.abs(v) > 500 ? (v < 0 ? (int) Math.ceil(at) : (int) Math.floor(at)) : Math.round(at);
                show(slot(to), true); // slot() is its own inverse
                break;
        }
        return true;
    }
}
