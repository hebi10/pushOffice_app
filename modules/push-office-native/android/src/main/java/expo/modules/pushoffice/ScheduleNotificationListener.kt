package expo.modules.pushoffice

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.concurrent.atomic.AtomicInteger
import android.util.Log

/** Event-driven background capture. No permanent process, polling or remote processing. */
class ScheduleNotificationListener : NotificationListenerService() {
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
  private data class Capture(val sourcePackage: String, val key: String, val created: Long, val title: String,
    val body: String, val session: String, val zone: ZoneId)
  private val queue = NotificationCaptureQueue<Capture>()
  private val overflow = AtomicInteger(0)
  private val worker = scope.launch(start = CoroutineStart.LAZY) {
    val context = applicationContext
    for (item in queue.items) {
      try {
        if (InboxSettings.read(context).session != item.session || !NotificationSuggestionStore.accessGranted(context)) continue
        val (sourcePackage, key, created, title, body) = item
        val now = ZonedDateTime.ofInstant(Instant.ofEpochMilli(created), item.zone)
        val suggestion = InboxPolicy.classify(title, body, now)
        val label = try {
          packageManager.getApplicationLabel(packageManager.getApplicationInfo(sourcePackage, 0)).toString()
        } catch (_: Exception) { sourcePackage }
        InboxStore.capture(context, item.session, sourcePackage, label, key, title, body, created, suggestion)
      } catch (e: CancellationException) { throw e }
      catch (_: Exception) { /* A malformed notification must never stop the queue. */ }
    }
  }
  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    if (sbn == null || sbn.packageName == packageName || sbn.user != android.os.Process.myUserHandle()) return
    val settings = runCatching { InboxSettings.read(this) }.getOrNull() ?: return
    val session = settings.session ?: return
    if (!settings.allows(sbn.packageName, sbn.postTime) ||
        !runCatching { NotificationSuggestionStore.accessGranted(this) }.getOrDefault(false)) return
    val notification = sbn.notification ?: return
    if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0 ||
        (notification.flags and Notification.FLAG_ONGOING_EVENT) != 0 ||
        notification.visibility == Notification.VISIBILITY_SECRET) return
    val (title, body) = runCatching {
      val extras = notification.extras
      extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty() to
        (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))?.toString().orEmpty()
    }.getOrNull() ?: return
    if (!InboxPolicy.accepts(title, body, settings.keywords)) return
    worker.start()
    if (!queue.offer(Capture(sbn.packageName, sbn.key, sbn.postTime, title, body, session, ZoneId.systemDefault()))) {
      val dropped = overflow.incrementAndGet()
      if (dropped == 1 || dropped % 100 == 0) Log.w("PushOfficeCapture", "Notification queue capacity reached")
    }
  }
  override fun onListenerConnected() {
    super.onListenerConnected()
    scope.launch { runCatching { InboxSettings.cleanup(applicationContext) } }
    runCatching { NotificationSuggestionStore.reconcile(this) }
  }
  override fun onListenerDisconnected() {
    queue.discardPending()
    runCatching { InboxSettings.resetQueue(applicationContext) }
    runCatching { NotificationSuggestionStore.invalidatePendingCapture(this) }
    super.onListenerDisconnected()
  }
  override fun onDestroy() {
    runCatching { InboxSettings.resetQueue(applicationContext) }
    runCatching { NotificationSuggestionStore.reconcile(this) }
    queue.cancel()
    worker.cancel()
    scope.cancel()
    super.onDestroy()
  }
}
