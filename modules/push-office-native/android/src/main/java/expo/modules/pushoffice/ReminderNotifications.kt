package expo.modules.pushoffice

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import java.time.Instant
import java.time.ZonedDateTime

object ReminderNotifications {
  // A distinct id keeps this summary independent of both ordinary reminders and the morning briefing.
  internal const val INBOX_AGENDA_ID = 2

  fun clearInboxAgenda(context: Context) {
    context.getSystemService(NotificationManager::class.java).cancel(InboxAgendaSettings.KIND, INBOX_AGENDA_ID)
  }

  internal fun postedAgenda(context: Context): Notification? =
    context.getSystemService(NotificationManager::class.java).activeNotifications
      .firstOrNull { it.tag == InboxAgendaSettings.KIND && it.id == INBOX_AGENDA_ID }?.notification

  // Only update an existing, still-visible summary. A dismissal must not count as a new delivery.
  internal fun refreshAgenda(context: Context, posted: Notification, summary: InboxAgendaSnapshot) {
    val now = ZonedDateTime.now()
    val message = summary.notification()
    if (message == null || !summary.enabled || !ReminderSettings.load(context).pushEnabled ||
      Instant.ofEpochMilli(posted.`when`).atZone(now.zone).toLocalDate() != now.toLocalDate()) {
      clearInboxAgenda(context)
      return
    }
    val (title, body) = message
    if (posted.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() == title &&
      posted.extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString() == body) return
    if (!allowed(context) || postedAgenda(context)?.`when` != posted.`when`) return
    val midnight = now.toLocalDate().plusDays(1).atStartOfDay(now.zone)
    val updated = Notification.Builder.recoverBuilder(context, posted)
      .setOnlyAlertOnce(true).setContentTitle(title).setContentText(body)
      .setStyle(Notification.BigTextStyle().bigText(body))
      .setTimeoutAfter(java.time.Duration.between(now, midnight).toMillis().coerceAtLeast(1))
      .build()
    context.getSystemService(NotificationManager::class.java).notify(InboxAgendaSettings.KIND, INBOX_AGENDA_ID, updated)
  }

  fun inboxAgendaIntent(context: Context): Intent =
    Intent(Intent.ACTION_VIEW, Uri.parse("pushofficeapp://inbox-agenda"))
      .setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)

  fun allowed(context: Context): Boolean {
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel(ReminderReceiver.CHANNEL, "일정 알림", NotificationManager.IMPORTANCE_HIGH))
    val channel = manager.getNotificationChannel(ReminderReceiver.CHANNEL)
    val groupEnabled = Build.VERSION.SDK_INT < 28 || channel?.group == null || manager.getNotificationChannelGroup(channel.group)?.isBlocked != true
    return NotificationReadiness.allowed(manager.areNotificationsEnabled(),
      Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED,
      channel?.importance != NotificationManager.IMPORTANCE_NONE, groupEnabled)
  }
  /** Data URI participates in PendingIntent identity and is handled by Expo on cold and warm starts. */
  fun openIntent(context: Context, scheduleId: String?, occurrenceAt: Long? = null): Intent = Intent(Intent.ACTION_VIEW,
    when {
      scheduleId == null -> Uri.parse("pushofficeapp:///")
      occurrenceAt != null -> Uri.parse("pushofficeapp://schedule-occurrence").buildUpon()
        .appendQueryParameter("id",scheduleId).appendQueryParameter("at",occurrenceAt.toString()).build()
      else -> Uri.parse("pushofficeapp://schedule/${Uri.encode(scheduleId)}")
    })
    .setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
}
