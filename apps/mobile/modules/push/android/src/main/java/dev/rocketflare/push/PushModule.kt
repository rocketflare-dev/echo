package dev.rocketflare.push

import android.content.Intent
import android.provider.Settings
import android.util.Base64
import com.google.android.gms.tasks.Tasks
import com.google.firebase.messaging.FirebaseMessaging
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.TimeUnit

/**
 * The app's side of its notifications: on, off, and which one was tapped. No Expo package does it: expo-notifications
 * (58.1.12) shows only what Google can read, unless the app is open.
 */
class PushModule : Module() {
  private val context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("Push")
    Events("onOpened")

    Function("state") {
      val kept = Kept(context)
      mapOf("on" to kept.on, "allowed" to Shown(context).allowed(), "token" to kept.token)
    }

    /** Makes the keys, or finds them, and asks Google for this phone's token. */
    AsyncFunction("register") {
      val kept = Kept(context)
      Shown(context).prepare()
      val token = Tasks.await(FirebaseMessaging.getInstance().token, 20, TimeUnit.SECONDS)
      val keys = kept.keysOrNew()
      kept.keepToken(token)
      mapOf("token" to token, "keys" to mapOf("p256dh" to text(keys.point), "auth" to text(keys.auth)))
    }

    /** The keys first: without a connection the token outlives this, and what arrives by it cannot be read. */
    AsyncFunction("forget") {
      val kept = Kept(context)
      val had = kept.on || kept.token != null
      kept.drop()
      Shown(context).clear(null)
      if (had) {
        try {
          Tasks.await(FirebaseMessaging.getInstance().deleteToken(), 10, TimeUnit.SECONDS)
        } catch (_: Exception) {
          // Google drops a token that no message can reach.
        }
      }
      Unit
    }

    Function("hideWords") { hide: Boolean ->
      val kept = Kept(context)
      // Those already there have their words.
      if (hide && !kept.hidesWords) Shown(context).clear(null)
      kept.hidesWords = hide
    }

    Function("clear") { channelId: String -> Shown(context).clear(channelId) }

    Function("openSettings") {
      val settings = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(settings)
    }

    /** What was tapped to start the app, once. */
    Function("takeOpened") { taken(appContext.currentActivity?.intent) }

    OnNewIntent { intent -> taken(intent)?.let { sendEvent("onOpened", mapOf("url" to it)) } }
  }

  private fun taken(intent: Intent?): String? {
    val url = intent?.getStringExtra(Shown.OPENS) ?: return null
    intent.removeExtra(Shown.OPENS)
    return url
  }

  private fun text(bytes: ByteArray) =
    Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
}
