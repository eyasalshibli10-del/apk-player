package apkplayer.home;

import android.content.Context;
import android.view.View;
import android.view.ViewGroup;

/** Equal cells, filled from the reading side. */
class Grid extends ViewGroup {
    int columns;
    private final int rows;
    private final boolean rtl;

    Grid(Context context, int columns, int rows, boolean rtl) {
        super(context);
        this.columns = columns;
        this.rows = rows;
        this.rtl = rtl;
    }

    @Override
    protected void onMeasure(int widthSpec, int heightSpec) {
        int w = MeasureSpec.getSize(widthSpec), h = MeasureSpec.getSize(heightSpec);
        setMeasuredDimension(w, h);
        int cw = MeasureSpec.makeMeasureSpec((w - getPaddingLeft() - getPaddingRight()) / columns, MeasureSpec.EXACTLY);
        int ch = MeasureSpec.makeMeasureSpec((h - getPaddingTop() - getPaddingBottom()) / rows, MeasureSpec.EXACTLY);
        for (int i = 0; i < getChildCount(); i++) getChildAt(i).measure(cw, ch);
    }

    @Override
    protected void onLayout(boolean changed, int l, int t, int r, int b) {
        for (int i = 0; i < getChildCount(); i++) {
            View child = getChildAt(i);
            int col = rtl ? columns - 1 - i % columns : i % columns;
            int x = getPaddingLeft() + col * child.getMeasuredWidth(), y = getPaddingTop() + i / columns * child.getMeasuredHeight();
            child.layout(x, y, x + child.getMeasuredWidth(), y + child.getMeasuredHeight());
        }
    }
}
