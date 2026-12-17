package expo.modules.pushoffice

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import java.security.MessageDigest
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

  fun capture(context: Context, session: String, pkg: String, label: String, key: String,
    title: String, body: String, receivedAt: Long, suggestion: InboxSuggestion) = ScheduleSerial.withLock {
    ScheduleStore(context).use { store ->
      val db = store.writableDatabase
      val settings = InboxSettings.reconcile(context, db)
      val now = System.currentTimeMillis()
      if (settings.session != session || !settings.allows(pkg, receivedAt) || receivedAt > now ||
        receivedAt <= settings.cutoff(now) || !InboxPolicy.accepts(title, body, settings.keywords)) return@withLock
      val digest = MessageDigest.getInstance("SHA-256")
      for (part in listOf(pkg, key, title, body)) {
        val bytes = part.toByteArray(Charsets.UTF_8)
        digest.update(bytes.size.toString().toByteArray())
        digest.update(':'.code.toByte())
        digest.update(bytes)
      }
      val values = ContentValues().apply {
        put("id", UUID.randomUUID().toString())
        put("fingerprint", java.util.Base64.getEncoder().encodeToString(digest.digest()))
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
      if (db.insertWithOnConflict("inbox_items", null, values, SQLiteDatabase.CONFLICT_IGNORE) >= 0) {
        InboxSettings.scheduleCleanup(context, db, settings.days)
        notifyChanged()
      }
    }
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

  fun snapshot(context: Context) = ScheduleSerial.withLock {
    ScheduleStore(context).use { store ->
      val db = store.writableDatabase
      val settings = InboxSettings.reconcile(context, db)
      val memos = db.rows("SELECT * FROM inbox_memos ORDER BY createdAt DESC")
      val sources = db.rawQuery("SELECT scheduleId,sourceApp FROM inbox_sources", null).use { rows ->
        buildMap { while (rows.moveToNext()) put(rows.getString(0), rows.getString(1)) }
      }
      val organized = db.rawQuery("SELECT organized FROM inbox_stats", null).use { it.moveToFirst(); it.getLong(0) }
      val items = db.rows("SELECT * FROM inbox_items ORDER BY receivedAt DESC, rowid DESC")
      val granted = NotificationSuggestionStore.accessGranted(context)
      mapOf("settings" to settings.toMap(), "accessGranted" to granted, "organized" to organized,
        "items" to if (granted && settings.session != null) items else emptyList(),
        "memos" to memos, "sources" to sources)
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

  internal fun applyChoice(store: ScheduleStore, choice: Map<String, Any?>, cutoff: Long) {
    val id = choice.text("id", 36)
    val kind = choice["kind"] as String
    val expected = choice["expectedState"] ?: "pending"
    require(expected == "pending" || (expected == "ignore" && kind != "ignore"))
    val db = store.writableDatabase
    db.atomic {
      val row = db.one("inbox_items", id)
      require(row["state"] == expected && (row["receivedAt"] as Long) > cutoff)
      val source = row["sourceApp"] as String
      when (kind) {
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
        }
        "ignore" -> Unit
        else -> error("정리 유형을 확인해 주세요.")
      }
      check(db.update("inbox_items", ContentValues().apply { put("state", kind) }, "id=?", arrayOf(id)) == 1)
      if (expected == "pending") db.execSQL("UPDATE inbox_stats SET organized=organized+1")
    }
  }

  fun confirm(context: Context, rows: List<Map<String, Any?>>, sync: () -> Boolean) = ScheduleSerial.withLock {
    val saved = mutableListOf<String>()
    val failed = mutableListOf<String>()
    var scheduleAdded = false
    require(rows.map { it.text("id", 36) }.toSet().size == rows.size)
    ScheduleStore(context).use { store ->
      val config = InboxSettings.reconcile(context, store.writableDatabase)
      for (choice in rows) {
        val id = choice.text("id", 36)
        try {
          require(config.session != null && NotificationSuggestionStore.accessGranted(context))
          applyChoice(store, choice, config.cutoff(System.currentTimeMillis()))
          saved.add(id)
          if (choice["kind"] == "schedule") scheduleAdded = true
        } catch (_: Exception) { failed.add(id) }
      }
    }
    if (saved.isNotEmpty()) notifyChanged()
    val reminderFailed = if (scheduleAdded) {
      ScheduleStore.notifyChanged()
      !sync()
    } else false
    mapOf("saved" to saved, "failed" to failed, "reminderFailed" to reminderFailed)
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
