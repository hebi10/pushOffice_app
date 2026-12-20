package expo.modules.pushoffice

import android.content.Context
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import androidx.test.core.app.ApplicationProvider
import java.time.LocalTime
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class InboxAgendaDeviceTest {
  private val context get() = ApplicationProvider.getApplicationContext<Context>()

  @Test fun detachedEventKeepsItsInboxSourceWhenTheSeriesIsDeleted() {
    val now = System.currentTimeMillis()
    val at = now + 3600000L
    val id = java.util.UUID.randomUUID().toString()
    ScheduleStore(context).use { store ->
      var edited: String? = null
      try {
        val saved = store.save(ScheduleRecord(id, "local", "event", "반복", at, repeatType = "daily",
          createdAt = now, updatedAt = now, notificationEnabled = false))
        store.writableDatabase.execSQL("INSERT INTO inbox_sources(scheduleId,sourceApp) VALUES(?,?)", arrayOf(id, "메시지"))
        val event = requireNotNull(store.mutateOccurrence(id, at, saved.updatedAt, "edit",
          mapOf("title" to "한 회차 변경", "startAt" to at + 60000L)).detached)
        edited = event.id
        store.delete(id)
        val source = store.readableDatabase.rawQuery("SELECT sourceApp FROM inbox_sources WHERE scheduleId=?",
          arrayOf(event.id)).use { if (it.moveToFirst()) it.getString(0) else null }
        assertEquals("메시지", source)
        val range = InboxAgendaWindow(ZonedDateTime.now(), 3)
        assertEquals(event.id, range.events(listOf(requireNotNull(store.get(event.id))), setOf(event.id)).single().id)
      } finally {
        store.delete(id)
        edited?.let(store::delete)
      }
    }
  }

  @Test fun agendaReviewFiltersDatesBeforePagingAndNeverIncludesMemos() {
    SQLiteDatabase.create(null).use { db ->
      db.execSQL("CREATE TABLE schedules(id TEXT)")
      InboxStore.createTables(db)
      InboxStore.upgradeArchive(db)
      val today = java.time.LocalDate.now()
      repeat(34) { i ->
        val date = today.plusDays(if (i < 31) 2 else 3)
        db.execSQL("""INSERT INTO inbox_items(id,fingerprint,sourceApp,packageName,title,body,receivedAt,
          kind,suggestedTitle,suggestedDate) VALUES(?,?,'앱','demo','제목','내용',?,'schedule','일정',?)""",
          arrayOf<Any>(i,i,i,date.toString()))
      }
      db.execSQL("UPDATE inbox_items SET kind='memo' WHERE id='0'")
      db.execSQL("UPDATE inbox_items SET state='ignore' WHERE id='1'")
      val request = mapOf("mode" to "home","filter" to "schedule","agendaDays" to 3,"size" to 10,"page" to 3)
      val page = InboxQuery.read(db,request)
      assertEquals(29,page.total)
      assertEquals(9,page.items.size)
      assertEquals("2",page.items.last()["id"])
      assertEquals(0,InboxQuery.read(db,request + ("agendaDays" to 1)).total)
      assertEquals(32,InboxQuery.read(db,request + ("agendaDays" to 7)).total)
    }
  }

  @Test fun pendingCountUsesScheduleDateOnlyForRetainedAuthorizedCandidates() {
    SQLiteDatabase.create(null).use { db ->
      db.execSQL("CREATE TABLE schedules(id TEXT)")
      InboxStore.createTables(db)
      InboxStore.upgradeArchive(db)
      val now = ZonedDateTime.parse("2026-12-20T14:00+09:00[Asia/Seoul]")
      val window = InboxAgendaWindow(now, 3)
      val settings = InboxSettings("session", setOf("example.app"), emptySet(), 7, 1L)
      var item = 0
      fun add(start: Long?, date: String?, state: String = "pending", kind: String = "schedule",
        received: Long = now.minusDays(1).toInstant().toEpochMilli()) {
        item++
        db.execSQL("""INSERT INTO inbox_items(id,fingerprint,sourceApp,packageName,title,body,receivedAt,
          kind,suggestedTitle,suggestedDate,startAt,state)
          VALUES(?,?,'앱','example.app','제목','원문',?,?,'후보',?,?,?)""",
          arrayOf<Any?>(item, item, received, kind, date, start, state))
      }
      add(window.first, null)
      add(null, "2026-12-22")
      add(null, null)
      add(window.first - 1, "2026-12-20")
      add(window.until, null)
      add(null, "2026-12-23")
      add(window.first, null, state = "schedule")
      add(window.first, null, state = "ignore")
      add(null, "2026-12-20", kind = "memo")
      add(null, "2026-12-20", received = now.minusDays(7).toInstant().toEpochMilli())
      assertEquals(2, InboxAgenda.pending(db, window, settings, granted = true))
      assertEquals(0, InboxAgenda.pending(db, window, settings, granted = false))
      assertEquals(0, InboxAgenda.pending(db, window, settings.copy(session = null), granted = true))
    }
  }

  @Test fun agendaTapOpensTheSummaryWithoutNotificationOrScheduleData() {
    val intent = ReminderNotifications.inboxAgendaIntent(context)
    assertEquals(Intent.ACTION_VIEW, intent.action)
    assertEquals(context.packageName, intent.`package`)
    assertEquals("pushofficeapp://inbox-agenda", intent.dataString)
    assertNull(intent.extras)
  }

  @Test fun changingOrDisablingSummaryRejectsOldCallbacksAndPreservesMorningBriefing() {
    val old = InboxAgenda.settings(context)
    val reminders = ReminderSettings.load(context)
    val time = LocalTime.now().minusHours(1).format(DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT))
    fun token(kind: String) = context.getSharedPreferences("push_office_reservations", Context.MODE_PRIVATE)
      .getString(ScheduleTime.alarmIdentity("daily", kind), null)?.let { JSONObject(it).getString("token") }
    val kind = InboxAgendaSettings.KIND
    val scheduler = ReminderScheduler(context)
    try {
      reminders.copy(pushEnabled = true, dailyBriefingEnabled = true, dailyBriefingTime = time).save(context)
      InboxAgenda.configure(context, 3, true, time)
      assertEquals(InboxAgendaSettings(3, true, time), InboxAgenda.settings(context))
      val briefing = requireNotNull(token("briefing"))
      val first = requireNotNull(token(kind))
      InboxAgenda.configure(context, 7, true, time)
      val second = requireNotNull(token(kind))
      assertNotEquals(first, second)
      assertNull(scheduler.consume("daily", kind, first))
      assertNotNull(scheduler.consume("daily", kind, second))
      assertNull(scheduler.consume("daily", kind, second))
      scheduler.rescheduleAll()
      val third = requireNotNull(token(kind))
      InboxAgenda.configure(context, 7, false, time)
      assertNull(token(kind))
      assertNull(scheduler.consume("daily", kind, third))
      assertEquals(briefing, token("briefing"))
    } finally {
      reminders.save(context)
      InboxAgenda.configure(context, old.days, old.enabled, old.time)
    }
  }
}
