package dev.rocketflare.push

import android.Manifest
import android.app.Notification
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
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

  /** One for each conversation, which grows as its messages arrive, all in one group. */
  fun show(title: String, body: String, tag: String, url: String, at: Long, hidesWords: Boolean): Unit = synchronized(LATEST) {
    prepare()
    if (!allowed()) return
    val place = Place.of(title, url)
    val slot = place.conversation ?: tag
    val before = latest(slot)
    val tags = before?.extras?.getStringArray(TAGS).orEmpty()
    // Google may bring the same one twice.
    if (tag in tags) return
    // Those sent at once may come in another order: the newest is what it shows and opens.
    val newest = maxOf(at, before?.extras?.getLong(AT) ?: 0)
    val opened = if (at == newest) url else before?.extras?.getString(OPENS) ?: url
    val all = (tags.toList() + tag).takeLast(Place.MOST)
    val wordless = base(opened, slot, all, newest).setContentTitle("Echo").setContentText(Place.count(all.size))
    val shown = if (hidesWords) {
      wordless
    } else {
      val held = before?.let(NotificationCompat.MessagingStyle::extractMessagingStyleFromNotification)
      val said = NotificationCompat.MessagingStyle.Message(body, at, Person.Builder().setName(place.sender).build())
      val style = NotificationCompat.MessagingStyle(Person.Builder().setName("You").build())
      (held?.messages.orEmpty() + said).sortedBy { it.timestamp }.forEach(style::addMessage)
      style.setConversationTitle(place.channel).setGroupConversation(place.channel != null)
      // The phone's own setting says whether a locked screen shows the words, or the public one.
      base(opened, slot, all, newest)
        .setStyle(style)
        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        .setPublicVersion(wordless.build())
    }
    try {
      val made = shown.build()
      list.notify(slot, ID, made)
      LATEST[slot] = SystemClock.elapsedRealtime() to made
      list.notify(GROUP, ID, heading())
    } catch (_: SecurityException) {
      // Disallowed since it was asked.
    }
  }

  /** What a conversation shows now. Android lists a new one a moment late, so the last few seconds are remembered. */
  private fun latest(slot: String): Notification? {
    LATEST.values.removeAll { (at) -> SystemClock.elapsedRealtime() - at > LATE_MS }
    return LATEST[slot]?.second ?: list.activeNotifications.find { it.tag == slot }?.notification
  }

  /** Android draws it above the conversations, once there are two. */
  private fun heading() = NotificationCompat.Builder(context, CHANNEL)
    .setSmallIcon(R.drawable.echo_push)
    .setColor(BRAND)
    .setContentTitle("Echo")
    .setContentText("New messages")
    .setGroup(GROUP)
    .setGroupSummary(true)
    .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
    .setAutoCancel(true)
    .setContentIntent(opens(null, GROUP))
    .build()

  private fun base(url: String, slot: String, tags: List<String>, at: Long) = NotificationCompat.Builder(context, CHANNEL)
    .setSmallIcon(R.drawable.echo_push)
    .setColor(BRAND)
    .setCategory(NotificationCompat.CATEGORY_MESSAGE)
    .setPriority(NotificationCompat.PRIORITY_HIGH)
    .setAutoCancel(true)
    .setContentIntent(opens(url, slot))
    .setGroup(GROUP)
    .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
    .setNumber(tags.size)
    .setWhen(at)
    .setShowWhen(true)
    .addExtras(Bundle().apply {
      putString(OPENS, url)
      putStringArray(TAGS, tags.toTypedArray())
      putLong(AT, at)
    })

  private fun opens(url: String?, slot: String): PendingIntent? {
    val app = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    // An action of its own, or Android takes two for the same one.
    app.setAction("$OPENS:$slot").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (url != null) app.putExtra(OPENS, url)
    return PendingIntent.getActivity(context, 0, app, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  /** Takes away those of one conversation, or all of them. */
  fun clear(channelId: String?): Unit = synchronized(LATEST) {
    if (channelId == null) {
      LATEST.clear()
      return list.cancelAll()
    }
    LATEST.remove(channelId)
    val (gone, left) = list.activeNotifications
      .filter { it.tag != GROUP }
      .partition { it.notification.extras.getString(OPENS)?.contains(channelId) == true }
    gone.forEach { list.cancel(it.tag, it.id) }
    list.cancel(channelId, ID)
    // Its heading would stay behind on its own.
    if (left.isEmpty() && LATEST.isEmpty()) list.cancel(GROUP, ID)
  }

  companion object {
    /** What a notification opens: the `url` it was sent with. */
    const val OPENS = "dev.rocketflare.push.OPENS"
    /** The messages in it, by the `tag` each was sent with. */
    private const val TAGS = "dev.rocketflare.push.TAGS"
    /** When its newest message was sent. */
    private const val AT = "dev.rocketflare.push.AT"
    private const val GROUP = "dev.rocketflare.push.GROUP"
    private const val LATE_MS = 5_000L
    private val LATEST = mutableMapOf<String, Pair<Long, Notification>>()
    private const val CHANNEL = "messages"
    private const val ID = 1
    /** Behind the mark, as behind the app's icon: `iconBackground` in `app.config.ts`. */
    private const val BRAND = 0xFF32371A.toInt()
  }
}
