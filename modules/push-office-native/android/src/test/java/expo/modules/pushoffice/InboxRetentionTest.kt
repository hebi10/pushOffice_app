package expo.modules.pushoffice

import org.junit.Assert.*
import org.junit.Test

class InboxRetentionTest {
  private val now = 1_900_000_000_000L
  private val edge = now - 7 * 86_400_000L
  private val expired = InboxRetention.Row(1, "first", edge, 10, "pending")
  private val recent = InboxRetention.Row(2, "second", edge + 1, 20, "memo")
  private val sameTime = InboxRetention.Row(3, "third", edge + 1, 30, "pending")
  private val rows = listOf(expired, recent, sameTime)

  @Test fun existingGrantsDoNotExpandWhenOnlyFiltersOrLimitsAreChanged() {
    val legacy = InboxSettings("older", setOf("test"), emptySet(), 7, now)
    assertFalse(legacy.images)
    assertFalse(legacy.conversations)
    assertTrue(legacy.preferredImages)
    assertTrue(legacy.preferredConversations)
    val suggested = mapOf("images" to true, "conversations" to true)
    val unrelated = legacy.startSession(true, suggested, now)
    assertFalse(unrelated.images)
    assertFalse(unrelated.conversations)
    val confirmed = unrelated.startSession(true, suggested + ("optionsConfirmed" to true), now)
    assertTrue(confirmed.images)
    assertTrue(confirmed.conversations)
  }

  @Test fun stoppingRequiresConsentAgainAndKeepsExplicitPhotoOptOut() {
    val local = InboxSettings(null, setOf("test"), emptySet(), 7, Long.MAX_VALUE)
    val choices = mapOf("images" to false, "conversations" to true, "optionsConfirmed" to true)
    val active = local.startSession(true, choices, now)
    assertFalse(active.images)
    assertTrue(active.conversations)
    val stopped = active.startSession(false, emptyMap(), now)
    assertFalse(stopped.images)
    assertFalse(stopped.conversations)
    assertFalse(stopped.optionsConfirmed)
    assertFalse(stopped.preferredImages)
    assertTrue(stopped.preferredConversations)
    val resumed = stopped.startSession(true, choices, now)
    assertFalse(resumed.images)
    assertTrue(resumed.conversations)
  }

  private fun plan(days: Int, mb: Int, bytes: Long, records: List<InboxRetention.Row> = rows,
    disable: Boolean = false) = InboxRetention(days, mb).plan(now, bytes, disable, "session", records.asSequence())

  @Test fun expiryIncludesExactBoundaryAndNeverRoundsToMidnight() {
    for (days in listOf(7, 14, 30, 90, 180, 365)) {
      val end = now - days * 86_400_000L
      val result = plan(days, 0, 60, listOf(expired.copy(receivedAt = end), recent.copy(receivedAt = end + 1)))
      assertEquals(1, result.count)
      assertEquals(1, result.pending)
    }
    assertThrows(IllegalArgumentException::class.java) { InboxRetention(1, 0) }
    assertThrows(IllegalArgumentException::class.java) { InboxRetention(0, -1) }
  }

  @Test fun quotaOnlyDropsTheSmallestOldestPrefixNeeded() {
    for (mb in listOf(10, 50, 100, 500)) {
      val limit = mb * 1_000_000L
      assertEquals(0, plan(0, mb, limit).count)
      assertEquals(1, plan(0, mb, limit + 1).count)
      val result = plan(0, mb, limit + 30)
      assertEquals(2, result.count)
      assertEquals(2L, result.last?.rowId)
      assertEquals(1, result.pending)
    }
  }

  @Test fun expiredRowsCountTowardSpaceFreedAndExpiredMemosOnlyLoseTheNotification() {
    assertEquals(1, plan(7, 10, 10_000_010).count)
    assertEquals(2, plan(7, 10, 10_000_011).count)
    assertEquals(0, plan(7, 0, 20, listOf(expired.copy(state = "memo"))).pending)
  }

  @Test fun unlimitedNeverExpiresButStoppingStillClearsEverything() {
    assertEquals(0, plan(0, 0, 6_000_000_000L).count)
    val stop = plan(0, 0, 60, disable = true)
    assertEquals(3, stop.count)
    assertEquals(2, stop.pending)
  }

  @Test fun equalCountsCannotHideASubstitutionOrNewlyOrganizedRecord() {
    val original = plan(7, 0, 60)
    assertEquals(original.token, plan(7, 0, 60).token)
    assertNotEquals(original.token, plan(7, 0, 60, listOf(expired.copy(id = "different"))).token)
    assertNotEquals(original.token, plan(7, 0, 60, listOf(expired.copy(state = "ignore"))).token)
    assertNotEquals(original.token, plan(7, 10, 60).token)
  }
}
