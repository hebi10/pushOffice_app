package expo.modules.pushoffice

import android.database.Cursor
import android.database.sqlite.SQLiteDatabase

internal typealias InboxRow = Map<String, Any?>

/** Filter in SQLite before paging. Neither the gallery bytes nor the deduplication key cross this bridge. */
internal object InboxQuery {
  private const val DEFAULT_SIZE = 30

  data class Page(
    val total: Int = 0, val page: Int = 1, val items: List<InboxRow> = emptyList(),
    val groups: List<InboxRow> = emptyList(), val memos: List<InboxRow> = emptyList(),
    val apps: List<InboxRow> = emptyList(), val roomPending: Int = 0,
    val hasOlder: Boolean = false, val hasNewer: Boolean = false, val anchorMissing: Boolean = false
  )

  private data class Anchor(val rowId: Long, val time: Long)

  private fun Cursor.row(): InboxRow = columnNames.mapIndexedNotNull { i, name ->
    when (name) {
      "rowid", "fingerprint", "byteSize", "matched", "pending", "rooms", "newest" -> null
      "hasImage" -> name to (getInt(i) != 0)
      else -> name to when (getType(i)) {
        Cursor.FIELD_TYPE_NULL -> null
        Cursor.FIELD_TYPE_INTEGER -> getLong(i)
        else -> getString(i)
      }
    }
  }.toMap()

  /** Rank in the unfiltered archive, including saved and ignored items and equal-time arrivals. */
  fun pageOf(db: SQLiteDatabase, pkg: String, room: String?, receivedAt: Long, rowId: Long): Int {
    val where = "packageName=? AND receivedAt>=? AND (receivedAt>? OR rowid>?)"
    val at = receivedAt.toString()
    val args = arrayOf(pkg, at, at, rowId.toString())
    val before = if (room != null && InboxRoomView.needsFallback(db, pkg)) {
      InboxRoomView.count(db, pkg, where, args, room)
    } else {
      val filter = if (room == null) "" else " AND roomKey=?"
      val values = if (room == null) args else args + room
      db.rawQuery("SELECT count(*) FROM inbox_items WHERE $where$filter", values).use {
        it.moveToFirst()
        it.getInt(0)
      }
    }
    return before / DEFAULT_SIZE + 1
  }

