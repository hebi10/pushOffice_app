package expo.modules.pushoffice

import org.junit.Assert.*
import org.junit.Test

class InboxWidgetDraftTest {
  private val available = setOf("a", "b", "c", "d", "e")

  @Test fun newWidgetStartsEmptyAndOnlyAcceptsFourDifferentAllowedApps() {
    val draft = InboxWidgetDraft(emptyList(), available)
    assertFalse(draft.canSave)
    draft.add("not.allowed")
    assertTrue(draft.packages.isEmpty())
    draft.add("c")
    assertTrue(draft.canSave)
    listOf("a", "c", "b", "d", "e").forEach(draft::add)
    assertEquals(listOf("c", "a", "b", "d"), draft.packages)
    draft.remove("b")
    draft.add("e")
    assertEquals(listOf("c", "a", "d", "e"), draft.packages)
  }

  @Test fun movingSwapsOnlyNeighboursAndCancellingLeavesTheSourceUntouched() {
    val saved = mutableListOf("a", "b", "c")
    val draft = InboxWidgetDraft(saved, available)
    draft.move("a", -1)
    draft.move("c", 1)
    assertEquals(listOf("a", "b", "c"), draft.packages)
    draft.move("c", -1)
    assertEquals(listOf("a", "c", "b"), draft.packages)
    draft.move("a", 1)
    draft.remove("b")
    assertEquals(listOf("c", "a"), draft.packages)
    assertEquals(listOf("a", "b", "c"), saved)
  }

  @Test fun recreationKeepsTheDraftOrderAndRevalidatesInstalledAllowedApps() {
    val draft = InboxWidgetDraft(listOf("c", "c", "removed", "d", "b"), available)
    assertEquals(listOf("c", "d", "b"), draft.packages)
    val restored = InboxWidgetDraft(draft.packages, setOf("b", "c"))
    assertEquals(listOf("c", "b"), restored.packages)
    val disabled = InboxWidgetDraft(restored.packages, emptySet())
    assertTrue(disabled.packages.isEmpty())
    assertFalse(disabled.canSave)
  }

  @Test fun saveOnlySucceedsWhenTheChosenWidgetIsStillBoundAndTheWriteSucceeded() {
    val draft = InboxWidgetDraft(listOf("a", "b"), available)
    val stored = mutableMapOf<Int, List<String>>()
    fun save(ids: List<Int>) = draft.submit(7, ids,
      save = { id, apps -> stored.put(id, apps); true }, pin = { error("Unexpected pin request") })
    assertEquals(InboxWidgetResult.FAILED, save(listOf(3)))
    assertTrue(stored.isEmpty())
    assertEquals(InboxWidgetResult.FAILED, draft.submit(7, listOf(7), { _, _ -> false }, { true }))
    draft.move("b", -1)
    assertEquals(InboxWidgetResult.SAVED, save(listOf(3, 7)))
    assertEquals(mapOf(7 to listOf("b", "a")), stored)
  }

  @Test fun pinningNeverSignalsASavedWidgetAndCannotProceedWithoutASelection() {
    val draft = InboxWidgetDraft(emptyList(), available)
    val requests = mutableListOf<List<String>>()
    fun request(supported: Boolean) = draft.submit(null, emptyList(),
      save = { _, _ -> error("Unexpected save") }, pin = { requests.add(it); supported })
    assertEquals(InboxWidgetResult.FAILED, request(true))
    assertTrue(requests.isEmpty())
    draft.add("b")
    assertEquals(InboxWidgetResult.MANUAL, request(false))
    assertEquals(InboxWidgetResult.REQUESTED, request(true))
    assertEquals(listOf(listOf("b"), listOf("b")), requests)
  }

  @Test fun launcherAliasOnlyAllowsARealWidgetAndIgnoresInternalModes() {
    fun viaAlias(id: Int, configure: Boolean) = InboxWidgetEntry.resolve(
      internal = false, configure = configure, pin = true, manage = true, edit = true,
      id = id, ids = listOf(7))
    assertNull(viaAlias(8, true))
    assertNull(viaAlias(7, false))
    assertEquals(InboxWidgetEntry.EDIT, viaAlias(7, true))
  }

  @Test fun appCanRequestPinningOrManagementWithoutAnIdButEditingRequiresAnExistingWidget() {
    fun viaApp(id: Int = 0, pin: Boolean = false, manage: Boolean = false, edit: Boolean = false) =
      InboxWidgetEntry.resolve(internal = true, configure = false, pin = pin, manage = manage,
        edit = edit, id = id, ids = listOf(7))
    assertEquals(InboxWidgetEntry.PIN, viaApp(pin = true))
    assertEquals(InboxWidgetEntry.MANAGE, viaApp(manage = true))
    assertEquals(InboxWidgetEntry.EDIT, viaApp(id = 7, edit = true))
    assertNull(viaApp(id = 8, edit = true))
    assertNull(viaApp())
  }
}
