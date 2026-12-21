package expo.modules.pushoffice

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import java.time.ZoneId
import java.util.UUID
import java.util.concurrent.CopyOnWriteArraySet

internal object InboxStore {
  val listeners = CopyOnWriteArraySet<() -> Unit>()
  fun notifyChanged() { listeners.forEach { runCatching { it() } } }

  fun createTables(db: SQLiteDatabase) {
    db.execSQL("""CREATE TABLE inbox_items (
      id TEXT PRIMARY KEY NOT NULL, fingerprint TEXT NOT NULL UNIQUE, sourceApp TEXT NOT NULL,
      packageName TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, receivedAt INTEGER NOT NULL,
      kind TEXT NOT NULL, suggestedTitle TEXT NOT NULL, suggestedDate TEXT, startAt INTEGER,
      state TEXT NOT NULL DEFAULT 'pending')""")
    db.execSQL("CREATE INDEX inbox_received ON inbox_items(receivedAt)")
    db.execSQL("""CREATE TABLE inbox_memos (
      id TEXT PRIMARY KEY NOT NULL, sourceApp TEXT NOT NULL, packageName TEXT NOT NULL,
      title TEXT NOT NULL, body TEXT NOT NULL, createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL, scheduleId TEXT)""")
    db.execSQL("CREATE TABLE inbox_sources (scheduleId TEXT PRIMARY KEY NOT NULL, sourceApp TEXT NOT NULL)")
    db.execSQL("CREATE TABLE inbox_stats (organized INTEGER NOT NULL)")
    db.execSQL("INSERT INTO inbox_stats VALUES (0)")
    // Don't use a cascading FK: existing schedule updates use INSERT OR REPLACE.
    db.execSQL("""CREATE TRIGGER inbox_schedule_delete AFTER DELETE ON schedules BEGIN
      DELETE FROM inbox_sources WHERE scheduleId=OLD.id;
      UPDATE inbox_memos SET scheduleId=NULL WHERE scheduleId=OLD.id;
    END""")
  }

  // Count the logical UTF-8 payload and the exact JPEG length, not free pages or calendar records.
  fun upgradeArchive(db: SQLiteDatabase) {
    db.execSQL("ALTER TABLE inbox_items ADD COLUMN roomKey TEXT")
    db.execSQL("ALTER TABLE inbox_items ADD COLUMN roomName TEXT")
    db.execSQL("ALTER TABLE inbox_items ADD COLUMN hasImage INTEGER NOT NULL DEFAULT 0")
    db.execSQL("ALTER TABLE inbox_items ADD COLUMN byteSize INTEGER NOT NULL DEFAULT 0")
    db.execSQL("CREATE TABLE inbox_photos(id TEXT PRIMARY KEY NOT NULL, jpeg BLOB NOT NULL)")
    db.execSQL("CREATE INDEX inbox_pending ON inbox_items(state,receivedAt)")
    db.execSQL("CREATE INDEX inbox_package ON inbox_items(packageName,receivedAt)")
    db.execSQL("CREATE INDEX inbox_room ON inbox_items(packageName,roomKey,receivedAt)")
    db.execSQL("CREATE INDEX inbox_memo_time ON inbox_memos(createdAt)")
    val fields = listOf("id","fingerprint","sourceApp","packageName","title","body","kind","suggestedTitle",
      "suggestedDate","roomKey","roomName")
    val bytes = fields.joinToString(" + ") { "length(CAST(coalesce($it,'') AS BLOB))" } + " + 16"
    db.execSQL("UPDATE inbox_items SET byteSize=$bytes")
    db.execSQL("ALTER TABLE inbox_stats ADD COLUMN usedBytes INTEGER NOT NULL DEFAULT 0")
    db.execSQL("UPDATE inbox_stats SET usedBytes=(SELECT coalesce(sum(byteSize),0) FROM inbox_items)")
    db.execSQL("""CREATE TRIGGER inbox_account AFTER INSERT ON inbox_items BEGIN
      UPDATE inbox_items SET byteSize=$bytes WHERE id=NEW.id;
      UPDATE inbox_stats SET usedBytes=usedBytes+(SELECT byteSize FROM inbox_items WHERE id=NEW.id);
    END""")
    db.execSQL("""CREATE TRIGGER inbox_image AFTER INSERT ON inbox_photos BEGIN
      UPDATE inbox_items SET hasImage=1,byteSize=byteSize+length(NEW.jpeg) WHERE id=NEW.id;
      UPDATE inbox_stats SET usedBytes=usedBytes+length(NEW.jpeg);
    END""")
    db.execSQL("""CREATE TRIGGER inbox_clear AFTER DELETE ON inbox_items BEGIN
      DELETE FROM inbox_photos WHERE id=OLD.id;
      UPDATE inbox_stats SET usedBytes=usedBytes-OLD.byteSize;
    END""")
  }

