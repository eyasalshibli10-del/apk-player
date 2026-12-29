package apkplayer.home;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.drawable.Drawable;
import android.os.Build;

/** All of the artwork, drawn in code. Shapes use a 100 x 100 grid scaled to the size asked for. */
final class Art {
    /** Older devices get shaded, glossy tiles; Android 5 and later get flat ones. */
    static final boolean GLOSSY = Build.VERSION.SDK_INT < 21;

    enum Glyph {
        PHONE(0xFF2FB56A), CONTACTS(0xFFF08A24), MESSAGES(0xFFF2B51D), BROWSER(0xFF2C86DB), CAMERA(0xFF5B6B7C), GALLERY(0xFFE2574C),
        SETTINGS(0xFF6D7F92), CLOCK(0xFF3A4A9F), CALENDAR(0xFF1FA39A), CALCULATOR(0xFF3E9E57), MUSIC(0xFF9A4FC4), EMAIL(0xFFD9483B),
        FILES(0xFFCB8A3C), SEARCH(0xFF3C8D9E), APPS(0xFF2B3A4A);

        final int color;

        Glyph(int color) { this.color = color; }
    }

    private Art() { }

    static int mix(int a, int b, float t) {
        int out = 0;
        for (int s = 0; s <= 24; s += 8) out |= (int) (((a >>> s) & 255) * (1 - t) + ((b >>> s) & 255) * t) << s;
        return out;
    }

    private static Paint fill(int color) {
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        p.setColor(color);
        return p;
    }

    private static Paint line(int color, float width) {
        Paint p = fill(color);
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(width);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setStrokeJoin(Paint.Join.ROUND);
        return p;
    }

    static Bitmap icon(Glyph glyph, int size) {
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        c.scale(size / 100f, size / 100f);
        Path tile = tile(c, glyph.color);
        glyph(c, glyph);
        shine(c, tile);
        return out;
    }

    /** An installed app keeps its own icon, set on a light tile so it sits well with the rest. */
    static Bitmap icon(Drawable own, int size) {
        Bitmap out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        c.save();
        c.scale(size / 100f, size / 100f);
        tile(c, 0xFFEFF2F4);
        c.restore();
        int inset = Math.round(size * 0.2f);
        android.graphics.Rect old = own.copyBounds();
        own.setBounds(inset, inset, size - inset, size - inset);
        own.draw(c);
        own.setBounds(old);
        return out;
    }

    private static Path tile(Canvas c, int color) {
        RectF r = new RectF(6, 5, 94, 93);
        float radius = GLOSSY ? 18 : 27;
        Path path = new Path();
        path.addRoundRect(r, radius, radius, Path.Direction.CW);
        RectF shadow = new RectF(r);
        shadow.offset(0, 3);
        c.drawRoundRect(shadow, radius, radius, fill(0x40000000));
        Paint p = fill(color);
        p.setShader(new LinearGradient(0, r.top, 0, r.bottom, mix(color, 0xFFFFFFFF, GLOSSY ? 0.28f : 0.1f), mix(color, 0xFF000000, GLOSSY ? 0.22f : 0.06f), Shader.TileMode.CLAMP));
        c.drawPath(path, p);
        return path;
    }

    private static void shine(Canvas c, Path tile) {
        if (!GLOSSY) return;
        Paint edge = line(0x59FFFFFF, 1.6f);
        c.drawPath(tile, edge);
        // A curved highlight whose shape stays inside the tile.
        Path top = new Path();
        top.moveTo(8, 24);
        top.quadTo(8, 7, 24, 7);
        top.lineTo(76, 7);
        top.quadTo(92, 7, 92, 24);
        top.lineTo(92, 38);
        top.quadTo(50, 54, 8, 44);
        top.close();
        Paint p = fill(0xFFFFFFFF);
        p.setShader(new LinearGradient(0, 7, 0, 50, 0x66FFFFFF, 0x12FFFFFF, Shader.TileMode.CLAMP));
        c.drawPath(top, p);
    }

