package expo.modules.pushoffice

import org.junit.Assert.*
import org.junit.Test

class InboxAgendaWidgetLayoutTest {
  @Test fun shortWidgetsAlwaysLeaveRoomForTheFirstScheduleAndSummary() {
    for ((height, rows) in listOf(110 to 1, 160 to 2, 208 to 3, 350 to 3)) {
      val size = InboxAgendaWidgetLayout(250, height, 1f)
      assertEquals(rows, size.rows)
      assertTrue(2 * size.padding + 48 * (1 + size.rows) <= height)
    }
  }

  @Test fun narrowWidgetsAndLargeTextKeepTheTimeSeparateFromTheTitle() {
    for (size in listOf(InboxAgendaWidgetLayout(146, 110, 1f), InboxAgendaWidgetLayout(250, 160, 2f))) {
      assertTrue(size.stacked)
      assertFalse(size.showOpen)
    }
    val wide = InboxAgendaWidgetLayout(250, 160, 1f)
    assertFalse(wide.stacked)
    assertTrue(wide.showOpen)
  }
}