  fun read(db: SQLiteDatabase, query: Map<String, Any?>, grouping: Boolean = true): Page {
    val mode = query["mode"] as? String ?: return Page()
    require(mode in setOf("apps", "rooms", "items", "home", "memos"))
    val memo = mode == "memos"
    val table = if (memo) "inbox_memos" else "inbox_items"
    val conditions = mutableListOf<String>()
    val args = mutableListOf<String>()
    val source = query["source"] as? String
    val room = if (mode == "items") query["room"] as? String else null
    val byRoom = mode == "rooms" || room != null
    val direction = query["direction"] as? String
    if (direction != null) {
      if (room == null) return Page(anchorMissing = true)
      require(direction == "older" || direction == "newer" || direction == "around")
    }
    if (byRoom && (!grouping || source.isNullOrEmpty())) return Page(anchorMissing = direction != null)
    if (source != null) {
      conditions.add("packageName=?")
      args.add(source)
    }
    if (mode == "home") {
      conditions.add("state='pending'")
      val kind = query["filter"] as? String
      if (kind != null && kind != "all") {
        conditions.add("kind=?")
        args.add(kind)
      }
      (query["agendaDays"] as? Number)?.toInt()?.let { days ->
        require(kind == "schedule" && days in setOf(1, 3, 7, 14))
        val window = InboxAgendaWindow(java.time.ZonedDateTime.now(), days)
        val (filter, values) = InboxAgenda.candidateFilter(window)
        conditions.add(filter)
        args.addAll(values)
      }
    }
    if (!memo && query["photos"] == true) conditions.add("hasImage=1")
    if (room != null) InboxRoomDates.read(query)?.let { dates ->
      conditions.add("receivedAt>=? AND receivedAt<?")
      args.add(dates.start.toString())
      args.add(dates.endExclusive.toString())
    }
    val search = (query["search"] as? String)?.trim().orEmpty()
    if (search.isNotEmpty()) {
      val fields = listOf("sourceApp","packageName","title","body") + if (memo) emptyList() else listOf("roomName")
      conditions.add(fields.joinToString(" OR ", "(", ")") { "instr(lower($it),lower(?))>0" })
      fields.forEach { args.add(search) }
    }
    val size = (query["size"] as? Number)?.toInt()?.takeIf { it in setOf(10,DEFAULT_SIZE,50,100,200) } ?: DEFAULT_SIZE
    val requestedPage = ((query["page"] as? Number)?.toInt() ?: 1).coerceAtLeast(1)
    val infer = byRoom && source != null && InboxRoomView.needsFallback(db, source)
    if (room != null && !infer) {
      if (room.isEmpty()) conditions.add("roomKey IS NULL")
      else { conditions.add("roomKey=?"); args.add(room) }
    }
    val predicate = conditions.joinToString(" AND ")
    val where = if (predicate.isEmpty()) "" else " WHERE $predicate"
    val values = args.toTypedArray()
    // Resolve the opaque ID under the same filters. Inferred membership is checked
    // during projection, before returning any rows. No cursor or rowid crosses the bridge.
    val anchorId = query["anchorId"] as? String
    val anchor = if (direction == null || anchorId.isNullOrBlank()) null else db.rawQuery(
      "SELECT rowid,receivedAt FROM inbox_items$where AND id=?", values + anchorId
    ).use { if (it.moveToFirst()) Anchor(it.getLong(0), it.getLong(1)) else null }
    if (infer && source != null) {
      return InboxRoomView.read(db, source, predicate, values, room, requestedPage, size,
        direction, anchor?.rowId) { it.row() }
    }
    if (room != null) {
      return roomPage(db, " FROM inbox_items$where", values, requestedPage, size, direction, anchor)
    }
    val group = when (mode) {
      "apps" -> " GROUP BY packageName"
      "rooms" -> " GROUP BY roomKey"
      else -> ""
    }
    val from = " FROM $table$where$group"
    val total = db.rawQuery("SELECT count(*) FROM (SELECT 1$from)", values).use { it.moveToFirst(); it.getInt(0) }
    val page = requestedPage.coerceAtMost((total - 1).coerceAtLeast(0) / size + 1)
    val limit = " LIMIT $size OFFSET " + ((page - 1) * size)
    if (group.isNotEmpty()) {
      // SQLite selects bare columns from the unique maximum. Include rowid to break equal-time ties.
      val sql = """SELECT *, count(*) AS matched, sum(state='pending') AS pending,
        sum(roomKey IS NOT NULL) AS rooms, max(printf('%019d%019d',receivedAt,rowid)) AS newest
        $from ORDER BY newest DESC $limit"""
      val groups = db.rawQuery(sql,values).use { c ->
        buildList {
          while (c.moveToNext()) {
            val hasRooms = c.getInt(c.getColumnIndexOrThrow("rooms")) > 0
            val messenger = mode == "apps" && InboxConversation.isMessenger(c.getString(c.getColumnIndexOrThrow("packageName")))
            add(mapOf("latest" to c.row(),
              "count" to c.getInt(c.getColumnIndexOrThrow("matched")),
              "pending" to c.getInt(c.getColumnIndexOrThrow("pending")),
              "hasRooms" to (hasRooms || messenger)))
          }
        }
      }
      return Page(total,page,groups=groups)
    }
    val time = if (memo) "createdAt" else "receivedAt"
    val rows = db.rawQuery("SELECT *$from ORDER BY $time DESC,rowid DESC $limit",values).use { c ->
      buildList { while (c.moveToNext()) add(c.row()) }
    }
    if (memo) return Page(total,page,memos=rows)
    val apps = if (mode != "home") emptyList() else db.rawQuery(
      "SELECT packageName, sourceApp, max(receivedAt) FROM inbox_items WHERE state='pending' GROUP BY packageName ORDER BY 3 DESC",
      null).use { c ->
      buildList { while (c.moveToNext()) add(mapOf("packageName" to c.getString(0), "name" to c.getString(1))) }
    }
    return Page(total,page,items=rows,apps=apps)
  }

  private fun roomPage(db: SQLiteDatabase, from: String, values: Array<String>, requested: Int,
    size: Int, direction: String?, anchor: Anchor?): Page {
    // Count only once for the full filter. The cursor constrains the rows, never the badges.
    val position = if (anchor == null) "-1" else "sum(receivedAt>? OR (receivedAt=? AND rowid>?))"
    val key = if (anchor == null) emptyArray<String>() else arrayOf(
      anchor.time.toString(), anchor.time.toString(), anchor.rowId.toString())
    val counts = "SELECT count(*),sum(state='pending'),$position$from"
    val (total, pending, rank) = db.rawQuery(counts, key + values).use {
      it.moveToFirst()
      Triple(it.getInt(0), it.getInt(1), it.getInt(2))
    }
    val window = InboxRoomWindow(total, size, requested, direction, rank)
    val result = Page(total, window.page, roomPending = pending, hasOlder = window.hasOlder,
      hasNewer = window.hasNewer, anchorMissing = window.anchorMissing)
    if (window.start == window.end) return result

    val newer = direction == "newer"
    val adjacent = newer || direction == "older"
    val order = if (newer) "ASC" else "DESC"
    // Read the nearest neighbors first. Bound the index scan by receivedAt even
    // when two notifications arrived in the same millisecond.
    val edge = when (direction) {
      "newer" -> " AND receivedAt>=? AND (receivedAt>? OR rowid>?)"
      "older" -> " AND receivedAt<=? AND (receivedAt<? OR rowid<?)"
      else -> ""
    }
    val offset = if (adjacent) "" else " OFFSET ${window.start}"
    val sql = "SELECT *$from$edge ORDER BY receivedAt $order,rowid $order LIMIT $size$offset"
    val rows = db.rawQuery(sql, if (adjacent) values + key else values).use { c ->
      buildList { while (c.moveToNext()) add(c.row()) }
    }
    return result.copy(items = if (newer) rows.asReversed() else rows)
  }
}
