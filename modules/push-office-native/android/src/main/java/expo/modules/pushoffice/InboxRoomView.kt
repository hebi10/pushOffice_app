package expo.modules.pushoffice

import android.database.Cursor
import android.database.sqlite.SQLiteDatabase

/**
 * Project older notifications into rooms only while browsing a single messenger.
 * Never rewrite the archive, its deduplication keys, byte accounting or photo links.
 */
internal object InboxRoomView {
  // Only opaque hashes for the most recent records survive refreshes. Titles, bodies,
  // account IDs and names stay out of the cache. A changed room mapping is applied
  // after the lookup, so a new namesake or an expired room immediately takes effect.
  private const val CACHE_LIMIT = 8192
  private val inferred = android.util.LruCache<String, String>(CACHE_LIMIT)
  fun clear() = inferred.evictAll()

  fun needsFallback(db: SQLiteDatabase, pkg: String): Boolean {
    fun has(predicate: String) = db.rawQuery(
      "SELECT 1 FROM inbox_items WHERE packageName=? AND $predicate LIMIT 1", arrayOf(pkg)
    ).use { it.moveToFirst() }
    return has("roomKey GLOB 'name:*'") || (has("roomKey IS NULL AND roomName IS NULL") &&
      (InboxConversation.isMessenger(pkg) || has("roomKey IS NOT NULL")))
  }

  // Look across the app, not just the search results. Filtering must never turn two
  // accounts/rooms with the same display name into a single apparent match.
  private fun aliases(db: SQLiteDatabase, pkg: String): Map<String, String> {
    val sql = """SELECT DISTINCT roomName, roomKey FROM inbox_items
      WHERE packageName=? AND roomKey IS NOT NULL AND roomName IS NOT NULL
      AND length(roomName) BETWEEN 1 AND 120"""
    val targets = mutableMapOf<String, String>()
    db.rawQuery(sql, arrayOf(pkg)).use { cursor ->
      while (cursor.moveToNext()) {
        val unscoped = InboxConversation.nameKey(pkg, cursor.getString(0))
        val key = cursor.getString(1)
        if (key == unscoped) continue
        val previous = targets.putIfAbsent(unscoped, key)
        if (previous != null && previous != key) targets[unscoped] = unscoped
      }
    }
    return targets
  }

  private class Group(val id: Long, val key: String?) {
    var count = 0
    var pending = 0
  }

  // A direct link must count the same inferred rows that become visible in a room.
  private inline fun forEachMatch(db: SQLiteDatabase, pkg: String, where: String, args: Array<String>,
    room: String?, visit: (Cursor, String?) -> Unit) {
    val targets = if (room == "") emptyMap() else aliases(db, pkg)
    val keys = mutableMapOf<String, String>()
    val filter = when (room) {
      null -> ""
      "" -> " AND roomKey IS NULL"
      else -> " AND (roomKey IS NULL OR roomKey GLOB 'name:*' OR roomKey=?)"
    }
    val values = if (room.isNullOrEmpty()) args else args + room
    val sql = """SELECT rowid,roomKey,roomName,state='pending',sourceApp,title,
      CASE WHEN roomKey IS NULL THEN body END, fingerprint FROM inbox_items WHERE $where$filter
      ORDER BY receivedAt DESC,rowid DESC"""
    db.rawQuery(sql, values).use { cursor ->
      while (cursor.moveToNext()) {
        val stored: String? = cursor.getString(1)
        val rawKey = if (stored != null || !cursor.isNull(2)) stored else {
          val fingerprint = cursor.getString(7)
          val cached = inferred.get(fingerprint)
          if (cached != null) cached.ifEmpty { null }
          else {
            val name = InboxConversation.fallback(pkg, cursor.getString(4), cursor.getString(5), cursor.getString(6))
            val derived = name?.let { keys.getOrPut(it) { InboxConversation.nameKey(pkg, it) } }
            if (cursor.position < CACHE_LIMIT) inferred.put(fingerprint, derived.orEmpty())
            derived
          }
        }
        val key = rawKey?.let { targets[it] ?: it }
        if (room == null || key.orEmpty() == room) visit(cursor, key)
      }
    }
  }

  fun count(db: SQLiteDatabase, pkg: String, where: String, args: Array<String>, room: String): Int {
    var matches = 0
    forEachMatch(db, pkg, where, args, room) { _, _ -> matches++ }
    return matches
  }

  fun read(db: SQLiteDatabase, pkg: String, where: String, args: Array<String>, room: String?,
    requested: Int, size: Int, direction: String?, anchorRowId: Long?, item: (Cursor) -> InboxRow): InboxQuery.Page {
    val groups = linkedMapOf<String?, Group>()
    // A projection must count every match, but only one page on either side of
    // the anchor is ever needed. Stop overwriting the ring once both sides fit.
    val selected = LongArray(size * 2)
    var anchorRank = -1
    var matches = 0
    var roomPending = 0
    forEachMatch(db, pkg, where, args, room) { cursor, key ->
      val id = cursor.getLong(0)
      if (room == null) {
        val group = groups.getOrPut(key) { Group(id, key) }
        group.count++
        group.pending += cursor.getInt(3)
      } else {
        if (anchorRowId == id) anchorRank = matches
        val keep = when (direction) {
          null -> matches / size < requested
          "older" -> anchorRank >= 0 && matches - anchorRank in 1..size
          "newer" -> anchorRank < 0
          else -> anchorRank < 0 || matches - anchorRank < size
        }
        if (keep) selected[matches % selected.size] = id
        roomPending += cursor.getInt(3)
        matches++
      }
    }
    val total = if (room == null) groups.size else matches
    val window = InboxRoomWindow(total, size, requested, direction, anchorRank)
    val result = InboxQuery.Page(total, window.page, roomPending = roomPending,
      hasOlder = room != null && window.hasOlder, hasNewer = room != null && window.hasNewer,
      anchorMissing = window.anchorMissing)
    if (window.start == window.end) return result
    val visible = if (room == null) {
      groups.values.asSequence().drop(window.start).take(size).associateBy { it.id }
    } else {
      (window.start until window.end).associate { index ->
        val id = selected[index % selected.size]
        id to Group(id, room.takeIf { it.isNotEmpty() })
      }
    }
    // Only the visible page crosses the native bridge. No notification text is
    // interpolated into SQL or used as a route parameter.
    val ids = visible.keys.map { it.toString() }.toTypedArray()
    val placeholders = ids.joinToString(",") { "?" }
    val query = """SELECT rowid,* FROM inbox_items WHERE rowid IN ($placeholders)
      ORDER BY receivedAt DESC,rowid DESC"""
    val rows: List<InboxRow> = db.rawQuery(query, ids).use { cursor ->
      buildList {
        while (cursor.moveToNext()) {
          val group = visible.getValue(cursor.getLong(0))
          val original = item(cursor)
          // A name-only latest row may belong to an unambiguous, identified room.
          // Use the same key for navigation and counting without rewriting the archive.
          val row = when {
            group.key == null || original["roomKey"] == group.key -> original
            original["roomKey"] != null -> original + ("roomKey" to group.key)
            else -> {
              val label = InboxConversation.fallback(pkg, original["sourceApp"] as String,
                original["title"] as String, original["body"] as String)
              original + mapOf("roomKey" to group.key, "roomName" to label)
            }
          }
          add(if (room != null) row else mapOf("latest" to row, "count" to group.count,
            "pending" to group.pending, "hasRooms" to (group.key != null)))
        }
      }
    }
    return if (room == null) result.copy(groups = rows) else result.copy(items = rows)
  }
}
