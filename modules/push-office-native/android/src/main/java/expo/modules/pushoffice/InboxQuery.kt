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
    val apps: List<InboxRow> = emptyList(), val roomPending: Int = 0
  )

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
    if (byRoom && (!grouping || source.isNullOrEmpty())) return Page()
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
    val search = (query["search"] as? String)?.trim().orEmpty()
    if (search.isNotEmpty()) {
      val fields = listOf("sourceApp","packageName","title","body") + if (memo) emptyList() else listOf("roomName")
      conditions.add(fields.joinToString(" OR ", "(", ")") { "instr(lower($it),lower(?))>0" })
      fields.forEach { args.add(search) }
    }
    val size = (query["size"] as? Number)?.toInt()?.takeIf { it in setOf(10,DEFAULT_SIZE,50,100,200) } ?: DEFAULT_SIZE
    val requestedPage = ((query["page"] as? Number)?.toInt() ?: 1).coerceAtLeast(1)
    if (byRoom && source != null && InboxRoomView.needsFallback(db, source)) {
      return InboxRoomView.read(db, source, conditions.joinToString(" AND "), args.toTypedArray(),
        room, requestedPage, size) { it.row() }
    }
    if (room != null) {
      if (room.isEmpty()) conditions.add("roomKey IS NULL")
      else { conditions.add("roomKey=?"); args.add(room) }
    }
    val where = if (conditions.isEmpty()) "" else " WHERE " + conditions.joinToString(" AND ")
    val group = when (mode) {
      "apps" -> " GROUP BY packageName"
      "rooms" -> " GROUP BY roomKey"
      else -> ""
    }
    val from = " FROM $table$where$group"
    val values = args.toTypedArray()
    val counts = if (room == null) "SELECT count(*),0 FROM (SELECT 1$from)"
      else "SELECT count(*),sum(state='pending')$from"
    val (total, roomPending) = db.rawQuery(counts, values).use { it.moveToFirst(); it.getInt(0) to it.getInt(1) }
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
    return Page(total,page,items=rows,apps=apps,roomPending=roomPending)
  }
}
