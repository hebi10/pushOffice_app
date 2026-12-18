package expo.modules.pushoffice

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.ObjectInputStream
import java.io.ObjectOutputStream
import java.time.*
import org.junit.Assert.*
import org.junit.Test

class QuickEntryDraftTest {
  private val zone = ZoneId.of("Asia/Seoul")
  private val now = ZonedDateTime.of(2026, 12, 19, 12, 53, 0, 0, zone)
  private val selected = LocalDate.of(2026, 12, 24)
  private val tomorrow = now.toLocalDate().plusDays(1)
  private fun draft(text: String) = QuickEntryDraft(selected, now).apply { input(text, now) }

  @Test fun sentenceOverridesCalendarAndRemovingTokensDoesNotLeaveStaleRecognition() {
    val row = draft("내일 오후 3시 고객 미팅")
    assertEquals("내일 오후 3시 고객 미팅", row.source)
    assertEquals("고객 미팅", row.title)
    assertEquals(tomorrow, row.date)
    assertEquals(LocalTime.of(15, 0), row.time)
    assertEquals(LocalTime.of(16, 0), row.endTime)
    assertTrue(row.recognized)
    row.input("고객 미팅", now)
    assertEquals(selected, row.date)
    assertNull(row.time)
    assertNull(row.endTime)
    assertFalse(row.recognized)
    assertNull(row.error)
    assertThrows(IllegalArgumentException::class.java) { row.bounds(zone) }
    row.input("오후 2시 고객 미팅", now)
    assertEquals(selected, row.date)
    assertEquals(LocalTime.of(14, 0), row.time)
    assertEquals(now.toLocalDate(), QuickEntryDraft(null, now).date)
  }

  @Test fun partialInputDoesNotInventATimeOrRelaxStrictParser() {
    val row = draft("내일 고객 미팅")
    assertEquals(tomorrow, row.date)
    assertEquals("고객 미팅", row.title)
    assertNull(row.time)
    assertNull(row.error)
    assertThrows(IllegalArgumentException::class.java) { row.bounds(zone) }
    assertNotNull(ScheduleParser.parse(row.source, now, selected).error)
    row.pickTime(LocalTime.of(10, 0))
    assertEquals(tomorrow.atTime(10, 0).atZone(zone).toInstant().toEpochMilli(), row.bounds(zone).first)
    row.input("매주 금요일 주간 점검", now)
    assertEquals("weekly", row.repeatType)
    assertEquals("주간 점검", row.title)
  }

  @Test fun pickedValuesWinOverLaterTypingAndSurviveActivityRestoration() {
    val row = draft("내일 오후 3시 회의")
    row.pickDate(selected.plusDays(2))
    row.pickTime(LocalTime.of(14, 0))
    row.pickEndDate(selected.plusDays(3))
    row.pickEndTime(LocalTime.of(9, 15))
    row.pickRepeat("monthly")
    val bytes = ByteArrayOutputStream()
    ObjectOutputStream(bytes).use { it.writeObject(row) }
    val restored = ObjectInputStream(ByteArrayInputStream(bytes.toByteArray())).use {
      it.readObject() as QuickEntryDraft
    }
    assertEquals(row.bounds(zone), restored.bounds(zone))
    restored.input("매일 오전 10시 고객 회의", now)
    assertEquals("고객 회의", restored.title)
    assertEquals(selected.plusDays(2), restored.date)
    assertEquals(LocalTime.of(14, 0), restored.time)
    assertEquals(selected.plusDays(3), restored.endDate)
    assertEquals(LocalTime.of(9, 15), restored.endTime)
    assertEquals("monthly", restored.repeatType)
  }

  @Test fun defaultEndCrossesMidnightAndManualInvalidEndCannotSave() {
    val row = draft("내일 23:30 배포")
    assertEquals(tomorrow.plusDays(1), row.endDate)
    assertEquals(LocalTime.of(0, 30), row.endTime)
    val (start, end) = row.bounds(zone)
    assertEquals(3_600_000L, end!! - start)
    row.pickEndDate(tomorrow)
    assertThrows(IllegalArgumentException::class.java) { row.bounds(zone) }
    row.pickEndTime(LocalTime.of(23, 45))
    assertEquals(900_000L, row.bounds(zone).second!! - start)
  }

