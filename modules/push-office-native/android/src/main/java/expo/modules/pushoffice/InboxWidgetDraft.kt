package expo.modules.pushoffice

/** Neither editing nor restoring this list writes widget settings. */
internal class InboxWidgetDraft(saved: List<String>, private val available: Set<String>) {
  var packages = saved.filter { it in available }.distinct().take(InboxWidgetPolicy.MAX_APPS)
    private set
  val canSave get() = InboxWidgetPolicy.valid(packages, available)

  fun add(pkg: String) {
    val next = packages + pkg
    if (InboxWidgetPolicy.valid(next, available)) packages = next
  }

  fun move(pkg: String, step: Int) {
    val from = packages.indexOf(pkg)
    if (from < 0 || step !in -1..1 || from + step !in packages.indices) return
    packages = packages.toMutableList().apply { add(from + step, removeAt(from)) }
  }

  fun remove(pkg: String) { packages = packages - pkg }

  fun submit(id: Int?, ids: List<Int>, save: (Int, List<String>) -> Boolean,
    pin: (List<String>) -> Boolean): InboxWidgetResult = when {
    !canSave -> InboxWidgetResult.FAILED
    id == null -> if (pin(packages)) InboxWidgetResult.REQUESTED else InboxWidgetResult.MANUAL
    id > 0 && id in ids && save(id, packages) -> InboxWidgetResult.SAVED
    else -> InboxWidgetResult.FAILED
  }
}

internal enum class InboxWidgetResult { SAVED, REQUESTED, MANUAL, FAILED }

internal enum class InboxWidgetEntry {
  PIN, MANAGE, EDIT;

  companion object {
    fun resolve(internal: Boolean, configure: Boolean, pin: Boolean, manage: Boolean, edit: Boolean,
      id: Int, ids: List<Int>): InboxWidgetEntry? = when {
      internal && pin -> PIN
      internal && manage -> MANAGE
      (configure || (internal && edit)) && id > 0 && id in ids -> EDIT
      else -> null
    }
  }
}
