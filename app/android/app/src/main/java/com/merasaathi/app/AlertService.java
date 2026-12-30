package com.merasaathi.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * A new request arrives while the app is closed: the phone rings for half a minute (res/raw/job_ring.ogg), or until it is
 * tapped or someone else takes the job. Sent by services/common/push.py.
 */
public class AlertService extends FirebaseMessagingService {
    private static final String RING = "requests_ring", QUIET = "requests_quiet";   // a channel's sound can't change later: a new sound needs a new name
    private static final long[] BUZZ = { 0, 500, 200, 500, 200, 500, 700, 500, 200, 500, 200, 500, 700, 500, 200, 500, 200, 500 };

    @Override
    public void onMessageReceived(RemoteMessage m) {
        Map<String, String> d = m.getData();
        String tag = d.get("tag");
        if (tag == null) return;
        if ("true".equals(d.get("over"))) clear(this, tag);
        else if (MainActivity.inFront && !"test".equals(tag)) JobAlerts.tellPage();
        else show(this, tag, d.get("title"), d.get("body"), "true".equals(d.get("ring")));
    }

    private static Uri sound(Context c) {
        return Uri.parse("android.resource://" + c.getPackageName() + "/" + R.raw.job_ring);
    }

    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager all = c.getSystemService(NotificationManager.class);
        NotificationChannel ring = new NotificationChannel(RING, c.getString(R.string.channel_ring), NotificationManager.IMPORTANCE_HIGH);
        ring.setSound(sound(c), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        ring.enableVibration(true);
        ring.setVibrationPattern(BUZZ);
        ring.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        all.createNotificationChannel(ring);
        all.createNotificationChannel(new NotificationChannel(QUIET, c.getString(R.string.channel_quiet), NotificationManager.IMPORTANCE_LOW));
    }

    static void show(Context c, String tag, String title, String body, boolean ring) {
        channels(c);
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, ring ? RING : QUIET)
            .setSmallIcon(R.drawable.ic_job)
            .setColor(0xFF0B57D0)
            .setContentTitle(title)
            .setContentText(body == null ? "" : body.replace('\n', ' '))
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(PendingIntent.getActivity(c, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(ring ? NotificationCompat.PRIORITY_MAX : NotificationCompat.PRIORITY_LOW);
        if (ring) b.setSound(sound(c)).setVibrate(BUZZ);   // Android 7, which has no channels
        try {
            NotificationManagerCompat.from(c).cancel(tag, 1);   // the quiet one of the night makes room for the one that rings
            NotificationManagerCompat.from(c).notify(tag, 1, b.build());
        } catch (SecurityException e) {
            // notifications were switched off in the phone's settings
        }
    }

    static void clear(Context c, String tag) {
        NotificationManagerCompat.from(c).cancel(tag, 1);
    }
}
