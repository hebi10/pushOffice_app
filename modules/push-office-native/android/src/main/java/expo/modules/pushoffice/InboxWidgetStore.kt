package expo.modules.pushoffice

import android.content.Context
import org.json.JSONArray

/** Private per-widget order and tap keys. No notification data or pending pin choices. */
internal object InboxWidgetStore {
  private fun prefs(context: Context) =
    context.getSharedPreferences("push_office_inbox_widgets_v1", Context.MODE_PRIVATE)

  fun slots(context: Context, id: Int): List<InboxWidgetSlot> {
    val raw = prefs(context).getString(id.toString(), null) ?: return emptyList()
    return runCatching {
      val rows = JSONArray(raw)
      require(rows.length() in 1..InboxWidgetPolicy.MAX_APPS)
      List(rows.length()) { index ->
        val entry = rows.getJSONArray(index)
        InboxWidgetSlot(entry.getString(0), entry.getString(1).also { require(it.isNotBlank()) })
      }
    }.getOrElse { emptyList() }
  }

  private fun encode(packages: List<String>): String = JSONArray().apply {
    for (pkg in packages) put(JSONArray().put(pkg).put(InboxWidgetSlot(pkg).key))
  }.toString()

  fun write(context: Context, id: Int, packages: List<String>): Boolean =
    prefs(context).edit().putString(id.toString(), encode(packages)).commit()

  fun delete(context: Context, ids: IntArray) {
    val edit = prefs(context).edit()
    ids.forEach { edit.remove(it.toString()) }
    edit.apply()
  }

  fun restore(context: Context, old: IntArray, new: IntArray) {
    // Read before writing, since a restored ID can overlap another original ID.
    val snapshot = old.zip(new).map { (from, to) -> to to slots(context, from).map { it.packageName } }
    val edit = prefs(context).edit()
    old.forEach { edit.remove(it.toString()) }
    snapshot.forEach { (id, packages) ->
      if (packages.isNotEmpty()) edit.putString(id.toString(), encode(packages))
    }
    edit.apply()
  }
}
