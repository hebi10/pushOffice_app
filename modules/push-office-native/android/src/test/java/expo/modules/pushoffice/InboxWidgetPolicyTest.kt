package expo.modules.pushoffice

import org.junit.Assert.*
import org.junit.Test

class InboxWidgetPolicyTest {
  private val selected = listOf("com.mail", "com.work", "com.news", "com.chat")
  private val available = (selected + "com.other").toSet()
  private val saved = selected.map { InboxWidgetSlot(it) }

  @Test fun onlyOneToFourDistinctEligibleAppsCanBeSaved() {
    assertTrue(InboxWidgetPolicy.valid(selected.take(1), available))
    assertTrue(InboxWidgetPolicy.valid(selected.reversed(), available))
    assertFalse(InboxWidgetPolicy.valid(emptyList(), available))
    assertFalse(InboxWidgetPolicy.valid(selected + "com.other", available))
    assertFalse(InboxWidgetPolicy.valid(listOf("com.mail", "com.mail"), available))
    assertFalse(InboxWidgetPolicy.valid(selected, available - "com.work"))
  }

  @Test fun resizingOnlyHidesTheTailAndKeepsEachOriginalSlot() {
    // AOSP Launcher3 on the API 35 Pixel 6 profile, measured at 2.625 px/dp.
    listOf(67, 146, 224, 303).forEachIndexed { index, width ->
      assertEquals(saved.take(index + 1), InboxWidgetPolicy.visible(saved, available, width))
    }
    val widths = listOf(250, 180, 120, 48, 250)
    val counts = listOf(4, 3, 2, 1, 4)
    widths.zip(counts).forEach { (width, count) ->
      assertEquals(saved.take(count), InboxWidgetPolicy.visible(saved, available, width))
    }
    assertEquals(saved.take(2), InboxWidgetPolicy.visible(saved.take(2), available, 360))
    assertEquals(saved, InboxWidgetPolicy.visible(saved, available, 0))
  }

  @Test fun missingAppsTurnIntoSettingsWithoutShiftingNeighboringButtons() {
    assertEquals(listOf(null), InboxWidgetPolicy.visible(emptyList(), available, 260))
    assertEquals(listOf(saved[0], null, saved[2]),
      InboxWidgetPolicy.visible(saved, available - "com.work", 180))
    assertEquals(listOf(null), InboxWidgetPolicy.visible(saved, emptySet(), 48))
  }

  @Test fun oldWrongOrForgedButtonsCannotOpenAnInbox() {
    val tapKey = saved[1].key
    val otherWidget = selected.map { InboxWidgetSlot(it) }
    val edited = selected.reversed().map { InboxWidgetSlot(it) }
    assertEquals("com.work", InboxWidgetPolicy.target(saved, available, 1, tapKey))
    assertNull(InboxWidgetPolicy.target(saved, available, 0, tapKey))
    assertNull(InboxWidgetPolicy.target(saved, available, 4, tapKey))
    assertNull(InboxWidgetPolicy.target(saved, available, -1, tapKey))
    assertNull(InboxWidgetPolicy.target(saved, available, 1, null))
    assertNull(InboxWidgetPolicy.target(saved, available, 1, "forged"))
    assertNull(InboxWidgetPolicy.target(saved, available - "com.work", 1, tapKey))
    assertNull(InboxWidgetPolicy.target(otherWidget, available, 1, tapKey))
    assertNull(InboxWidgetPolicy.target(edited, available, 1, tapKey))
  }

  @Test fun aPinResultMustReferToANewUnconfiguredWidgetInThisProvider() {
    assertTrue(InboxWidgetPolicy.acceptPin(21, listOf(20), listOf(20, 21), emptyList()))
    assertFalse(InboxWidgetPolicy.acceptPin(0, emptyList(), listOf(0), emptyList()))
    assertFalse(InboxWidgetPolicy.acceptPin(20, listOf(20), listOf(20, 21), emptyList()))
    assertFalse(InboxWidgetPolicy.acceptPin(21, listOf(20), listOf(20), emptyList()))
    assertFalse(InboxWidgetPolicy.acceptPin(21, listOf(20), listOf(20, 21), selected))
  }
}
