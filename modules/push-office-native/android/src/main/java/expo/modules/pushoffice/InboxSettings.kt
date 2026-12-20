package expo.modules.pushoffice

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import java.util.UUID

/** Separate opt-in from the old 24-item suggestion queue. Previously granted access is insufficient. */
internal data class InboxSettings(
  val session: String?, val packages: Set<String>, val keywords: Set<String>, val days: Int, val since: Long,
  val maxMB: Int = 0, val optionsConfirmed: Boolean = false,
  val preferredImages: Boolean = true, val preferredConversations: Boolean = true
) {
  private val retention = InboxRetention(days, maxMB)
  // Preferences seed the opt-in form. Only explicit confirmation enables the additional data.
  val images get() = session != null && optionsConfirmed && preferredImages
  val conversations get() = session != null && optionsConfirmed && preferredConversations

  fun startSession(enabled: Boolean, input: Map<String, Any?>, now: Long): InboxSettings {
    val confirm = enabled && input["optionsConfirmed"] == true
    return copy(session = if (enabled) UUID.randomUUID().toString() else null,
      since = if (enabled) now else Long.MAX_VALUE,
      optionsConfirmed = confirm || (enabled && session != null && optionsConfirmed),
      preferredImages = if (confirm) input["images"] as Boolean else preferredImages,
      preferredConversations = if (confirm) input["conversations"] as Boolean else preferredConversations)
  }

  fun allows(packageName: String, receivedAt: Long) =
    session != null && packageName in packages && receivedAt >= since

  fun cutoff(now: Long) = retention.cutoff(now)
  fun toMap(): Map<String, Any> = mapOf("enabled" to (session != null), "packages" to packages.toList(),
    "keywords" to keywords.toList(), "days" to days, "maxMB" to maxMB, "images" to images,
    "conversations" to conversations, "optionsConfirmed" to optionsConfirmed,
    "preferredImages" to preferredImages, "preferredConversations" to preferredConversations)

  fun plan(db: SQLiteDatabase, now: Long, previousSession: String?, automatic: Boolean = false): InboxRetention.Plan {
    val used = if (maxMB == 0) 0L else InboxStore.usage(db)
    val onlyExpired = session != null && retention.overflow(used) == 0L
    val where = if (onlyExpired) " WHERE receivedAt<=?" else ""
    val args = if (onlyExpired) arrayOf(cutoff(now).toString()) else null
    // Android counts all results when opening a cursor. Bound the common single-insert eviction.
    val limit = if (automatic) " LIMIT 128" else ""
    val sql = "SELECT rowid,id,receivedAt,byteSize,state FROM inbox_items$where ORDER BY receivedAt,rowid$limit"
    return db.rawQuery(sql, args).use { cursor ->
      retention.plan(now, used, session == null, previousSession, generateSequence {
        if (!cursor.moveToNext()) null else InboxRetention.Row(cursor.getLong(0), cursor.getString(1),
          cursor.getLong(2), cursor.getLong(3), cursor.getString(4))
      })
    }
  }

  /** Caller holds ScheduleSerial. Deleting items also removes previews and updates usage via SQLite triggers. */
  fun prune(db: SQLiteDatabase, now: Long): Int {
    if (session == null) return db.delete("inbox_items", null, null)
    var removed = if (days == 0) 0 else db.delete("inbox_items", "receivedAt<=?", arrayOf(cutoff(now).toString()))
    while (maxMB > 0 && retention.overflow(InboxStore.usage(db)) > 0) {
      val batch = plan(db, now, session, automatic = true)
      check(batch.count > 0 && removePrefix(db, batch) == batch.count)
      removed += batch.count
    }
    return removed
  }

  companion object {
    const val DAY = 86_400_000L
    private fun prefs(context: Context) = context.getSharedPreferences("push_office_inbox_v1", Context.MODE_PRIVATE)
    fun read(context: Context): InboxSettings = prefs(context).let { p ->
      InboxSettings(p.getString("session", null), p.getStringSet("packages", null).orEmpty(),
        p.getStringSet("keywords", null).orEmpty(), p.getInt("days", 7), p.getLong("since", Long.MAX_VALUE),
        p.getInt("maxMB", 0), p.getBoolean("optionsConfirmed", false),
        p.getBoolean("preferredImages", true), p.getBoolean("preferredConversations", true))
    }
    private fun disable(context: Context) {
      check(prefs(context).edit().remove("session").remove("since").remove("optionsConfirmed").commit())
    }

    private fun proposed(context: Context, input: Map<String, Any?>, now: Long, previous: InboxSettings): InboxSettings {
      fun strings(name: String, length: Int) = (input[name] as List<*>).map {
        (it as String).trim().also { value -> require(value.isNotBlank() && value.length <= length) }
      }.toSet()
      val packages = strings("packages", 255)
      val keywords = strings("keywords", 80)
      fun number(key: String): Int {
        val value = (input[key] as Number).toDouble()
        return value.toInt().also { require(it.toDouble() == value) }
      }
      val enabled = input["enabled"] as Boolean
      require(keywords.size <= 100 && context.packageName !in packages)
      if (enabled) require(packages.isNotEmpty() && NotificationSuggestionStore.accessGranted(context)) {
        "알림 접근을 허용하고 읽을 앱을 선택해 주세요."
      }
      return previous.copy(packages = packages, keywords = keywords, days = number("days"), maxMB = number("maxMB"))
        .startSession(enabled, input, now)
    }

    fun preview(context: Context, input: Map<String, Any?>): Map<String, Any> = ScheduleSerial.withLock {
      ScheduleStore(context).use { store ->
        val db = store.writableDatabase
        val previous = reconcile(context, db)
        val now = System.currentTimeMillis()
        val plan = proposed(context, input, now, previous).plan(db, now, previous.session)
        mapOf("count" to plan.count, "pending" to plan.pending, "token" to plan.token)
      }
    }

    private fun removePrefix(db: SQLiteDatabase, plan: InboxRetention.Plan): Int {
      val last = plan.last ?: return 0
      val at = last.receivedAt.toString()
      return db.delete("inbox_items", "receivedAt<? OR (receivedAt=? AND rowid<=?)",
        arrayOf(at, at, last.rowId.toString()))
    }

    private fun persist(context: Context, config: InboxSettings) {
      val edit = prefs(context).edit().putStringSet("packages", config.packages)
        .putStringSet("keywords", config.keywords).putInt("days", config.days).putInt("maxMB", config.maxMB)
        .putBoolean("optionsConfirmed", config.optionsConfirmed)
        .putBoolean("preferredImages", config.preferredImages)
        .putBoolean("preferredConversations", config.preferredConversations)
      if (config.session != null) edit.putString("session", config.session).putLong("since", config.since)
      else edit.remove("session").remove("since")
      check(edit.commit())
    }

    fun configure(context: Context, input: Map<String, Any?>) = ScheduleSerial.withLock {
      ScheduleStore(context).use { store ->
        val db = store.writableDatabase
        val previous = reconcile(context, db)
        val now = System.currentTimeMillis()
        val next = proposed(context, input, now, previous)
        val token = input["previewToken"] as? String
        val changed = (previous.session == null) != (next.session == null) || previous.retention != next.retention
        val plan = if (changed || token != null) next.plan(db, now, previous.session) else null
        require(plan == null || plan.token == token) { "삭제할 알림이 바뀌었어요. 다시 확인해 주세요." }
        // Keep the same lock from the comparison through deletion. A fresh session invalidates
        // notifications queued under older access, filter and optional capture preferences.
        var writingPrefs = false
        try {
          db.beginTransaction()
          try {
            if (plan != null) check(removePrefix(db, plan) == plan.count)
            writingPrefs = true
            persist(context, next)
            db.setTransactionSuccessful()
          } finally { db.endTransaction() }
        } catch (error: Exception) {
          if (writingPrefs) persist(context, previous)
          throw error
        }
        scheduleCleanup(context, db, next.days)
      }
      InboxStore.notifyChanged()
      runCatching { InboxWidgets.refresh(context) }
      if (read(context).session == null) runCatching { ReminderNotifications.clearInboxAgenda(context) }
      runCatching { InboxAgendaWidgetProvider.refreshDisplayed(context) }
      Unit
    }

    /** Called under ScheduleSerial before exposing or changing any notification records. */
    fun reconcile(context: Context, db: SQLiteDatabase, refreshAgenda: Boolean = true): InboxSettings {
      var config = read(context)
      val revoked = config.session != null && !NotificationSuggestionStore.accessGranted(context)
      if (revoked) {
        disable(context)
        config = read(context)
        runCatching { ReminderNotifications.clearInboxAgenda(context) }
      }
      if (config.prune(db, System.currentTimeMillis()) > 0 || revoked) {
        InboxStore.notifyChanged()
        // Capture refreshes after commit. Do not reopen the DB from inside its transaction.
        if (refreshAgenda && !db.inTransaction()) runCatching { InboxAgendaWidgetProvider.refreshDisplayed(context) }
      }
      scheduleCleanup(context, db, config.days)
      return config
    }

    fun resetQueue(context: Context) = ScheduleSerial.withLock {
      if (read(context).session != null) {
        check(prefs(context).edit().putString("session", UUID.randomUUID().toString()).commit())
      }
      cleanup(context)
    }

    fun cleanup(context: Context) = ScheduleSerial.withLock {
      ScheduleStore(context).use { reconcile(context, it.writableDatabase) }
    }

    fun scheduleCleanup(context: Context, db: SQLiteDatabase, days: Int) {
      val first = if (days == 0) null else db.rawQuery("SELECT min(receivedAt) FROM inbox_items", null).use {
        if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) else null
      }
      // Cleanup also runs at every read, including when the system defers the inexact alarm.
      runCatching {
        val operation = PendingIntent.getBroadcast(context, 1,
          Intent(context, NotificationCandidateCleanupReceiver::class.java).setAction("expo.modules.pushoffice.CLEANUP_INBOX"),
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val alarms = context.getSystemService(AlarmManager::class.java)
        if (first == null) alarms.cancel(operation)
        else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, first + days * DAY, operation)
      }
    }
  }
}