  fun usage(db: SQLiteDatabase) = android.database.DatabaseUtils.longForQuery(db,"SELECT usedBytes FROM inbox_stats",null)

  @Volatile private var storageError = false

  fun capture(context: Context, session: String, pkg: String, label: String, key: String,
    title: String, body: String, receivedAt: Long, suggestion: InboxSuggestion,
    roomKey: String? = null, roomName: String? = null, image: ByteArray? = null, eventKey: String? = null,
    pictureAt: Long? = null, imageOnly: Boolean = false
  ) = ScheduleSerial.withLock {
    try {
      ScheduleStore(context).use { store ->
        val db = store.writableDatabase
        val settings = InboxSettings.reconcile(context, db)
        val now = System.currentTimeMillis()
        if (settings.session != session || !settings.allows(pkg, receivedAt) || receivedAt > now ||
          receivedAt <= settings.cutoff(now) || !InboxPolicy.accepts(title, body, settings.keywords)) return@withLock
        val room = roomKey?.takeIf { settings.conversations && it.isNotBlank() }
        val values = ContentValues().apply {
          put("id", UUID.randomUUID().toString())
          put("roomKey",room)
          put("roomName",roomName?.takeIf { room != null }?.take(120))
          put("sourceApp", label.ifBlank { pkg }.take(60))
          put("packageName", pkg)
          put("title", title)
          put("body", body)
          put("receivedAt", receivedAt)
          put("kind", suggestion.kind)
          put("suggestedTitle", suggestion.title)
          put("suggestedDate", suggestion.date)
          put("startAt", suggestion.startAt)
        }
        if (!NotificationSuggestionStore.accessGranted(context)) {
          InboxSettings.reconcile(context, db)
          return@withLock
        }
        val inserted = db.atomic {
          if (!insertCapture(db, values, key, eventKey, image, settings, now, pictureAt, imageOnly)) return@atomic false
          InboxSettings.reconcile(context, db)
          true
        }
        if (inserted) {
          storageError = false
          notifyChanged()
          // Size-based eviction can also remove a candidate when an ordinary message arrives.
          if (suggestion.kind == "schedule" || settings.maxMB > 0)
            runCatching { InboxAgendaWidgetProvider.refreshDisplayed(context) }
        }
      }
    } catch (_: android.database.sqlite.SQLiteFullException) {
      storageError = true
      notifyChanged()
    }
  }

