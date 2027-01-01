package com.merasaathi.jobalerts

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * A new request arrives while the app is closed: the phone rings for half a minute (res/raw/job_ring.ogg), or until it is
 * tapped or someone else takes the job. Sent by services/common/push.py. The same as in the app before this one (app/android).
 */
class AlertService : FirebaseMessagingService() {
  override fun onMessageReceived(message: RemoteMessage) {
    val d = message.data
    val tag = d["tag"] ?: return
    when {
      d["over"] == "true" -> { clear(this, tag); JobAlertsModule.tellApp() }
      JobAlertsModule.inFront && tag != "test" -> JobAlertsModule.tellApp()
      else -> show(this, tag, d["title"], d["body"], d["ring"] == "true")
    }
  }

  companion object {
    private const val RING = "requests_ring"   // a channel's sound can't change later: a new sound needs a new name
    private const val QUIET = "requests_quiet"
    private val BUZZ = longArrayOf(0, 500, 200, 500, 200, 500, 700, 500, 200, 500, 200, 500, 700, 500, 200, 500, 200, 500)

    fun sound(c: Context): Uri = Uri.parse("android.resource://${c.packageName}/${R.raw.job_ring}")

    fun ringing(): AudioAttributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()

    fun channels(c: Context) {
      if (Build.VERSION.SDK_INT < 26) return
      val all = c.getSystemService(NotificationManager::class.java)
      val ring = NotificationChannel(RING, c.getString(R.string.channel_ring), NotificationManager.IMPORTANCE_HIGH)
      ring.setSound(sound(c), ringing())
      ring.enableVibration(true)
      ring.vibrationPattern = BUZZ
      ring.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      all.createNotificationChannel(ring)
      all.createNotificationChannel(NotificationChannel(QUIET, c.getString(R.string.channel_quiet), NotificationManager.IMPORTANCE_LOW))
    }

    fun show(c: Context, tag: String, title: String?, body: String?, ring: Boolean) {
      channels(c)
      val b = NotificationCompat.Builder(c, if (ring) RING else QUIET)
        .setSmallIcon(R.drawable.ic_job)
        .setColor(0xFF0B57D0.toInt())
        .setContentTitle(title)
        .setContentText((body ?: "").replace('\n', ' '))
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setAutoCancel(true)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setPriority(if (ring) NotificationCompat.PRIORITY_MAX else NotificationCompat.PRIORITY_LOW)
      c.packageManager.getLaunchIntentForPackage(c.packageName)?.let {
        it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        b.setContentIntent(PendingIntent.getActivity(c, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
      }
      if (ring) b.setSound(sound(c)).setVibrate(BUZZ)   // Android 7, which has no channels
      try {
        val all = NotificationManagerCompat.from(c)
        all.cancel(tag, 1)   // the quiet one of the night makes room for the one that rings
        all.notify(tag, 1, b.build())
      } catch (e: SecurityException) {
        // notifications were switched off in the phone's settings
      }
    }

    fun clear(c: Context, tag: String) = NotificationManagerCompat.from(c).cancel(tag, 1)
  }
}
