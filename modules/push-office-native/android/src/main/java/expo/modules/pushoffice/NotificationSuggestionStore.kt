package expo.modules.pushoffice

import android.app.NotificationManager
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Intent
import java.util.UUID
import android.content.ComponentName
import android.content.Context
import android.os.Build
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject

data class NotificationSuggestion(
  val id: String,
  val sourceApp: String,
  val packageName: String,
  val excerpt: String,
  val title: String,
  val startAt: Long?,
  val receivedAt: Long,
  val analysis: String,
  val triage: String = "confirmed_candidate"
) {
  fun toMap(): Map<String, Any?> = mapOf(
    "id" to id, "sourceApp" to sourceApp, "packageName" to packageName,
    "excerpt" to excerpt, "title" to title, "startAt" to startAt,
    "receivedAt" to receivedAt, "analysis" to analysis, "triage" to triage
  )
  fun toJson() = JSONObject().put("id", id).put("sourceApp", sourceApp)
    .put("packageName", packageName).put("excerpt", excerpt)
    .put("title", title).put("startAt", startAt ?: JSONObject.NULL).put("receivedAt", receivedAt)
    .put("analysis", analysis).put("triage", triage)
  companion object {
    fun fromJson(value: JSONObject): NotificationSuggestion {
      // Existing private records have startAt but no triage field.
      val startAt = if (value.has("startAt") && !value.isNull("startAt")) value.getLong("startAt") else null
      val triage = value.optString("triage", "confirmed_candidate")
      require(triage in listOf("confirmed_candidate", "needs_confirmation"))
      require((triage == "confirmed_candidate") == (startAt != null))
      return NotificationSuggestion(
        value.getString("id"), value.getString("sourceApp"), value.getString("packageName"),
        value.getString("excerpt"), value.getString("title"), startAt,
        value.getLong("receivedAt"), value.getString("analysis"), triage
      )
    }
  }
}

