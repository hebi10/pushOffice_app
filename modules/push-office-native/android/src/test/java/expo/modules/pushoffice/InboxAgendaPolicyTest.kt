package expo.modules.pushoffice

import java.time.Instant
import java.time.ZonedDateTime
import org.junit.Assert.*
import org.junit.Test

class InboxAgendaPolicyTest {
  private val now = ZonedDateTime.parse("2026-12-20T14:00+09:00[Asia/Seoul]")
  private fun at(local: String) = Instant.parse(local + "+09:00").toEpochMilli()
  private fun event(id: String, at: Long) = ScheduleRecord(id, "local", "event", id, at,
    createdAt = 1, updatedAt = 1, anchorZone = "Asia/Seoul", sourceText = "알림 원문",
    notes = "개인 메모", location = "주소", meetingUrl = "https://example.org")

  @Test fun windowsIncludeLocalMidnightAndStopBeforeTheNextUnselectedDay() {
    val rows = listOf(
      event("어제", at("2026-12-19T23:59:59")),
      event("오늘", at("2026-12-20T00:00:00")),
      event("3일", at("2026-12-22T23:59:59")),
      event("7일", at("2026-12-23T00:00:00")),
      event("14일", at("2027-01-02T23:59:59")),
      event("범위 밖", at("2027-01-03T00:00:00"))
    )
    fun titles(days: Int) = InboxAgendaWindow(now, days)
      .events(rows.reversed(), rows.map { it.id }.toSet()).map { it.title }
    assertEquals(listOf("오늘"), titles(1))
    assertEquals(listOf("오늘", "3일"), titles(3))
    assertEquals(listOf("오늘", "3일", "7일"), titles(7))
    assertEquals(listOf("오늘", "3일", "7일", "14일"), titles(14))
  }

  @Test fun storedSourcesIncludeDetachedEventsButExcludeManualCompletedAndSkippedOccurrences() {
    val first = at("2026-12-20T10:00:00")
    val skipped = at("2026-12-21T10:00:00")
    val last = at("2026-12-22T10:00:00")
    val series = event("반복", at("2026-12-01T10:00:00")).copy(repeatType = "daily",
      excludedStarts = listOf(skipped))
    val moved = event("변경", at("2026-12-21T11:00:00")).copy(originId = "반복", originAt = skipped)
    val done = event("완료", first).copy(completedAt = first)
    val memo = event("메모 전환", at("2026-12-20T00:00:00")).copy(isAllDay = true)
    val manual = event("직접 입력", skipped)
    val events = InboxAgendaWindow(now, 3).events(listOf(moved, series, done, memo, manual),
      setOf("반복", "완료", "메모 전환"))
    assertEquals(listOf("메모 전환", "반복", "변경", "반복"), events.map { it.id })
    assertEquals(listOf("12/20 종일", "12/20 10:00", "12/21 11:00", "12/22 10:00"), events.map { it.time })
    assertEquals(listOf(null, first, null, last), events.map { it.occurrenceAt })
    assertTrue(events.all { it.location == null })
  }

  @Test fun localDateBoundariesAndRecurrenceAnchorSurviveDaylightSaving() {
    val local = ZonedDateTime.parse("2027-03-14T15:00-04:00[America/New_York]")
    val rows = listOf(
      event("기준 시간대", at("2027-03-11T20:00:00")).copy(repeatType = "daily"),
      event("다음날", Instant.parse("2027-03-15T04:00:00Z").toEpochMilli())
    )
    val events = InboxAgendaWindow(local, 1).events(rows, setOf("기준 시간대", "다음날"))
    assertEquals(listOf("3/14 07:00"), events.map { it.time })
  }

  @Test fun invalidDurationsAndAmbiguousTimesCannotBeSaved() {
    for (days in listOf(-1, 0, 2, 4, 15, 90)) {
      assertThrows(IllegalArgumentException::class.java) { InboxAgendaSettings(days = days) }
    }
    for (time in listOf("", "8:00", "09:60", "24:00", "10:00:00")) {
      assertThrows(IllegalArgumentException::class.java) { InboxAgendaSettings(time = time) }
    }
  }

  @Test fun pushIsIndependentOfDailyBriefingButNeedsBothOptInAndMasterSwitch() {
    val defaults = InboxAgendaSettings()
    assertNull(defaults.reserve(now, true, null))
    val opted = defaults.copy(enabled = true)
    val first = requireNotNull(opted.reserve(now, true, null))
    assertEquals(at("2026-12-21T09:00:00"), first.at)
    assertNotEquals("briefing", first.kind)
    assertNull(opted.reserve(now, false, first))
    assertNull(defaults.reserve(now, true, first))
    assertEquals(first, opted.reserve(now.plusDays(1), true, first))
    val edited = opted.copy(time = "15:35").reserve(now, true, first)!!
    assertEquals(at("2026-12-20T15:35:00"), edited.at)
    assertNotEquals(first.token, edited.token)
    assertNotEquals(first.token, opted.copy(days = 3).reserve(now, true, first)!!.token)
    val stale = opted.reserve(now.plusDays(2), true, first)!!
    assertEquals(at("2026-12-23T09:00:00"), stale.at)
    assertNotEquals(first.token, stale.token)
  }

  @Test fun dailyReservationUsesDeviceClockAfterTravelAndReturnsToChosenTimeAfterDstGap() {
    val prefs = InboxAgendaSettings(enabled = true, time = "02:30")
    val seoul = prefs.reserve(now, true, null)!!
    val abroad = ZonedDateTime.parse("2026-12-20T00:00-05:00[America/New_York]")
    val moved = prefs.reserve(abroad, true, seoul)!!
    assertEquals(Instant.parse("2026-12-20T07:30:00Z").toEpochMilli(), moved.at)
    assertNotEquals(seoul.version, moved.version)
    val afterGap = ZonedDateTime.parse("2027-03-14T04:00-04:00[America/New_York]")
    assertEquals(Instant.parse("2027-03-15T06:30:00Z").toEpochMilli(), prefs.reserve(afterGap, true, null)!!.at)
  }

  @Test fun blankDaysAreSilentAndOnlyConfirmedTitlesAndPendingCountLeaveTheStore() {
    val empty = InboxAgendaSnapshot(1, true, "09:00", 0, emptyList())
    assertNull(empty.notification())
    val candidates = empty.copy(pending = 2).notification()!!
    assertEquals("오늘 검토할 일정 후보 2건", candidates.first)
    assertTrue(candidates.second.contains("저장한 일정 0건"))
    val scheduled = event("진료", at("2026-12-20T10:00:00"))
    val snapshot = empty.copy(pending = 2, events = InboxAgendaWindow(now, 1).events(listOf(scheduled), setOf("진료")))
    val message = snapshot.notification()!!
    assertTrue(message.second.contains("12/20 10:00 진료"))
    assertTrue(message.second.contains("2건"))
    val payload = snapshot.toMap()
    assertEquals(2, payload["pending"])
    assertEquals(listOf(mapOf("id" to "진료", "title" to "진료", "time" to "12/20 10:00",
      "occurrenceAt" to null)), payload["events"])
    for (privateValue in listOf("알림 원문", "개인 메모", "주소", "https://example.org")) {
      assertFalse(message.toString().contains(privateValue))
      assertFalse(payload.toString().contains(privateValue))
    }
  }
}