    static void glyph(Canvas c, Glyph g) {
        Paint w = fill(0xFFFFFFFF);
        Paint back = fill(g.color);
        Path p = new Path();
        switch (g) {
            case PHONE:
                c.save();
                c.rotate(-45, 50, 49);
                p.addArc(new RectF(24, 40, 76, 80), 180, 180);
                c.drawPath(p, line(0xFFFFFFFF, 10));
                c.drawRoundRect(new RectF(17, 52, 35, 67), 5, 5, w);
                c.drawRoundRect(new RectF(65, 52, 83, 67), 5, 5, w);
                c.restore();
                break;
            case CONTACTS:
                c.drawCircle(50, 37, 13, w);
                p.addArc(new RectF(25, 54, 75, 98), 180, 180);
                p.close();
                c.drawPath(p, w);
                break;
            case MESSAGES:
                c.drawRoundRect(new RectF(23, 27, 77, 64), 11, 11, w);
                p.moveTo(34, 60);
                p.lineTo(32, 77);
                p.lineTo(52, 62);
                p.close();
                c.drawPath(p, w);
                for (int i = 0; i < 3; i++) c.drawCircle(37 + i * 13, 45.5f, 3.6f, back);
                break;
            case BROWSER: {
                Paint l = line(0xFFFFFFFF, 4.5f);
                c.drawCircle(50, 49, 25, l);
                c.drawOval(new RectF(39, 24, 61, 74), l);
                c.drawLine(25, 49, 75, 49, l);
                c.drawLine(29, 36, 71, 36, l);
                c.drawLine(29, 62, 71, 62, l);
                break;
            }
            case CAMERA:
                c.drawRoundRect(new RectF(21, 34, 79, 71), 7, 7, w);
                c.drawRoundRect(new RectF(38, 27, 62, 42), 5, 5, w);
                c.drawCircle(50, 52, 13.5f, back);
                c.drawCircle(50, 52, 8, w);
                c.drawCircle(71, 42, 2.8f, back);
                break;
            case GALLERY:
                c.drawRoundRect(new RectF(22, 28, 78, 71), 6, 6, w);
                c.drawCircle(37, 41, 5.5f, back);
                p.moveTo(27, 66);
                p.lineTo(43, 51);
                p.lineTo(51, 58);
                p.lineTo(62, 44);
                p.lineTo(73, 57);
                p.lineTo(73, 66);
                p.close();
                c.drawPath(p, back);
                break;
            case SETTINGS:
                for (int i = 0; i < 8; i++) {
                    c.save();
                    c.rotate(i * 45, 50, 49);
                    c.drawRoundRect(new RectF(44.5f, 22, 55.5f, 36), 2.5f, 2.5f, w);
                    c.restore();
                }
                c.drawCircle(50, 49, 15.5f, line(0xFFFFFFFF, 10));
                break;
            case CLOCK:
                c.drawCircle(50, 49, 27, w);
                c.drawLine(50, 49, 50, 32, line(g.color, 5));
                c.drawLine(50, 49, 62, 56, line(g.color, 5));
                break;
            case CALENDAR:
                c.drawRoundRect(new RectF(24, 28, 76, 74), 7, 7, w);
                c.drawRect(24, 38, 76, 42, back);
                c.drawLine(37, 24, 37, 33, line(0xFFFFFFFF, 6));
                c.drawLine(63, 24, 63, 33, line(0xFFFFFFFF, 6));
                for (int i = 0; i < 6; i++) c.drawRect(32 + (i % 3) * 14, 48 + (i / 3) * 12, 40 + (i % 3) * 14, 56 + (i / 3) * 12, back);
                break;
            case CALCULATOR: {
                Paint l = line(0xFFFFFFFF, 6);
                c.drawLine(28, 37, 44, 37, l);
                c.drawLine(36, 29, 36, 45, l);
                c.drawLine(56, 37, 72, 37, l);
                c.drawLine(30, 56, 42, 68, l);
                c.drawLine(42, 56, 30, 68, l);
                c.drawLine(56, 58, 72, 58, l);
                c.drawLine(56, 67, 72, 67, l);
                break;
            }
            case MUSIC:
                c.drawCircle(37, 66, 8.5f, w);
                c.drawCircle(65, 60, 8.5f, w);
                c.drawLine(43, 65, 43, 33, line(0xFFFFFFFF, 5));
                c.drawLine(71, 59, 71, 27, line(0xFFFFFFFF, 5));
                c.drawLine(43, 34, 71, 28, line(0xFFFFFFFF, 9));
                break;
            case EMAIL:
                c.drawRoundRect(new RectF(21, 31, 79, 69), 6, 6, w);
                p.moveTo(25, 36);
                p.lineTo(50, 55);
                p.lineTo(75, 36);
                c.drawPath(p, line(g.color, 4.5f));
                break;
            case FILES:
                p.moveTo(22, 71);
                p.lineTo(22, 30);
                p.lineTo(43, 30);
                p.lineTo(49, 37);
                p.lineTo(78, 37);
                p.lineTo(78, 71);
                p.close();
                c.drawPath(p, w);
                c.drawPath(p, line(0xFFFFFFFF, 4));
                c.drawLine(26, 46, 74, 46, line(g.color, 3.5f));
                break;
            case SEARCH:
                c.drawCircle(45, 44, 17, line(0xFFFFFFFF, 7));
                c.drawLine(58, 57, 73, 72, line(0xFFFFFFFF, 9));
                break;
            case APPS:
                for (int i = 0; i < 9; i++) {
                    float x = 27 + (i % 3) * 17.5f, y = 26 + (i / 3) * 17.5f;
                    c.drawRoundRect(new RectF(x, y, x + 11, y + 11), 3, 3, w);
                }
                break;
        }
    }

