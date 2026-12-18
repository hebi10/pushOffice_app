package expo.modules.pushoffice

import java.util.UUID

// Each saved slot has its own capability. Reordering, copying or replacing a
// widget must never let an older button open the newly assigned application.
internal class InboxWidgetSlot(val packageName: String, val key: String = UUID.randomUUID().toString())

internal object InboxWidgetPolicy {
  const val MAX_APPS = 4
  // Hosts report dp, not grid spans. Allow space between 48dp touch targets so a
  // typical two-cell widget (about 146dp) does not unexpectedly show three apps.
  private const val CELL_DP = 70

  fun valid(packages: List<String>, available: Set<String>): Boolean =
    packages.size in 1..MAX_APPS && packages.distinct().size == packages.size && available.containsAll(packages)

  fun visible(slots: List<InboxWidgetSlot>, available: Set<String>, widthDp: Int): List<InboxWidgetSlot?> {
    val count = if (widthDp > 0) ((widthDp + CELL_DP / 2) / CELL_DP).coerceIn(1, MAX_APPS) else MAX_APPS
    return slots.take(count).map { it.takeIf { slot -> slot.packageName in available } }
      .ifEmpty { listOf(null) }
  }

  fun target(slots: List<InboxWidgetSlot>, available: Set<String>, index: Int, key: String?): String? =
    slots.getOrNull(index)?.takeIf { it.key == key && it.packageName in available }?.packageName

  fun acceptPin(id: Int, previous: List<Int>, active: List<Int>, configured: List<String>): Boolean =
    id > 0 && id !in previous && id in active && configured.isEmpty()
}
