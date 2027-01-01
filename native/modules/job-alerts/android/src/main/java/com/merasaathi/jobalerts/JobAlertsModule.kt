package com.merasaathi.jobalerts

import android.content.Context
import android.content.Intent
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Alerts for new requests, and the ring while the app is open. Used by src/lib/alerts.js. */
class JobAlertsModule : Module() {
  private var player: MediaPlayer? = null
  private val context: Context get() = requireNotNull(appContext.reactContext) { "The app is closing" }

  private fun quiet() {
    player?.release()
    player = null
  }

  override fun definition() = ModuleDefinition {
    Name("JobAlerts")
    Events("request")

    OnCreate {
      app = this@JobAlertsModule
      AlertService.channels(context)
    }
    OnDestroy {
      if (app === this@JobAlertsModule) app = null
      inFront = false
      quiet()
    }
    OnActivityEntersForeground { inFront = true }
    OnActivityEntersBackground { inFront = false }

    // on, off (not allowed, or not asked yet), or unavailable: no Firebase project (res/values/firebase.xml)
    Function("state") {
      when {
        FirebaseApp.getApps(context).isEmpty() -> "unavailable"
        NotificationManagerCompat.from(context).areNotificationsEnabled() -> "on"
        else -> "off"
      }
    }

    AsyncFunction("token") { promise: Promise ->
      FirebaseMessaging.getInstance().token.addOnCompleteListener { t ->
        if (t.isSuccessful) promise.resolve(t.result)
        else promise.reject("ERR_TOKEN", "This phone can't get alerts right now. Please try again.", t.exception)
      }
    }

    Function("clear") { tag: String ->
      AlertService.clear(context, tag)
    }

    Function("settings") {
      val i = if (Build.VERSION.SDK_INT >= 26) Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
      else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
      context.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    Function("ring") {
      quiet()
      player = MediaPlayer().apply {
        setAudioAttributes(AlertService.ringing())
        setDataSource(context, AlertService.sound(context))
        setOnPreparedListener { it.start() }
        prepareAsync()
      }
    }

    Function("quiet") {
      quiet()
    }
  }

  companion object {
    @Volatile var inFront = false
    @Volatile private var app: JobAlertsModule? = null

    /** The app is open in front of them: it shows the request and rings itself. */
    fun tellApp() {
      app?.sendEvent("request", emptyMap<String, Any>())
    }
  }
}
