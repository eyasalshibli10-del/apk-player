package apkplayer.home;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Build;
import android.text.TextPaint;
import android.text.TextUtils;
import android.text.format.DateFormat;
import android.view.View;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** The panel with the time, the date and the weather. */
class ClockView extends View {
    private final TextPaint text = new TextPaint(Paint.ANTI_ALIAS_FLAG);
    private final Typeface thin = Build.VERSION.SDK_INT >= 16 ? Typeface.create("sans-serif-light", Typeface.NORMAL) : Typeface.DEFAULT;
    private final boolean rtl;
    private Weather weather;

    ClockView(Context context, boolean rtl) {
        super(context);
        this.rtl = rtl;
        setFocusable(true);
        update();
    }

    void update() {
        weather = Weather.load(getContext());
        String label = time() + ", " + date();
        if (weather != null) label += ", " + weather.city + (weather.fresh ? " " + weather.now + "°" : "");
        setContentDescription(label);
        invalidate();
    }

    private String time() {
        return new SimpleDateFormat(DateFormat.is24HourFormat(getContext()) ? "H:mm" : "h:mm", Locale.US).format(new Date());
    }

    private String date() {
        return new SimpleDateFormat(rtl ? "EEEE d MMMM" : "EEE, d MMMM", Locale.getDefault()).format(new Date());
    }

    /** Draws text no wider than `max`, shrinking it slightly before cutting it short. */
    private void write(Canvas c, String s, float x, float y, float size, float max, Paint.Align align, Typeface face, int color) {
        text.setTypeface(face);
        text.setTextSize(size);
        text.setTextAlign(align);
        text.setColor(color);
        float width = text.measureText(s);
        if (width > max) text.setTextSize(size * Math.max(0.75f, max / width));
        c.drawText(TextUtils.ellipsize(s, text, max, TextUtils.TruncateAt.END).toString(), x, y, text);
    }

    @Override
    protected void onDraw(Canvas c) {
        float w = getWidth(), h = getHeight(), d = getResources().getDisplayMetrics().density;
        RectF box = new RectF(d, d, w - d, h - d);
        Paint panel = new Paint(Paint.ANTI_ALIAS_FLAG);
        if (Art.GLOSSY) panel.setShader(new LinearGradient(0, 0, 0, h, 0x80101C28, 0xB3101C28, Shader.TileMode.CLAMP));
        else panel.setColor(0x33101830);
        float radius = (Art.GLOSSY ? 10 : 22) * d;
        c.drawRoundRect(box, radius, radius, panel);
        if (Art.GLOSSY) {
            panel.setShader(null);
            panel.setStyle(Paint.Style.STROKE);
            panel.setStrokeWidth(d);
            panel.setColor(0x40FFFFFF);
            c.drawRoundRect(box, radius, radius, panel);
        }
        float pad = 16 * d, split = w * 0.56f;
        // In Arabic the time sits on the right and the weather on the left.
        float start = rtl ? w - pad : pad;
        Paint.Align near = rtl ? Paint.Align.RIGHT : Paint.Align.LEFT, far = rtl ? Paint.Align.LEFT : Paint.Align.RIGHT;
        // The time is never cut short, so its size follows the room there is.
        text.setTypeface(thin);
        text.setTextSize(100);
        write(c, time(), start, h * 0.6f, Math.min(h * 0.52f, 100 * (split - pad * 1.5f) / text.measureText("00:00")), split, near, thin, 0xFFFFFFFF);
        write(c, date(), start, h * 0.84f, h * 0.145f, split - pad, near, Typeface.DEFAULT, 0xE6FFFFFF);

        float end = rtl ? pad : w - pad, room = w - split - pad;
        if (weather == null || !weather.fresh) {
            float icon = h * 0.4f;
            c.save();
            c.translate(rtl ? end : end - icon, h * 0.12f);
            Art.sky(c, Weather.Sky.PARTLY, true, icon);
            c.restore();
            if (weather != null) {
                write(c, weather.city, end, h * 0.84f, h * 0.13f, room, far, Typeface.DEFAULT, 0xE6FFFFFF);
                return;
            }
            String[] words = getResources().getString(R.string.no_city).split(" ");
            // Three short lines, so the hint stays readable on small screens.
            StringBuilder[] lines = {new StringBuilder(), new StringBuilder(), new StringBuilder()};
            for (int i = 0; i < words.length; i++) lines[i * 3 / words.length].append(words[i]).append(' ');
            for (int i = 0; i < 3; i++) write(c, lines[i].toString().trim(), end, h * (0.64f + i * 0.125f), h * 0.105f, room, far, Typeface.DEFAULT, 0xE6FFFFFF);
            return;
        }
        float icon = Math.min(h * 0.46f, room * 0.5f);
        c.save();
        c.translate(rtl ? end + room - icon : end - room, h * 0.34f - icon / 2);
        Art.sky(c, weather.sky, weather.day, icon);
        c.restore();
        write(c, weather.now + "°", end, h * 0.45f, h * 0.3f, room - icon, far, thin, 0xFFFFFFFF);
        write(c, "↑ " + weather.high + "°  ↓ " + weather.low + "°", end, h * 0.66f, h * 0.12f, room, far, Typeface.DEFAULT, 0xCCFFFFFF);
        write(c, weather.city, end, h * 0.84f, h * 0.145f, room, far, Typeface.DEFAULT, 0xE6FFFFFF);
    }
}
