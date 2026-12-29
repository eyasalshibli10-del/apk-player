package apkplayer.home;

import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;

/** The last weather received. Null when no city is chosen, or when it is too old to show. */
class Weather {
    private static final long MAX_AGE = 6 * 60 * 60 * 1000L;

    enum Sky { CLEAR, PARTLY, CLOUDY, FOG, RAIN, SNOW, STORM }

    String city;
    boolean day;
    boolean fresh;
    int now, high, low;
    Sky sky;

    static void save(Context context, String hex) {
        SharedPreferences.Editor edit = prefs(context).edit();
        try {
            byte[] bytes = new byte[hex.length() / 2];
            for (int i = 0; i < bytes.length; i++) bytes[i] = (byte) Integer.parseInt(hex.substring(2 * i, 2 * i + 2), 16);
            String json = new String(bytes, "UTF-8");
            new JSONObject(json);
            edit.putString("weather", json).putLong("received", System.currentTimeMillis());
        } catch (Exception e) {
            return; // not something the PC app sent
        }
        edit.commit();
    }

    static Weather load(Context context) {
        String json = prefs(context).getString("weather", null);
        if (json == null) return null;
        try {
            JSONObject o = new JSONObject(json);
            if (o.optString("city").length() == 0) return null;
            Weather w = new Weather();
            w.city = o.getString("city");
            long age = System.currentTimeMillis() - prefs(context).getLong("received", 0);
            w.fresh = o.has("now") && age >= 0 && age < MAX_AGE;
            if (w.fresh) {
                w.now = o.getInt("now");
                w.high = o.getInt("high");
                w.low = o.getInt("low");
                w.day = o.getBoolean("day");
                w.sky = sky(o.getInt("code"));
            }
            return w;
        } catch (Exception e) {
            return null;
        }
    }

    /** WMO weather codes. */
    static Sky sky(int code) {
        if (code <= 0) return Sky.CLEAR;
        if (code <= 2) return Sky.PARTLY;
        if (code == 3) return Sky.CLOUDY;
        if (code <= 48) return Sky.FOG;
        if (code >= 95) return Sky.STORM;
        if ((code >= 71 && code <= 77) || code == 85 || code == 86) return Sky.SNOW;
        return Sky.RAIN;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences("home", Context.MODE_PRIVATE);
    }
}
