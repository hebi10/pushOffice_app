package expo.modules.pushoffice

import java.time.Instant
import java.time.ZoneId
import org.junit.Assert.*
import org.junit.Test

class InboxRoomDatesTest {
  private fun range(from: String, through: String = from, zone: String = "Asia/Seoul") =
    requireNotNull(InboxRoomDates.read(mapOf("fromDay" to from, "throughDay" to through), ZoneId.of(zone)))

  @Test fun aSingleLocalDayAndAnInclusivePeriodUseNextMidnight() {
    val leapDay = range("2024-02-29")
    assertEquals(Instant.parse("2024-02-28T15:00:00Z").toEpochMilli(), leapDay.start)
    assertEquals(Instant.parse("2024-02-29T15:00:00Z").toEpochMilli(), leapDay.endExclusive)
    val newYear = range("2026-12-31", "2027-01-01")
    assertEquals(Instant.parse("2026-12-30T15:00:00Z").toEpochMilli(), newYear.start)
    assertEquals(Instant.parse("2027-01-01T15:00:00Z").toEpochMilli(), newYear.endExclusive)
  }

  @Test fun theEndBoundaryUsesTheOffsetAtNextMidnight() {
    val spring = range("2024-03-10", zone = "America/New_York")
    val autumn = range("2024-11-03", zone = "America/New_York")
    assertEquals(23 * 3_600_000L, spring.endExclusive - spring.start)
    assertEquals(25 * 3_600_000L, autumn.endExclusive - autumn.start)
  }

  @Test fun missingDatesLeaveSearchUnrestrictedButBadFiltersNeverBroadenResults() {
    assertNull(InboxRoomDates.read(emptyMap()))
    assertThrows(IllegalArgumentException::class.java) { InboxRoomDates.read(mapOf("fromDay" to "2026-12-18")) }
    assertThrows(IllegalArgumentException::class.java) { range("2026-12-20", "2026-12-18") }
    assertThrows(IllegalArgumentException::class.java) { range("2026-02-29") }
  }
}
