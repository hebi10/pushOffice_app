package expo.modules.pushoffice

import java.time.*
import org.junit.Assert.*
import org.junit.Test

class CalendarEntryTest {
  private val now = ZonedDateTime.of(2026, 12, 19, 12, 53, 0, 0, ZoneId.of("Asia/Seoul"))
  private val selected = "2026-12-24"
  private val base = mapOf("date" to selected, "requestId" to "01234567-89ab-4cde-8123-456789abcdef")
  private fun entry(text: String, vararg options: Pair<String, Any>) =
    CalendarEntry.fromMap(base + ("text" to text) + options, now)

  @Test fun previewAndSaveShareTheSameCalendarDateTitleAndOneHourBounds() {
    val input = entry("오후 3시 치과")
    val preview = input.preview()
    assertEquals("ready", preview["status"])
    assertEquals(selected, preview["date"])
    assertEquals("치과", preview["title"])
    assertEquals("15:00", preview["time"])
    assertEquals("16:00", preview["endTime"])
    val saved = mutableListOf<ScheduleRecord>()
    val result = input.save(selected, false, saved) { saved.add(it); "알림 설정을 확인해 주세요." }
    assertEquals("saved", result["status"])
    assertEquals(selected, result["date"])
    assertEquals("알림 설정을 확인해 주세요.", result["message"])
    val row = saved.single()
    assertEquals("치과", row.title)
    assertEquals("오후 3시 치과", row.sourceText)
    assertEquals(Instant.parse("2026-12-24T06:00:00Z").toEpochMilli(), row.startAt)
    assertEquals(row.startAt + 3600000L, row.endAt)
    assertEquals("Asia/Seoul", row.anchorZone)
    assertTrue(row.notificationEnabled)
    assertEquals(listOf(0), row.reminderOffsets)
  }

  @Test fun aTitleAloneNeedsAnExplicitChoiceAndAllDayUsesAnExclusiveEnd() {
    val plain = entry("치과")
    assertEquals("needsTime", plain.preview()["status"])
    assertEquals("needsTime", plain.save(selected, true, emptyList()) { error("missing time") }["status"])
    val today = entry("치과", "date" to "2026-12-19", "allDay" to true)
    assertNull(today.preview()["time"])
    assertEquals("saved", today.save("2026-12-19", false, emptyList()) {
      assertTrue(it.isAllDay)
      assertFalse(it.notificationEnabled)
      assertEquals(Instant.parse("2026-12-19T15:00:00Z").toEpochMilli(), it.endAt)
      null
    }["status"])
    assertEquals("08:15", entry("치과", "time" to "08:15").preview()["time"])
  }

  @Test fun explicitDateWinsUntilOverriddenAndTheConfirmedDateMustStillMatch() {
    val input = entry("내일 오후 3시 치과")
    assertEquals("2026-12-20", input.preview()["date"])
    assertEquals("invalid", input.save(selected, true, emptyList()) { error("date changed") }["status"])
    val picked = entry("내일 오후 3시 치과", "pickedDate" to selected, "time" to "12:15")
    assertEquals(selected, picked.preview()["date"])
    assertEquals("12:15", picked.preview()["time"])
    assertEquals("13:15", picked.preview()["endTime"])
    assertEquals("치과", picked.draft.title)
    assertEquals(LocalDate.parse(selected), picked.draft.date)
    assertEquals(LocalTime.of(12, 15), picked.draft.time)
  }

  @Test fun pastBlankAmbiguousRepeatingAndShiftCommandsCannotBeQuickSaved() {
    for (input in listOf(entry("  "), entry("치과", "date" to "2026-12-18"),
      entry("오늘 오전 9시 치과"), entry("치과", "date" to "2026-12-18", "allDay" to true))) {
      assertEquals("invalid", input.save(selected, true, emptyList()) { error("invalid input") }["status"])
    }
    for (text in listOf("매일 오후 3시 치과", "치과 한 시간 늦춰", "오전 9시 회의 오후 3시 치과")) {
      assertEquals(text, "detail", entry(text).save(selected, true, emptyList()) { error("needs detail") }["status"])
    }
    assertThrows(IllegalArgumentException::class.java) { entry("치과", "time" to "24:01") }
    assertThrows(IllegalArgumentException::class.java) { entry("치과", "pickedDate" to "2026-02-30") }
  }

  @Test fun overlapRequiresConfirmationAndRetryNeverOverwritesAPreviousSave() {
    val input = entry("오후 3시 치과")
    val rows = mutableListOf(ScheduleRecord("other", "local", "event", "회의",
      Instant.parse("2026-12-24T06:30:00Z").toEpochMilli(), createdAt = 1L, updatedAt = 1L))
    val warning = input.save(selected, false, rows) { error("no confirmation") }
    assertEquals("overlap", warning["status"])
    assertTrue(warning["message"].toString().contains("회의"))
    assertEquals("saved", input.save(selected, true, rows) { rows.add(it); null }["status"])
    assertEquals("saved", input.save(selected, false, rows) { error("retry") }["status"])
    val changed = entry("오후 3시 약국")
    assertEquals("invalid", changed.save(selected, true, rows) { error("overwritten") }["status"])
    assertEquals(2, rows.size)
  }
}