  // The caller holds ScheduleSerial and reconciles retention inside this same transaction.
  internal fun insertCapture(db: SQLiteDatabase, values: ContentValues, key: String, eventKey: String?,
    image: ByteArray?, settings: InboxSettings, now: Long, pictureAt: Long? = null,
    imageOnly: Boolean = false): Boolean {
    check(db.inTransaction())
    val receivedAt = requireNotNull(values.getAsLong("receivedAt"))
    val eventAt = eventKey?.toLongOrNull()
    // A fresh post time must not revive a message from before consent or outside retention.
    if (eventKey != null && (eventAt == null || eventAt !in settings.since..receivedAt ||
        eventAt <= settings.cutoff(now))) return false
    val photo = image?.takeIf { settings.images && it.size in 1..512_000 &&
      (pictureAt == null || (pictureAt in settings.since..receivedAt && pictureAt > settings.cutoff(now))) }
    if (imageOnly && photo == null) return false
    fun field(name: String) = requireNotNull(values.getAsString(name))
    val fingerprint = InboxAttachmentPolicy.fingerprint(field("packageName"), key,
      field("title"), field("body"), values.getAsString("roomKey"), eventKey, receivedAt, photo)
    values.put("fingerprint", fingerprint)
    val id = if (db.insertWithOnConflict("inbox_items", null, values, SQLiteDatabase.CONFLICT_IGNORE) >= 0) {
      field("id")
    } else {
      // Only the exact message (including package, notification key, room, title, body
      // and message timestamp) can gain a photo. Never replace an already reviewed row.
      if (photo == null || eventAt == null) return false
      db.rawQuery("""SELECT id FROM inbox_items WHERE fingerprint=? AND hasImage=0
        AND receivedAt BETWEEN ? AND ?""", arrayOf(fingerprint, eventAt.toString(), receivedAt.toString())).use {
        if (!it.moveToFirst()) return false
        it.getString(0)
      }
    }
    // The existing inbox_image trigger sets hasImage and accounts for the bytes exactly once.
    if (photo != null) db.execSQL("INSERT INTO inbox_photos(id,jpeg) VALUES (?,?)", arrayOf<Any>(id, photo))
    return true
  }

  private fun Cursor.row() = columnNames.mapIndexedNotNull { i, name ->
    if (name == "fingerprint") null else name to when (getType(i)) {
      Cursor.FIELD_TYPE_NULL -> null
      Cursor.FIELD_TYPE_INTEGER -> getLong(i)
      else -> getString(i)
    }
  }.toMap()

  private fun SQLiteDatabase.rows(sql: String) = rawQuery(sql, null).use { cursor ->
    buildList { while (cursor.moveToNext()) add(cursor.row()) }
  }

  fun snapshot(context: Context, query: Map<String, Any?> = emptyMap()) = ScheduleSerial.withLock {
    ScheduleStore(context).use { store ->
      val db = store.writableDatabase
      val settings = InboxSettings.reconcile(context, db)
      val granted = NotificationSuggestionStore.accessGranted(context)
      val active = granted && settings.session != null
      if (!active || !settings.preferredConversations || (query["mode"] != "rooms" && query["room"] == null))
        InboxRoomView.clear()
      // Calendar, legacy backup and My use the original read without notification rows.
      val metadata = query.isEmpty()
      val memos = if (metadata) db.rows("SELECT * FROM inbox_memos ORDER BY createdAt DESC") else emptyList()
      val sources = if (!metadata) emptyMap() else db.rawQuery("SELECT scheduleId,sourceApp FROM inbox_sources", null).use { rows ->
        buildMap<String, String> { while (rows.moveToNext()) put(rows.getString(0), rows.getString(1)) }
      }
      val organized = db.rawQuery("SELECT organized FROM inbox_stats", null).use { it.moveToFirst(); it.getLong(0) }
      val page = if (query["mode"] != "settings" && (active || query["mode"] == "memos"))
        InboxQuery.read(db, query, grouping = settings.preferredConversations) else InboxQuery.Page()
      mapOf("settings" to settings.toMap(), "accessGranted" to granted, "organized" to organized,
        "items" to page.items, "groups" to page.groups, "apps" to page.apps, "page" to page.page, "total" to page.total,
        "roomPending" to page.roomPending,
        "hasOlder" to page.hasOlder, "hasNewer" to page.hasNewer, "anchorMissing" to page.anchorMissing,
        "itemCount" to android.database.DatabaseUtils.queryNumEntries(db, "inbox_items"),
        "usedBytes" to usage(db), "storageError" to (active && storageError),
        "memos" to if (metadata) memos else page.memos, "sources" to sources)
    }
  }

  // A reviewed item may have slid off this page after a new arrival. Only close for actual removal.
  fun retained(context: Context, ids: List<String>) = ScheduleSerial.withLock {
    require(ids.size in 1..200)
    ScheduleStore(context).use { store ->
      val db = store.writableDatabase
      if (InboxSettings.reconcile(context, db).session == null) return@withLock false
      val placeholders = ids.joinToString(",") { "?" }
      android.database.DatabaseUtils.longForQuery(db,
        "SELECT count(*) FROM inbox_items WHERE id IN ($placeholders)",ids.toTypedArray()) == ids.size.toLong()
    }
  }

