package apkplayer.home;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Stores the weather sent by the PC app. */
public class WeatherReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String hex = intent.getStringExtra("data");
        if (hex == null) return;
        Weather.save(context, hex);
        if (HomeActivity.current != null) HomeActivity.current.refreshWeather();
    }
}
