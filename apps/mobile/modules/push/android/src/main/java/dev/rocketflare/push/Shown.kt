package dev.rocketflare.push

import android.Manifest
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

/** The notifications on the phone's own list. */
class Shown(private val context: Context) {
  private val list = NotificationManagerCompat.from(context)

  /** Whether Android would show one: allowed for the app, and for its messages. */
  fun allowed(): Boolean {
    val asked = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
      ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
      PackageManager.PERMISSION_GRANTED
    val channel = list.getNotificationChannelCompat(CHANNEL)
    return asked && list.areNotificationsEnabled() && channel?.importance != NotificationManagerCompat.IMPORTANCE_NONE
  }

  fun prepare() {
    val channel = NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_HIGH)
      .setName("Messages")
      .setDescription("Direct messages, mentions and the channels you follow")
      .build()
    list.createNotificationChannel(channel)
  }

  fun show(title: String, body: String, tag: String, url: String, hidesWords: Boolean) {
    prepare()
    if (!allowed()) return
    val wordless = base(url, tag).setContentTitle("Echo").setContentText("New message")
    val shown = if (hidesWords) {
      wordless
    } else {
      // The phone's own setting says whether a locked screen shows the words, or the public one.
      base(url, tag)
        .setContentTitle(title)
        .setContentText(body)
        .setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        .setPublicVersion(wordless.build())
    }
    try {
      list.notify(tag, ID, shown.build())
    } catch (_: SecurityException) {
      // Disallowed since it was asked.
    }
  }

  private fun base(url: String, tag: String) = NotificationCompat.Builder(context, CHANNEL)
    .setSmallIcon(R.drawable.echo_push)
    .setColor(BRAND)
    .setCategory(NotificationCompat.CATEGORY_MESSAGE)
    .setPriority(NotificationCompat.PRIORITY_HIGH)
    .setAutoCancel(true)
    .setContentIntent(opens(url, tag))
    .addExtras(Bundle().apply { putString(OPENS, url) })

  private fun opens(url: String, tag: String): PendingIntent? {
    val app = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    // An action of its own, or Android takes two for the same one.
    app.setAction("$OPENS:$tag").putExtra(OPENS, url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(context, 0, app, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  /** Takes away those of one conversation, or all of them. */
  fun clear(channelId: String?) {
    if (channelId == null) return list.cancelAll()
    list.activeNotifications
      .filter { it.notification.extras.getString(OPENS)?.contains(channelId) == true }
      .forEach { list.cancel(it.tag, it.id) }
  }

  companion object {
    /** What a notification opens: the `url` it was sent with. */
    const val OPENS = "dev.rocketflare.push.OPENS"
    private const val CHANNEL = "messages"
    private const val ID = 1
    /** Behind the mark, as behind the app's icon: `iconBackground` in `app.config.ts`. */
    private const val BRAND = 0xFF32371A.toInt()
  }
}
