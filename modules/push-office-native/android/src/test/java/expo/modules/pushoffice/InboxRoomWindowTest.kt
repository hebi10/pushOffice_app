package expo.modules.pushoffice

import org.junit.Assert.*
import org.junit.Test

class InboxRoomWindowTest {
  private fun window(total: Int, direction: String? = null, rank: Int = -1, page: Int = 1) =
    InboxRoomWindow(total, 30, page, direction, rank)

  @Test fun normalPagesClampAtTheLastPageAndExposeBothEdges() {
    for (count in listOf(0, 1, 30)) {
      val page = window(count)
      assertEquals(0, page.start)
      assertEquals(count, page.end)
      assertFalse(page.hasOlder)
      assertFalse(page.hasNewer)
    }
    assertTrue(window(31).hasOlder)
    val middle = window(61, page = 2)
    assertEquals(30, middle.start)
    assertEquals(60, middle.end)
    assertTrue(middle.hasNewer)
    assertTrue(middle.hasOlder)
    val last = window(61, page = Int.MAX_VALUE)
    assertEquals(60, last.start)
    assertEquals(61, last.end)
    assertEquals(3, last.page)
    assertFalse(last.hasOlder)
    assertTrue(last.hasNewer)
  }

  @Test fun aroundIncludesItsAnchorAndFillsFromTheOtherSideAtEitherEnd() {
    assertEquals(15, window(61, "around", 30).start)
    assertEquals(45, window(61, "around", 30).end)
    assertEquals(0, window(61, "around", 2).start)
    assertEquals(30, window(61, "around", 2).end)
    assertEquals(31, window(61, "around", 60).start)
    assertEquals(61, window(61, "around", 60).end)
    assertEquals(1, window(1, "around", 0).end)
  }

  @Test fun neighborsExcludeAnchorAndNeverSkipToNewestWhenMoreThanOnePageAway() {
    val newer = window(100, "newer", 67)
    assertEquals(37, newer.start)
    assertEquals(67, newer.end)
    assertTrue(newer.hasNewer)
    val older = window(100, "older", 67)
    assertEquals(68, older.start)
    assertEquals(98, older.end)
    assertTrue(older.hasOlder)
    assertFalse(window(100, "newer", 0).hasNewer)
    assertFalse(window(100, "older", 99).hasOlder)
  }

  @Test fun missingAnchorDoesNotReturnAnUnrelatedPage() {
    for (direction in listOf("around", "newer", "older")) {
      val result = window(100, direction)
      assertTrue(result.anchorMissing)
      assertEquals(result.start, result.end)
      assertFalse(result.hasOlder)
      assertFalse(result.hasNewer)
    }
  }
}