/** App-private, bounded queue: no automatic calendar write and no remote transmission. */
object NotificationSuggestionStore {
  private const val PREF = "push_office_notification_suggestions"
  private const val ENABLED = "enabled"
  private const val CONSENT_VERSION = "consent_version"
  private const val CURRENT_CONSENT_VERSION = 2
  private const val SESSION = "capture_session"
  private const val ITEMS = "items"
  private const val SEEN = "seen"
  private const val LIMIT = 24
  private const val SEEN_LIMIT = 200
  private const val RETAIN_MS = 48L * 60 * 60 * 1000
  private val lock = Any()
  private val listeners = java.util.concurrent.CopyOnWriteArraySet<() -> Unit>()
  fun addListener(listener: () -> Unit) { listeners.add(listener) }
  fun removeListener(listener: () -> Unit) { listeners.remove(listener) }
  private fun notifyChanged() { listeners.forEach { runCatching { it() } } }
  private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREF, Context.MODE_PRIVATE)

  fun accessGranted(context: Context): Boolean {
    val component = ComponentName(context, ScheduleNotificationListener::class.java)
    return if (Build.VERSION.SDK_INT >= 27)
      context.getSystemService(NotificationManager::class.java).isNotificationListenerAccessGranted(component)
    else {
      val allowed = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners").orEmpty()
      allowed.split(':').any { it == component.flattenToString() }
    }
  }
  // Version 1 consent covered only explicit date+time; expanding to incomplete messages needs renewed opt-in.
  fun enabled(context: Context): Boolean =
    prefs(context).getBoolean(ENABLED, false) &&
      prefs(context).getInt(CONSENT_VERSION, 0) == CURRENT_CONSENT_VERSION

  /** A revoked grant clears candidates and invalidates all in-flight snapshots. */
  fun captureSession(context: Context): String? = synchronized(lock) {
    if (!enabled(context) || !accessGranted(context)) {
      if (prefs(context).all.isNotEmpty()) {
        check(prefs(context).edit().clear().commit()) { "수집 기록을 삭제하지 못했습니다." }
        notifyChanged()
      }
      scheduleCleanup(context, emptyList())
      return@synchronized null
    }
    prefs(context).getString(SESSION, null) ?: UUID.randomUUID().toString().also {
      check(prefs(context).edit().putString(SESSION, it).commit())
    }
  }

  private fun scheduleCleanup(context: Context, items: List<NotificationSuggestion>) {
    // Inexact housekeeping is independent of exact reminder permission.
    runCatching {
      val alarms = context.getSystemService(AlarmManager::class.java)
      val operation = PendingIntent.getBroadcast(context, 0,
        Intent(context, NotificationCandidateCleanupReceiver::class.java).setAction("expo.modules.pushoffice.CLEANUP_CANDIDATES"),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      if (items.isEmpty()) {
        alarms.cancel(operation)
        operation.cancel()
      } else {
        val expiry = items.minOf { it.receivedAt } + RETAIN_MS + 1
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, expiry, operation)
      }
    }
  }

  fun invalidatePendingCapture(context: Context) = synchronized(lock) {
    if (captureSession(context) != null) {
      check(prefs(context).edit().putString(SESSION, UUID.randomUUID().toString()).commit())
    }
  }

  fun reconcile(context: Context) = synchronized(lock) {
    scheduleCleanup(context, retained(context))
  }

  fun setEnabled(context: Context, enabled: Boolean) = synchronized(lock) {
    if (enabled) {
      require(accessGranted(context)) { "Android 알림 접근 권한을 먼저 허용해 주세요." }
      val session = captureSession(context) ?: UUID.randomUUID().toString()
      check(prefs(context).edit().putBoolean(ENABLED, true)
        .putInt(CONSENT_VERSION, CURRENT_CONSENT_VERSION).putString(SESSION, session).commit()) { "설정을 저장하지 못했습니다." }
    } else {
      // Explicit opt-out immediately removes all captured candidates and deduplication keys.
      check(prefs(context).edit().clear().commit()) { "수집 기록을 삭제하지 못했습니다." }
      scheduleCleanup(context, emptyList())
    }
    notifyChanged()
  }

  private fun readItems(context: Context): List<NotificationSuggestion> = try {
    val array = JSONArray(prefs(context).getString(ITEMS, "[]"))
    (0 until array.length()).mapNotNull {
      runCatching { NotificationSuggestion.fromJson(array.getJSONObject(it)) }.getOrNull()
    }
  } catch (_: Exception) { emptyList() }

  private fun readSeen(context: Context): List<String> = try {
    val array = JSONArray(prefs(context).getString(SEEN, "[]"))
    (0 until array.length()).mapNotNull { array.optString(it).takeIf(String::isNotBlank) }
  } catch (_: Exception) { emptyList() }

  private fun write(context: Context, items: List<NotificationSuggestion>, seen: List<String>? = null) {
    val editor = prefs(context).edit().putString(ITEMS, JSONArray(items.map(NotificationSuggestion::toJson)).toString())
    if (seen != null) editor.putString(SEEN, JSONArray(seen).toString())
    check(editor.commit()) { "일정 후보를 저장하지 못했습니다." }
    scheduleCleanup(context, items)
    notifyChanged()
  }
  private fun retained(context: Context): List<NotificationSuggestion> {
    if (captureSession(context) == null) return emptyList()
    val now = System.currentTimeMillis()
    val current = readItems(context)
    val valid = current.filter { it.receivedAt in (now - RETAIN_MS)..now }
    if (valid.size != current.size) write(context, valid)
    return valid
  }
  fun all(context: Context): List<NotificationSuggestion> = synchronized(lock) { retained(context).sortedByDescending { it.receivedAt } }
  /** Status and bounded rows are read under one lock; never expose stale rows without consent. */
  fun snapshot(context: Context): Map<String, Any> = synchronized(lock) {
    val items = retained(context).sortedByDescending { it.receivedAt }
    val granted = accessGranted(context)
    val active = granted && enabled(context) && captureSession(context) != null
    val visible = if (active) items else emptyList()
    mapOf("status" to mapOf("enabled" to active, "accessGranted" to granted, "pendingCount" to visible.size),
      "items" to visible.map(NotificationSuggestion::toMap))
  }

  fun get(context: Context, id: String): NotificationSuggestion? = synchronized(lock) { retained(context).firstOrNull { it.id == id } }
  fun dismiss(context: Context, id: String): Boolean = synchronized(lock) {
    val existing = retained(context)
    if (existing.none { it.id == id }) false
    else { write(context, existing.filterNot { it.id == id }); true }
  }
  /** User-initiated foreground ML Kit refinement; stale/disabled candidates are not resurrected. */
  fun refine(context: Context, id: String, title: String, startAt: Long, session: String): NotificationSuggestion = synchronized(lock) {
    require(captureSession(context) == session) { "알림 분석 기능과 접근 권한을 확인해 주세요." }
    val now = System.currentTimeMillis()
    require(title.isNotBlank() && startAt > now && startAt <= now + 366L * 24 * 60 * 60 * 1000) { "일정 제목과 미래 날짜를 확인해 주세요." }
    val current = retained(context)
    val existing = current.firstOrNull { it.id == id } ?: throw IllegalStateException("일정 후보가 삭제되었거나 만료됐습니다.")
    require(existing.triage == "confirmed_candidate") { "날짜와 시간을 먼저 확인해 주세요." }
    require(current.none { it.id != id && it.title == title && it.startAt == startAt }) { "이미 같은 일정 후보가 있습니다." }
    require(ScheduleStore(context).use { db -> db.all().none { it.title == title && it.startAt == startAt } }) { "이미 저장된 일정입니다." }
    val updated = existing.copy(title = title.take(120), startAt = startAt,
      analysis = "on_device_ai", triage = "confirmed_candidate")
    write(context, current.map { if (it.id == id) updated else it })
    updated
  }
  fun add(context: Context, suggestion: NotificationSuggestion, session: String): Boolean = synchronized(lock) {
    if (captureSession(context) != session) return@synchronized false
    val now = System.currentTimeMillis()
    if (suggestion.receivedAt !in (now - RETAIN_MS)..now) return@synchronized false
    if (suggestion.triage !in listOf("confirmed_candidate", "needs_confirmation")) return@synchronized false
    val start = suggestion.startAt
    if (suggestion.triage == "confirmed_candidate" &&
        (start == null || start <= now || start > now + 366L * 24 * 60 * 60 * 1000)) return@synchronized false
    if (suggestion.triage == "needs_confirmation" && start != null) return@synchronized false
    val current = retained(context)
    if (suggestion.id in readSeen(context)) return@synchronized false
    // Only fully dated suggestions can be deduplicated by exact title/time.
    // Partial texts from different chats can be identical; their hashed notification IDs differ.
    if (start != null && current.any { it.startAt == start && it.title == suggestion.title }) return@synchronized false
    if (start != null) {
      val existing = ScheduleStore(context).use { it.all().any { row -> row.startAt == start && row.title == suggestion.title } }
      if (existing) return@synchronized false
    }
    if (captureSession(context) != session) return@synchronized false
    val seen = (readSeen(context) + suggestion.id).takeLast(SEEN_LIMIT)
    write(context, (current + suggestion).takeLast(LIMIT), seen)
    true
  }
}

