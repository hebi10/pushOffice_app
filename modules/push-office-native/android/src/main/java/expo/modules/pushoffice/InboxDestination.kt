package expo.modules.pushoffice

import android.content.Context
import android.database.sqlite.SQLiteDatabase

/** Resolve a home item or a widget against the same retained archive as InboxStore.snapshot. */
internal object InboxDestination {
  fun locate(context: Context, packageName: String, itemId: String?): Map<String, Any?> = ScheduleSerial.withLock {
    ScheduleStore(context).use { store ->
      val db = store.writableDatabase
      val settings = InboxSettings.reconcile(context, db)
      resolve(db, settings, NotificationSuggestionStore.accessGranted(context), packageName, itemId,
        installed = { InboxWidgets.available(context).any { it.packageName == packageName } }) {
        val pm = context.packageManager
        runCatching { pm.getApplicationInfo(packageName, 0).loadLabel(pm).toString() }
          .getOrNull()?.takeIf { it.isNotBlank() } ?: packageName
      }
    }
  }

  fun resolve(db: SQLiteDatabase, settings: InboxSettings, granted: Boolean, pkg: String, itemId: String?,
    installed: () -> Boolean = { true }, appLabel: () -> String): InboxRow {
    val active = granted && settings.session != null
    val grouping = settings.preferredConversations
    if (!active || !grouping) InboxRoomView.clear()
    fun result(status: String, name: String = pkg, canGroup: Boolean = false, page: Int = 1) =
      mapOf<String, Any?>("status" to status, "packageName" to pkg, "name" to name,
        "canGroup" to canGroup, "groupingEnabled" to grouping, "page" to page)
    if (!active) return result("inactive")

    fun hasRooms() = InboxConversation.isMessenger(pkg) || db.rawQuery(
      "SELECT 1 FROM inbox_items WHERE packageName=? AND roomKey IS NOT NULL LIMIT 1", arrayOf(pkg)
    ).use { it.moveToFirst() }

    // A widget can open an empty app, but only while the app is still selected for capture.
    if (itemId == null) {
      if (pkg !in settings.packages || !installed()) return result("unavailable")
      return result("ready", appLabel(), hasRooms())
    }

    val sql = "SELECT rowid,receivedAt,sourceApp,roomKey,roomName FROM inbox_items WHERE packageName=? AND id=?"
    return db.rawQuery(sql, arrayOf(pkg, itemId)).use { row ->
      if (!row.moveToFirst()) return result("missing", appLabel(), hasRooms())
      // A display name alone is never a safe direct link, even with just one match today.
      val stored: String? = row.getString(3)
      val room = stored?.takeIf { grouping && it.isNotBlank() && !it.startsWith("name:") }
      val page = InboxQuery.pageOf(db, pkg, room, row.getLong(1), row.getLong(0))
      val ready = result("ready", row.getString(2), stored != null || hasRooms(), page) + ("itemId" to itemId)
      if (room == null) ready else ready + mapOf("roomKey" to room, "roomName" to row.getString(4))
    }
  }
}