  fun photo(context: Context, id: String): ByteArray? = ScheduleSerial.withLock {
    ScheduleStore(context).use { store ->
      val db = store.writableDatabase
      if (InboxSettings.reconcile(context, db).session == null) return@withLock null
      db.rawQuery("SELECT jpeg FROM inbox_photos WHERE id=?", arrayOf(id)).use {
        if (it.moveToFirst()) it.getBlob(0) else null
      }
    }
  }

  private fun Map<String, Any?>.text(name: String, limit: Int) = (this[name] as? String)?.trim()
    ?.takeIf { it.isNotEmpty() && it.length <= limit } ?: error("입력 내용을 확인해 주세요.")

  private fun SQLiteDatabase.one(table: String, id: String): Map<String, Any?> =
    rawQuery("SELECT * FROM $table WHERE id=?", arrayOf(id)).use {
      require(it.moveToFirst()) { "항목이 만료되었거나 삭제되었습니다." }
      it.row()
    }

  private fun SQLiteDatabase.link(id: String, source: String) {
    insertOrThrow("inbox_sources", null, ContentValues().apply {
      put("scheduleId", id)
      put("sourceApp", source)
    })
  }

  /** Called from the same transaction as schedule backup restore; malformed rows roll it all back. */
  fun restore(db: SQLiteDatabase, memos: List<Map<String, Any?>>, sources: Map<String, String>, newIds: Set<String>) {
    require(memos.size <= 10000 && sources.size <= 10000)
    sources.forEach { (id, label) ->
      require(id.length in 1..256 && label.isNotBlank() && label.length <= 60)
      if (id in newIds) db.link(id, label)
    }
    val ids = mutableSetOf<String>()
    for (memo in memos) {
      val id = memo.text("id", 36)
      require(UUID.fromString(id).toString() == id && ids.add(id))
      val created = ScheduleOccurrences.epoch(memo["createdAt"])
      val updated = ScheduleOccurrences.epoch(memo["updatedAt"])
      require(updated >= created)
      val schedule = memo["scheduleId"]?.let {
        require(it is String && UUID.fromString(it).toString() == it)
        db.rawQuery("SELECT 1 FROM schedules WHERE id=?", arrayOf(it)).use { cursor ->
          if (cursor.moveToFirst()) it else null
        }
      }
      val values = ContentValues().apply {
        put("id", id)
        put("packageName", memo.text("packageName", 255))
        put("sourceApp", memo.text("sourceApp", 60))
        put("title", memo.text("title", 120))
        put("body", memo.text("body", 4096))
        put("createdAt", created)
        put("updatedAt", updated)
        put("scheduleId", schedule)
      }
      db.insertWithOnConflict("inbox_memos", null, values, SQLiteDatabase.CONFLICT_IGNORE)
    }
  }

  private fun <T> SQLiteDatabase.atomic(block: () -> T): T {
    beginTransaction()
    try {
      val value = block()
      setTransactionSuccessful()
      return value
    } finally { endTransaction() }
  }

  private fun ScheduleStore.createEvent(source: String, title: String, startAt: Long): String {
    val now = System.currentTimeMillis()
    require(startAt > now && title.trim().length in 1..120) { "제목과 미래 시각을 확인해 주세요." }
    val id = UUID.randomUUID().toString()
    insertFromInbox(ScheduleRecord(id, "local", "event", title.trim(), startAt, createdAt = now,
      updatedAt = now, anchorZone = ZoneId.systemDefault().id))
    writableDatabase.link(id, source)
    return id
  }