    /** Dunes under an evening sky, or a brighter morning one on the older devices. */
    static Bitmap wallpaper(int w, int h) {
        Bitmap out = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(out);
        int[] sky = GLOSSY ? new int[] {0xFF0B4A6F, 0xFF2A8BA8, 0xFFF3D9A4} : new int[] {0xFF1B2A5C, 0xFF6A4C93, 0xFFF29E6D};
        int[] dunes = GLOSSY ? new int[] {0xFFDDA765, 0xFFC4824A, 0xFF8F5636, 0xFF4E3029} : new int[] {0xFFB5627A, 0xFF7F4574, 0xFF4D3263, 0xFF241F45};
        Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.DITHER_FLAG);
        p.setShader(new LinearGradient(0, 0, 0, h * 0.68f, sky, new float[] {0, 0.52f, 1}, Shader.TileMode.CLAMP));
        c.drawRect(0, 0, w, h, p);
        float sunX = w * 0.68f, sunY = h * 0.6f;
        p.setShader(new RadialGradient(sunX, sunY, w * 0.55f, 0x99FFF3D0, 0x00FFF3D0, Shader.TileMode.CLAMP));
        c.drawCircle(sunX, sunY, w * 0.55f, p);
        c.drawCircle(sunX, sunY, w * 0.085f, fill(0xFFFFF6DE));
        for (int i = 0; i < dunes.length; i++) {
            float top = h * (0.6f + i * 0.085f);
            Path d = new Path();
            d.moveTo(0, h);
            for (int x = 0; x <= 40; x++) {
                double t = x / 40.0 * Math.PI * 2;
                d.lineTo(w * x / 40f, (float) (top + h * 0.028 * Math.sin(t * (0.6 + i * 0.13) + i * 2.1) + h * 0.011 * Math.sin(t * 1.7 + i)));
            }
            d.lineTo(w, h);
            d.close();
            Paint dune = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.DITHER_FLAG);
            dune.setShader(new LinearGradient(0, top - h * 0.03f, 0, top + h * 0.17f, dunes[i], mix(dunes[i], 0xFF000000, 0.35f), Shader.TileMode.CLAMP));
            c.drawPath(d, dune);
        }
        return out;
    }

    /** Weather symbol inside a box of the given size. */
    static void sky(Canvas c, Weather.Sky sky, boolean day, float size) {
        c.save();
        c.scale(size / 100f, size / 100f);
        boolean clear = sky == Weather.Sky.CLEAR;
        if (clear || sky == Weather.Sky.PARTLY) {
            float x = clear ? 50 : 62, y = clear ? 50 : 36, r = clear ? 23 : 17;
            if (day) {
                Paint sun = fill(0xFFFFC93C);
                c.drawCircle(x, y, r, sun);
                Paint ray = line(0xFFFFC93C, 5);
                for (int i = 0; i < 8; i++) {
                    double a = i * Math.PI / 4;
                    c.drawLine(x + (float) Math.cos(a) * r * 1.4f, y + (float) Math.sin(a) * r * 1.4f, x + (float) Math.cos(a) * r * 1.75f, y + (float) Math.sin(a) * r * 1.75f, ray);
                }
            } else {
                Path moon = new Path();
                moon.addArc(new RectF(x - r, y - r, x + r, y + r), 40, 260);
                moon.quadTo(x - r * 0.35f, y + r * 0.1f, x + r * (float) Math.cos(Math.toRadians(40)), y + r * (float) Math.sin(Math.toRadians(40)));
                c.drawPath(moon, fill(0xFFF4E9C1));
            }
        }
        if (!clear) {
            boolean dark = sky == Weather.Sky.STORM || sky == Weather.Sky.RAIN;
            Paint cloud = fill(dark ? 0xFFC9D3DC : 0xFFF4F7F9);
            c.drawCircle(34, 56, 14, cloud);
            c.drawCircle(52, 47, 19, cloud);
            c.drawCircle(70, 57, 13, cloud);
            c.drawRoundRect(new RectF(20, 53, 83, 70), 8.5f, 8.5f, cloud);
        }
        if (sky == Weather.Sky.RAIN) {
            for (int i = 0; i < 3; i++) c.drawLine(36 + i * 15, 77, 31 + i * 15, 90, line(0xFF5BB8F5, 5));
        } else if (sky == Weather.Sky.SNOW) {
            for (int i = 0; i < 3; i++) c.drawCircle(35 + i * 15, 80 + (i % 2) * 8, 4, fill(0xFFFFFFFF));
        } else if (sky == Weather.Sky.FOG) {
            c.drawLine(26, 79, 76, 79, line(0xFFDDE4EA, 4.5f));
            c.drawLine(33, 89, 69, 89, line(0xFFDDE4EA, 4.5f));
        } else if (sky == Weather.Sky.STORM) {
            Path bolt = new Path();
            bolt.moveTo(54, 66);
            bolt.lineTo(42, 82);
            bolt.lineTo(51, 82);
            bolt.lineTo(46, 96);
            bolt.lineTo(62, 77);
            bolt.lineTo(53, 77);
            bolt.close();
            c.drawPath(bolt, fill(0xFFFFC93C));
        }
        c.restore();
    }
}
