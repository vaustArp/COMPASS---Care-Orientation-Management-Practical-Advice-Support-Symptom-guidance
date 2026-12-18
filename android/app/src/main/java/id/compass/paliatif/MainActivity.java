package id.compass.paliatif;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String COMPASS_ALARM_CHANNEL_ID = "compass_med_alarm_ring_v2";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(CompassSpeechPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        applySafeSystemBarInsets();
        ensureCompassAlarmChannel();
    }

    /**
     * Prevents Android 15+ edge-to-edge WebView content from drawing underneath
     * the system status bar (clock/battery) and bottom navigation bar.
     */
    private void applySafeSystemBarInsets() {
        View rootView = findViewById(android.R.id.content);
        if (rootView == null) {
            return;
        }
        ViewCompat.setOnApplyWindowInsetsListener(rootView, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }

    /**
     * Creates a dedicated Android NotificationChannel routed through AudioAttributes.USAGE_ALARM
     * with a bundled 10-second melodic alarm ringtone (res/raw/compass_alarm_ring.wav) and strong
     * repeating vibration so medication alarms sound like a real phone alarm on locked screens.
     */
    private void ensureCompassAlarmChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) {
            return;
        }

        // Remove legacy silent/default v1 channel if present
        if (nm.getNotificationChannel("compass_med_alarm") != null) {
            nm.deleteNotificationChannel("compass_med_alarm");
        }

        NotificationChannel existing = nm.getNotificationChannel(COMPASS_ALARM_CHANNEL_ID);
        if (existing != null) {
            return;
        }

        Uri alarmSoundUri = new Uri.Builder()
            .scheme(ContentResolver.SCHEME_ANDROID_RESOURCE)
            .authority(getPackageName())
            .appendPath("raw")
            .appendPath("compass_alarm_ring")
            .build();

        AudioAttributes alarmAudioAttrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();

        NotificationChannel channel = new NotificationChannel(
            COMPASS_ALARM_CHANNEL_ID,
            "Alarm Obat COMPASS (Dering Alarm)",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Pengingat jadwal minum obat berbunyi keras di layar terkunci");
        channel.setSound(alarmSoundUri, alarmAudioAttrs);
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[] { 0, 600, 250, 600, 250, 800, 300, 600 });
        channel.enableLights(true);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setBypassDnd(true);

        nm.createNotificationChannel(channel);
    }
}
