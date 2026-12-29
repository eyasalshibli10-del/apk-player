package apkplayer.home;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.DialogInterface;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.Uri;
import android.os.AsyncTask;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup.LayoutParams;
import android.view.Window;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** The home screen: clock and weather, pinned apps, a bottom bar, and the list of all apps. */
public class HomeActivity extends Activity {
    static HomeActivity current;

    private static final int COLUMNS = 4, HOME_ROWS = 3, DRAWER_ROWS = 5;

    private Apps apps;
    private ClockView clock;
    private Grid home;
    private Grid dock;
    private View front;
    private LinearLayout drawer;
    private Pager pager;
    private Dots dots;
    private boolean rtl;
    private float d;
    private int iconSize;
    private AsyncTask<?, ?, ?> loading;
    private final Set<String> changed = new HashSet<String>();
    private String added;

    private final BroadcastReceiver packages = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            String pkg = intent.getData() == null ? null : intent.getData().getSchemeSpecificPart();
            if (pkg == null) return;
            changed.add(pkg);
            if (Intent.ACTION_PACKAGE_ADDED.equals(intent.getAction()) && !intent.getBooleanExtra(Intent.EXTRA_REPLACING, false)) added = pkg;
            reload();
        }
    };
    private final BroadcastReceiver ticks = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) { clock.update(); }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(null);
        current = this;
        apps = new Apps(this);
        rtl = getResources().getBoolean(R.bool.rtl);
        DisplayMetrics m = getResources().getDisplayMetrics();
        d = m.density;
        int width = Math.min(m.widthPixels, m.heightPixels), height = Math.max(m.widthPixels, m.heightPixels);
        iconSize = Math.round(width / 4f * 0.62f);

        FrameLayout root = new FrameLayout(this);
        getWindow().setBackgroundDrawable(new BitmapDrawable(getResources(), Art.wallpaper(width, height)));
        if (Build.VERSION.SDK_INT >= 21) {
            Window w = getWindow();
            w.addFlags(0x80000000); // FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS
            w.setStatusBarColor(0);
            w.setNavigationBarColor(0);
            root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
            root.setFitsSystemWindows(true);
        }
        root.addView(front = buildFront(), fill());
        root.addView(drawer = buildDrawer(), fill());
        drawer.setVisibility(View.GONE);
        setContentView(root);

        IntentFilter filter = new IntentFilter(Intent.ACTION_PACKAGE_ADDED);
        filter.addAction(Intent.ACTION_PACKAGE_REMOVED);
        filter.addAction(Intent.ACTION_PACKAGE_CHANGED);
        filter.addDataScheme("package");
        registerReceiver(packages, filter);
        reload();
    }

    @Override
    protected void onDestroy() {
        unregisterReceiver(packages);
        if (loading != null) loading.cancel(false);
        if (current == this) current = null;
        super.onDestroy();
    }

    @Override
    protected void onResume() {
        super.onResume();
        IntentFilter filter = new IntentFilter(Intent.ACTION_TIME_TICK);
        filter.addAction(Intent.ACTION_TIME_CHANGED);
        filter.addAction(Intent.ACTION_TIMEZONE_CHANGED);
        registerReceiver(ticks, filter);
        clock.update();
    }

    @Override
    protected void onPause() {
        unregisterReceiver(ticks);
        super.onPause();
    }

    /** The home button. */
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        showDrawer(false);
    }

    @Override
    public void onBackPressed() { showDrawer(false); }

    void refreshWeather() { clock.update(); }

    private static FrameLayout.LayoutParams fill() { return new FrameLayout.LayoutParams(LayoutParams.FILL_PARENT, LayoutParams.FILL_PARENT); }

    private LinearLayout.LayoutParams row(float weight) { return new LinearLayout.LayoutParams(LayoutParams.FILL_PARENT, 0, weight); }

    private View buildFront() {
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        clock = new ClockView(this, rtl);
        clock.setBackgroundDrawable(null);
        clock.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                Apps.App app = apps.first(Art.Glyph.CLOCK);
                if (app != null) open(app);
            }
        });
        LinearLayout.LayoutParams top = row(25);
        top.setMargins(px(12), px(10), px(12), px(8));
        column.addView(clock, top);
        home = new Grid(this, COLUMNS, HOME_ROWS, rtl);
        home.setPadding(px(6), 0, px(6), 0);
        column.addView(home, row(56));
        dock = new Grid(this, COLUMNS, 1, rtl);
        dock.setBackgroundColor(Art.GLOSSY ? 0x99101C28 : 0x2EFFFFFF);
        column.addView(dock, row(19));
        return column;
    }

    private LinearLayout buildDrawer() {
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setBackgroundColor(Art.GLOSSY ? 0xE60B1520 : 0xD9141A33);
        column.setClickable(true); // touches must not reach the screen behind
        TextView title = new TextView(this);
        title.setText(R.string.apps);
        title.setTextColor(Color.WHITE);
        title.setTextSize(18);
        title.setGravity(rtl ? Gravity.RIGHT : Gravity.LEFT);
        title.setPadding(px(20), px(14), px(20), px(8));
        column.addView(title, new LinearLayout.LayoutParams(LayoutParams.FILL_PARENT, LayoutParams.WRAP_CONTENT));
        pager = new Pager(this, rtl);
        column.addView(pager, row(1));
        dots = new Dots(this);
        column.addView(dots, new LinearLayout.LayoutParams(LayoutParams.FILL_PARENT, px(28)));
        pager.listener = new Pager.Listener() {
            @Override public void onPage(int page) { dots.set(pager.getChildCount(), page); }
        };
        return column;
    }

    private int px(float dp) { return Math.round(dp * d); }

    private void showDrawer(boolean show) {
        if (show == (drawer.getVisibility() == View.VISIBLE)) return;
        if (show) pager.show(0, false);
        drawer.setVisibility(show ? View.VISIBLE : View.GONE);
        front.setVisibility(show ? View.INVISIBLE : View.VISIBLE);
        if (!show) home.requestFocus();
    }

    private void reload() {
        if (loading != null) loading.cancel(false);
        final Set<String> forget = new HashSet<String>(changed);
        loading = new AsyncTask<Void, Void, List<Apps.App>>() {
            @Override protected List<Apps.App> doInBackground(Void... none) { return apps.load(iconSize, forget); }

            @Override protected void onPostExecute(List<Apps.App> list) {
                changed.removeAll(forget);
                apps.all = list;
                if (added != null) apps.pinNew(added);
                added = null;
                fillViews();
            }
        }.execute();
    }

    private void fillViews() {
        home.removeAllViews();
        for (Apps.App app : apps.home()) home.addView(cell(app));

        dock.removeAllViews();
        List<View> slots = new ArrayList<View>();
        for (Apps.App app : apps.dock()) slots.add(cell(app));
        View all = cell(Art.icon(Art.Glyph.APPS, iconSize), getString(R.string.apps));
        all.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { showDrawer(true); }
        });
        slots.add(all);
        dock.columns = slots.size();
        for (View v : slots) dock.addView(v);

        int page = pager.page(), per = COLUMNS * DRAWER_ROWS;
        pager.removeAllViews();
        for (int i = 0; i < apps.all.size(); i += per) {
            Grid grid = new Grid(this, COLUMNS, DRAWER_ROWS, rtl);
            grid.setPadding(px(6), 0, px(6), 0);
            for (Apps.App app : apps.all.subList(i, Math.min(apps.all.size(), i + per))) grid.addView(cell(app));
            pager.addView(grid);
        }
        pager.show(page, false);
    }

    private View cell(final Apps.App app) {
        View v = cell(app.icon, app.label);
        v.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View view) { open(app); }
        });
        v.setOnLongClickListener(new View.OnLongClickListener() {
            @Override public boolean onLongClick(View view) {
                menu(app);
                return true;
            }
        });
        return v;
    }

    private View cell(Bitmap icon, String label) {
        TextView v = new TextView(this);
        BitmapDrawable image = new BitmapDrawable(getResources(), icon);
        image.setBounds(0, 0, iconSize, iconSize);
        v.setCompoundDrawables(null, image, null, null);
        v.setCompoundDrawablePadding(px(3));
        v.setText(label);
        v.setTextColor(Color.WHITE);
        v.setTextSize(12);
        v.setShadowLayer(2 * d, 0, d, 0xB3000000);
        v.setSingleLine(true);
        v.setEllipsize(TextUtils.TruncateAt.END);
        v.setGravity(Gravity.CENTER);
        v.setPadding(px(3), 0, px(3), 0);
        FrameLayout box = new FrameLayout(this);
        box.addView(v, new FrameLayout.LayoutParams(LayoutParams.FILL_PARENT, LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        box.setFocusable(true);
        box.setContentDescription(label);
        StateListDrawable press = new StateListDrawable();
        press.addState(new int[] {android.R.attr.state_pressed}, new ColorDrawable(0x40FFFFFF));
        press.addState(new int[] {android.R.attr.state_focused}, new ColorDrawable(0x33FFFFFF));
        press.addState(new int[] {}, new ColorDrawable(0));
        box.setBackgroundDrawable(press);
        return box;
    }

    private void open(Apps.App app) {
        try {
            startActivity(app.intent());
        } catch (RuntimeException e) { // removed or not allowed
            Toast.makeText(this, R.string.cannot_open, Toast.LENGTH_SHORT).show();
        }
    }

    private void menu(final Apps.App app) {
        final List<Apps.App> pinned = apps.home();
        final boolean isPinned = pinned.contains(app);
        List<String> items = new ArrayList<String>();
        items.add(getString(isPinned ? R.string.remove : R.string.add));
        items.add(getString(R.string.info));
        if (!app.system) items.add(getString(R.string.uninstall));
        new AlertDialog.Builder(this).setTitle(app.label).setItems(items.toArray(new String[0]), new DialogInterface.OnClickListener() {
            @Override public void onClick(DialogInterface dialog, int which) {
                Uri uri = Uri.fromParts("package", app.component.getPackageName(), null);
                if (which == 1) startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, uri));
                if (which == 2) startActivity(new Intent(Intent.ACTION_DELETE, uri));
                if (which != 0) return;
                if (isPinned) pinned.remove(app);
                else if (pinned.size() < Apps.HOME_MAX) pinned.add(app);
                else Toast.makeText(HomeActivity.this, R.string.full, Toast.LENGTH_SHORT).show();
                apps.savePinned(pinned);
                fillViews();
            }
        }).show();
    }

    /** Shows which page of the app list is open. */
    private class Dots extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private int count, at;

        Dots(Context context) { super(context); }

        void set(int count, int at) {
            this.count = count;
            this.at = at;
            invalidate();
        }

        @Override
        protected void onDraw(Canvas c) {
            if (count < 2) return;
            for (int i = 0; i < count; i++) {
                int slot = rtl ? count - 1 - i : i;
                paint.setColor(i == at ? 0xFFFFFFFF : 0x66FFFFFF);
                c.drawCircle(getWidth() / 2f + (slot - (count - 1) / 2f) * px(14), getHeight() / 2f, px(i == at ? 4 : 3), paint);
            }
        }
    }
}
