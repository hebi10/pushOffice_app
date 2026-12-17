package expo.modules.pushoffice

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import java.util.UUID

/** Separate opt-in from the old 24-item suggestion queue. Previously granted access is insufficient. */
internal data class InboxSettings(
  val session: String?, val packages: Set<String>, val keywords: Set<String>, val days: Int, val since: Long
) {
  fun allows(packageName: String, receivedAt: Long) =
    session != null && packageName in packages && receivedAt >= since

  fun cutoff(now: Long) = now - days * DAY
  fun toMap(): Map<String, Any> = mapOf("enabled" to (session != null), "packages" to packages.toList(),
    "keywords" to keywords.toList(), "days" to days)

  companion object {
    const val DAY = 86_400_000L
    private fun prefs(context: Context) = context.getSharedPreferences("push_office_inbox_v1", Context.MODE_PRIVATE)
    fun read(context: Context): InboxSettings = prefs(context).let { p ->
      InboxSettings(p.getString("session", null), p.getStringSet("packages", null).orEmpty(),
        p.getStringSet("keywords", null).orEmpty(), p.getInt("days", 7), p.getLong("since", Long.MAX_VALUE))
    }
    private fun disable(context: Context) {
      check(prefs(context).edit().remove("session").remove("since").commit())
    }

    fun configure(context: Context, input: Map<String, Any?>) = ScheduleSerial.withLock {
      fun strings(name: String, length: Int) = (input[name] as List<*>).map {
        (it as String).trim().also { value -> require(value.isNotBlank() && value.length <= length) }
      }.toSet()
      val packages = strings("packages", 255)
      val keywords = strings("keywords", 80)
      val days = (input["days"] as Number).toInt()
      val enabled = input["enabled"] as Boolean
      require(days in setOf(7, 14, 30) && keywords.size <= 100 && context.packageName !in packages)
      if (enabled) require(packages.isNotEmpty() && NotificationSuggestionStore.accessGranted(context)) {
        "알림 접근을 허용하고 읽을 앱을 선택해 주세요."
      }
      ScheduleStore(context).use { store ->
        val db = store.writableDatabase
        reconcile(context, db)
        // A fresh session invalidates pending snapshots on every allow-list or keyword change.
        val edit = prefs(context).edit().putStringSet("packages", packages)
          .putStringSet("keywords", keywords).putInt("days", days)
        if (enabled) edit.putString("session", UUID.randomUUID().toString()).putLong("since", System.currentTimeMillis())
        else edit.remove("session").remove("since")
        check(edit.commit())
        reconcile(context, db)
      }
      InboxStore.notifyChanged()
    }

    /** Called under ScheduleSerial before exposing or changing any notification records. */
    fun reconcile(context: Context, db: SQLiteDatabase): InboxSettings {
      var config = read(context)
      if (config.session != null && !NotificationSuggestionStore.accessGranted(context)) {
        disable(context)
        config = read(context)
        InboxStore.notifyChanged()
      }
      val expired = if (config.session == null) db.delete("inbox_items", null, null)
        else db.delete("inbox_items", "receivedAt<=?", arrayOf(config.cutoff(System.currentTimeMillis()).toString()))
      if (expired > 0) InboxStore.notifyChanged()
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
      val first = db.rawQuery("SELECT min(receivedAt) FROM inbox_items", null).use {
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
