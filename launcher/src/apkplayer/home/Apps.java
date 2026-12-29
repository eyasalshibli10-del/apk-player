package apkplayer.home;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import java.text.Collator;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** The installed apps, and which of them sit on the home screen. */
class Apps {
    static final int HOME_MAX = 12;

    static class App {
        ComponentName component;
        String label;
        Bitmap icon;
        Art.Glyph glyph;
        boolean system;

        String key() { return component.flattenToString(); }

        Intent intent() {
            return new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setComponent(component)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        }
    }

    List<App> all = new ArrayList<App>();
    private final Context context;
    private final Map<String, App> cache = new HashMap<String, App>();

    Apps(Context context) { this.context = context.getApplicationContext(); }

    /** Reads the app list. Slow, so it runs off the main thread; `forget` drops cached icons of updated packages. */
    synchronized List<App> load(int iconSize, Set<String> forget) {
        PackageManager pm = context.getPackageManager();
        List<App> out = new ArrayList<App>();
        Set<Art.Glyph> used = new HashSet<Art.Glyph>();
        for (ResolveInfo info : pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) {
            ComponentName name = new ComponentName(info.activityInfo.packageName, info.activityInfo.name);
            App app = cache.get(name.flattenToString());
            if (app == null || forget.contains(name.getPackageName())) {
                app = new App();
                app.component = name;
                app.label = String.valueOf(info.loadLabel(pm)).trim();
                app.system = (info.activityInfo.applicationInfo.flags & ApplicationInfo.FLAG_SYSTEM) != 0;
                app.glyph = app.system ? glyph(name.getPackageName(), name.getClassName()) : null;
                try {
                    app.icon = app.glyph != null ? Art.icon(app.glyph, iconSize) : Art.icon(info.loadIcon(pm), iconSize);
                } catch (RuntimeException e) {
                    app.icon = Art.icon(Art.Glyph.APPS, iconSize); // a broken icon must not hide the app
                }
                cache.put(app.key(), app);
            }
            out.add(app);
        }
        final Collator order = Collator.getInstance();
        Collections.sort(out, new Comparator<App>() {
            @Override public int compare(App a, App b) { return order.compare(a.label, b.label); }
        });
        return out;
    }

    /** Only the basic apps of plain Android get our drawings; every other app keeps its own icon. */
    static Art.Glyph glyph(String pkg, String activity) {
        String cls = activity.substring(activity.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.US);
        if (pkg.equals("com.android.contacts") || pkg.equals("com.android.htccontacts")) return cls.contains("dial") && !cls.contains("contactsentry") ? Art.Glyph.PHONE : Art.Glyph.CONTACTS;
        if (pkg.matches("com\\.(google\\.)?android\\.(dialer|phone)")) return Art.Glyph.PHONE;
        if (pkg.equals("com.google.android.contacts")) return Art.Glyph.CONTACTS;
        if (pkg.matches("com\\.android\\.(mms|messaging)") || pkg.equals("com.google.android.apps.messaging")) return Art.Glyph.MESSAGES;
        if (pkg.equals("com.android.browser")) return Art.Glyph.BROWSER;
        if (pkg.startsWith("com.android.gallery") && cls.contains("camera") && !cls.contains("gallery")) return Art.Glyph.CAMERA;
        if (pkg.matches("com\\.android\\.camera2?")) return cls.contains("gallery") ? Art.Glyph.GALLERY : Art.Glyph.CAMERA;
        if (pkg.matches("com\\.android\\.gallery(3d)?")) return Art.Glyph.GALLERY;
        if (pkg.equals("com.android.settings")) return Art.Glyph.SETTINGS;
        if (pkg.matches("com\\.(google\\.)?android\\.deskclock")) return Art.Glyph.CLOCK;
        if (pkg.matches("com\\.(google\\.)?android\\.calendar")) return Art.Glyph.CALENDAR;
        if (pkg.matches("com\\.(google\\.)?android\\.calculator2?")) return Art.Glyph.CALCULATOR;
        if (pkg.equals("com.android.music")) return Art.Glyph.MUSIC;
        if (pkg.equals("com.android.email")) return Art.Glyph.EMAIL;
        if (pkg.matches("com\\.android\\.(providers\\.downloads\\.ui|documentsui)")) return Art.Glyph.FILES;
        if (pkg.equals("com.android.quicksearchbox")) return Art.Glyph.SEARCH;
        return null;
    }

    App first(Art.Glyph... glyphs) {
        for (Art.Glyph g : glyphs) for (App a : all) if (a.glyph == g) return a;
        return null;
    }

    App first(String pkg) {
        for (App a : all) if (a.component.getPackageName().equals(pkg)) return a;
        return null;
    }

    List<App> dock() {
        List<App> out = new ArrayList<App>();
        App browser = first(Art.Glyph.BROWSER);
        for (App a : new App[] {first(Art.Glyph.PHONE), first(Art.Glyph.CONTACTS), first(Art.Glyph.MESSAGES), browser != null ? browser : first("com.android.chrome")}) {
            if (a != null && !out.contains(a)) out.add(a);
        }
        return out;
    }

    private SharedPreferences prefs() { return context.getSharedPreferences("home", Context.MODE_PRIVATE); }

    List<App> home() {
        String saved = prefs().getString("pinned", null);
        List<App> out = new ArrayList<App>();
        if (saved == null) {
            for (Art.Glyph g : new Art.Glyph[] {Art.Glyph.CAMERA, Art.Glyph.GALLERY, Art.Glyph.CLOCK, Art.Glyph.SETTINGS, Art.Glyph.CALENDAR, Art.Glyph.CALCULATOR, Art.Glyph.MUSIC, Art.Glyph.FILES}) {
                App a = first(g);
                if (a != null) out.add(a);
            }
            return out;
        }
        for (String key : Arrays.asList(saved.split("\n"))) for (App a : all) if (a.key().equals(key)) out.add(a);
        return out;
    }

    void savePinned(List<App> apps) {
        StringBuilder s = new StringBuilder();
        for (App a : apps) s.append(a.key()).append('\n');
        prefs().edit().putString("pinned", s.toString()).commit();
    }

    /** A newly installed app goes to the home screen while there is room. */
    void pinNew(String pkg) {
        App app = first(pkg);
        List<App> home = home();
        if (app == null || app.system || home.contains(app) || home.size() >= HOME_MAX) return;
        home.add(app);
        savePinned(home);
    }
}