  @Test fun manualEndDoesNotJumpToAnotherDayWhenTheStartChanges() {
    val row = draft("내일 23:30 점검")
    row.pickEndTime(LocalTime.of(0, 10))
    row.pickTime(LocalTime.of(22, 0))
    assertEquals(tomorrow.plusDays(1), row.endDate)
    assertEquals(LocalTime.of(0, 10), row.endTime)
    val (start, end) = row.bounds(zone)
    assertEquals(130 * 60_000L, end!! - start)
  }

  @Test fun inclusiveAllDayEndIsStoredAsExclusiveNextMidnight() {
    val row = draft("내일 출장")
    row.setAllDay(true)
    row.input("내일 오후 2시 출장", now)
    assertTrue(row.allDay)
    assertNull(row.time)
    assertEquals(tomorrow, row.endDate)
    assertEquals(tomorrow.atStartOfDay(zone).toInstant().toEpochMilli(), row.bounds(zone).first)
    row.pickEndDate(tomorrow.plusDays(1))
    assertEquals(tomorrow.plusDays(2).atStartOfDay(zone).toInstant().toEpochMilli(), row.bounds(zone).second)
    row.setAllDay(false)
    assertEquals(LocalTime.of(14, 0), row.time)
  }

  @Test fun seededTitleIsLiteralAndOriginalWithoutEndStaysOpen() {
    val row = draft("고객 미팅 한 시간 늦춰")
    assertEquals(60, row.shiftMinutes)
    assertThrows(IllegalArgumentException::class.java) { row.bounds(zone) }
    row.seed("오후 3시 고객 미팅", now.plusHours(2), null, false, "none", preserveOpenEnd = true)
    assertEquals("고객 미팅 한 시간 늦춰", row.source)
    assertNull(row.shiftMinutes)
    assertNull(row.endTime)
    assertNull(row.bounds(zone).second)
    row.input("오후 3시 고객 미팅 수정본", now)
    assertEquals("오후 3시 고객 미팅 수정본", row.title)
    assertEquals("고객 미팅 한 시간 늦춰", row.source)
    assertEquals(now.plusHours(2).toLocalTime(), row.time)
    row.pickEndTime(LocalTime.of(17, 0))
    assertNotNull(row.bounds(zone).second)
  }

  @Test fun seededEndTracksOriginalDurationAndAllDayUsesCivilDatesAcrossDst() {
    val row = QuickEntryDraft(null, now)
    row.seed("회의", now.plusDays(1), now.plusDays(1).plusMinutes(25), false, "none")
    row.pickTime(LocalTime.of(14, 40))
    assertEquals(LocalTime.of(15, 5), row.endTime)
    val ny = ZoneId.of("America/New_York")
    val shortDay = LocalDate.of(2027, 3, 14)
    row.seed("출장", shortDay.atStartOfDay(ny), shortDay.plusDays(1).atStartOfDay(ny), true, "none")
    assertEquals(shortDay, row.endDate)
    val (start, finish) = row.bounds(ny)
    assertEquals(23 * 3_600_000L, finish!! - start)
  }

  @Test fun invalidOrCompoundSentenceDoesNotReusePreviousValidTime() {
    val row = draft("내일 오후 3시 미팅")
    for (text in listOf("내일 오후 3시 모레 오후 4시 미팅", "내일 14:00~17:00 업무",
      "2026년 2월 30일 오후 3시 미팅", "내일 오후 13시 미팅", "내일 오후 3시 미팅 취소", "오늘 오전 9시 회의")) {
      row.input(text, now)
      assertNotNull(text, row.error)
      assertThrows(IllegalArgumentException::class.java) { row.bounds(zone) }
    }
    row.pickDate(tomorrow)
    assertNull(row.error)
    assertEquals(LocalTime.of(9, 0), row.time)
    assertEquals(tomorrow.atTime(9, 0).atZone(zone).toInstant().toEpochMilli(), row.bounds(zone).first)
  }
}