  internal fun applyChoice(store: ScheduleStore, choice: Map<String, Any?>, cutoff: Long): String? {
    val id = choice.text("id", 36)
    val kind = choice["kind"] as String
    val expected = choice["expectedState"] ?: "pending"
    require(expected == "pending" || (expected == "ignore" && kind != "ignore"))
    val db = store.writableDatabase
    return db.atomic {
      val row = db.one("inbox_items", id)
      require(row["state"] == expected && (row["receivedAt"] as Long) > cutoff)
      val source = row["sourceApp"] as String
      val scheduleId = when (kind) {
        "schedule" -> store.createEvent(source, choice.text("title", 120), ScheduleOccurrences.epoch(choice["startAt"]))
        "memo" -> {
          val now = System.currentTimeMillis()
          db.insertOrThrow("inbox_memos", null, ContentValues().apply {
            put("id", id)
            put("packageName", row["packageName"] as String)
            put("sourceApp", source)
            put("title", choice.text("title", 120))
            put("body", row["body"] as String)
            put("createdAt", now)
            put("updatedAt", now)
          })
          null
        }
        "ignore" -> null
        else -> error("정리 유형을 확인해 주세요.")
      }
      check(db.update("inbox_items", ContentValues().apply { put("state", kind) }, "id=?", arrayOf(id)) == 1)
      if (expected == "pending") db.execSQL("UPDATE inbox_stats SET organized=organized+1")
      scheduleId
    }
  }

  fun confirm(context: Context, rows: List<Map<String, Any?>>, sync: () -> Boolean) = ScheduleSerial.withLock {
    val saved = mutableListOf<String>()
    val failed = mutableListOf<String>()
    val scheduleIds = mutableMapOf<String, String>()
    require(rows.map { it.text("id", 36) }.toSet().size == rows.size)
    ScheduleStore(context).use { store ->
      val config = InboxSettings.reconcile(context, store.writableDatabase)
      for (choice in rows) {
        val id = choice.text("id", 36)
        try {
          require(config.session != null && NotificationSuggestionStore.accessGranted(context))
          val scheduleId = applyChoice(store, choice, config.cutoff(System.currentTimeMillis()))
          saved.add(id)
          if (scheduleId != null) scheduleIds[id] = scheduleId
        } catch (_: Exception) { failed.add(id) }
      }
    }
    if (saved.isNotEmpty()) notifyChanged()
    if (saved.isNotEmpty() && scheduleIds.isEmpty()) runCatching { InboxAgendaWidgetProvider.refreshDisplayed(context) }
    val reminderFailed = if (scheduleIds.isNotEmpty()) {
      ScheduleStore.notifyChanged()
      !sync()
    } else false
    mapOf("saved" to saved, "failed" to failed, "reminderFailed" to reminderFailed, "scheduleIds" to scheduleIds)
  }

  fun editMemo(context: Context, id: String, version: Long, title: String?, body: String?) = ScheduleSerial.withLock {
    ScheduleStore(context).use { store ->
      val db = store.writableDatabase
      val where = "id=? AND updatedAt=?"
      val args = arrayOf(id, version.toString())
      val changed = if (title == null && body == null) db.delete("inbox_memos", where, args) else {
        require(!title.isNullOrBlank() && title.length <= 120 && !body.isNullOrBlank() && body.length <= 4096)
        db.update("inbox_memos", ContentValues().apply {
          put("title", title.trim())
          put("body", body.trim())
          put("updatedAt", maxOf(System.currentTimeMillis(), version + 1))
        }, where, args)
      }
      require(changed == 1) { "메모가 변경되었습니다. 다시 열어 주세요." }
    }
    notifyChanged()
  }

  fun convertMemo(context: Context, id: String, version: Long, title: String, startAt: Long) = ScheduleSerial.withLock {
    val scheduleId = ScheduleStore(context).use { store ->
      val db = store.writableDatabase
      db.atomic {
        val memo = db.one("inbox_memos", id)
        val linked = memo["scheduleId"] as? String
        if (linked != null) return@atomic linked
        require(memo["updatedAt"] == version) { "메모가 변경되었습니다. 다시 열어 주세요." }
        val event = store.createEvent(memo["sourceApp"] as String, title, startAt)
        check(db.update("inbox_memos", ContentValues().apply {
          put("updatedAt", maxOf(System.currentTimeMillis(), version + 1))
          put("scheduleId", event)
        }, "id=?", arrayOf(id)) == 1)
        event
      }
    }
    notifyChanged()
    ScheduleStore.notifyChanged()
    scheduleId
  }
}