/** Reconcile on expiry and after reboot/time changes; never read notification contents here. */
class NotificationCandidateCleanupReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val pending = goAsync()
    java.util.concurrent.Executors.newSingleThreadExecutor().apply {
      execute {
        try {
          runCatching { NotificationSuggestionStore.reconcile(context) }
          runCatching { InboxSettings.cleanup(context) }
        } finally {
          pending.finish()
          shutdown()
        }
      }
    }
  }
}

/** Only plausible user-facing time/date content may be analyzed; secrets are excluded conservatively. */
object NotificationSuggestionPolicy {
  private val date = Regex("""(?:\d{4}[-년]\s*\d{1,2}[-월]\s*\d{1,2}일?|\d{1,2}월\s*\d{1,2}일|오늘|내일|모레|(?:이번|다음)\s*주\s*[월화수목금토일]요일)""")
  private val time = Regex("""(?:(?:오전|오후|저녁|아침)\s*)?\d{1,2}시(?:\s*(?:반|\d{1,2}분))?|(?<!\d)\d{1,2}:\d{2}(?!\d)""")
  private val secret = Regex("""인증번호|인증코드|비밀번호|보안코드|로그인|일회용|OTP|verification code|security code|결제|계좌|은행|광고""", RegexOption.IGNORE_CASE)
  fun hasDate(text: String): Boolean = date.containsMatchIn(text)
  fun hasTime(text: String): Boolean = time.containsMatchIn(text)
  fun isSensitive(title: String, text: String): Boolean = secret.containsMatchIn("$title $text")
  fun candidate(title: String, text: String): String? {
    val body = text.trim().take(480)
    val combined = "$title $body"
    if (body.isBlank() || secret.containsMatchIn(combined)) return null
    val candidate = if (date.containsMatchIn(body) && time.containsMatchIn(body)) body else combined.take(480)
    return candidate.takeIf { date.containsMatchIn(it) && time.containsMatchIn(it) }
  }
}
