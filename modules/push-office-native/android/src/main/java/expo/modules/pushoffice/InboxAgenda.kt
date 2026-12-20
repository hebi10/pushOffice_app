package expo.modules.pushoffice

import android.content.Context
import android.database.DatabaseUtils
import android.database.sqlite.SQLiteDatabase
import java.time.ZonedDateTime

/** The settings, notification, and home widget read a single snapshot of the local inbox and calendar. */
internal object InboxAgenda {
  private fun prefs(context: Context) = context.getSharedPreferences("push_office_inbox_agenda", Context.MODE_PRIVATE)

  fun settings(context: Context): InboxAgendaSettings {
    val values = prefs(context)
    val defaults = InboxAgendaSettings()
    return InboxAgendaSettings(values.getInt("days", defaults.days), values.getBoolean("enabled", defaults.enabled),
      values.getString("time", defaults.time) ?: defaults.time)
  }

  fun configure(context: Context, days: Int, enabled: Boolean, time: String): InboxAgendaSnapshot = ScheduleSerial.withLock {
    val next = InboxAgendaSettings(days, enabled, time)
    val changed = next != settings(context)
    check(prefs(context).edit().putInt("days", days).putBoolean("enabled", enabled).putString("time", time).commit()) {
      "알림 일정 요약 설정을 저장하지 못했어요."
    }
    if (changed) ReminderNotifications.clearInboxAgenda(context)
    check(ScheduleRuntime.changed(context).ready) { "설정은 저장했어요. 알림 예약과 위젯을 다시 확인해 주세요." }
    load(context)
  }

  fun load(context: Context, refreshAgenda: Boolean = true): InboxAgendaSnapshot = ScheduleSerial.withLock {
    val options = settings(context)
    val window = InboxAgendaWindow(ZonedDateTime.now(), options.days)
    ScheduleStore(context).use { store ->
      val db = store.writableDatabase
      val capture = InboxSettings.reconcile(context, db, refreshAgenda)
      // Confirmed schedules and their source links outlive the original notification and permission.
      val sources = db.rawQuery("SELECT scheduleId FROM inbox_sources", null).use { cursor ->
        buildSet { while (cursor.moveToNext()) add(cursor.getString(0)) }
      }
      val events = if (sources.isEmpty()) emptyList() else window.events(store.all(), sources)
      val pending = pending(db, window, capture, NotificationSuggestionStore.accessGranted(context))
      InboxAgendaSnapshot(options.days, options.enabled, options.time, pending, events)
    }
  }

  /** Shared with the filtered review page. A date without a time stays a date, never a fake event. */
  internal fun candidateFilter(window: InboxAgendaWindow): Pair<String, Array<String>> =
    "((startAt>=? AND startAt<?) OR (startAt IS NULL AND suggestedDate>=? AND suggestedDate<?))" to
      arrayOf(window.first.toString(), window.until.toString(), window.firstDate.toString(), window.untilDate.toString())

  fun pending(db: SQLiteDatabase, window: InboxAgendaWindow, capture: InboxSettings, granted: Boolean): Int {
    if (!granted || capture.session == null) return 0
    val (filter, values) = candidateFilter(window)
    return DatabaseUtils.longForQuery(db, """SELECT count(*) FROM inbox_items
      WHERE state='pending' AND kind='schedule' AND receivedAt>? AND $filter""",
      arrayOf(capture.cutoff(window.asOf).toString()) + values).toInt()
  }
}
