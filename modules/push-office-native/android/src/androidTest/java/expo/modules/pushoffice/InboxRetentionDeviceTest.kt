package expo.modules.pushoffice

import android.database.DatabaseUtils
import android.database.sqlite.SQLiteDatabase
import org.junit.Assert.*
import org.junit.Test

/** In-memory SQLite exercises the production triggers without touching permissions or real records. */
class InboxRetentionDeviceTest {
  private val now = 1_900_000_000_000L
  private val edge = now - 7 * 86_400_000L
  private val active = InboxSettings("active", setOf("test"), emptySet(), 0, 0)
  private fun database(test: (SQLiteDatabase) -> Unit) = SQLiteDatabase.create(null).use { db ->
    db.execSQL("CREATE TABLE schedules(id TEXT)")
    InboxStore.createTables(db)
    InboxStore.upgradeArchive(db)
    test(db)
  }

  private fun SQLiteDatabase.add(id: String, at: Long, state: String = "pending") {
    execSQL("""INSERT INTO inbox_items(id,fingerprint,sourceApp,packageName,title,body,receivedAt,kind,suggestedTitle,state)
      VALUES(?,?,'테스트','test','제목','내용',?,'memo','제목',?)""", arrayOf<Any>(id, id, at, state))
  }

  private fun SQLiteDatabase.photo(id: String, bytes: Long) {
    execSQL("INSERT INTO inbox_photos(id,jpeg) VALUES(?,zeroblob(?))", arrayOf<Any>(id, bytes))
  }

  private fun SQLiteDatabase.count(table: String) = DatabaseUtils.queryNumEntries(this, table)

  @Test fun previewIsReadOnlyAndExpiryStopsExactlyAtTheChosenAge() = database { db ->
    db.add("expired", edge)
    db.add("recent", edge + 1)
    db.photo("expired", 10)
    val limit = active.copy(days = 7)
    val preview = limit.plan(db, now, active.session)
    assertEquals(1, preview.count)
    assertEquals(1, preview.pending)
    assertEquals(2L, db.count("inbox_items"))
    assertEquals(1L, db.count("inbox_photos"))
    db.execSQL("UPDATE inbox_items SET state='memo' WHERE id='expired'")
    assertNotEquals(preview.token, limit.plan(db, now, active.session).token)
    assertEquals(0, active.prune(db, now))
    assertEquals(1, limit.prune(db, now))
    assertEquals(0L, db.count("inbox_photos"))
    assertEquals("recent", DatabaseUtils.stringForQuery(db,"SELECT id FROM inbox_items",null))
  }

  @Test fun quotaIncludesPhotosAndEvictsOnlyTheFirstRowInATimestampTie() = database { db ->
    db.add("first", now)
    db.add("second", now)
    repeat(100) { index ->
      db.add("item$index", now)
      db.photo("item$index", 98_000)
    }
    val policy = active.copy(maxMB = 10)
    db.photo("first", 10_000_000L - InboxStore.usage(db))
    assertEquals(10_000_000L, InboxStore.usage(db))
    assertEquals(0, policy.prune(db, now))
    db.photo("second", 1)
    val preview = policy.plan(db, now, active.session)
    assertEquals(1, preview.count)
    assertEquals("first", preview.last?.id)
    assertEquals(1, policy.prune(db, now))
    assertEquals(101L, db.count("inbox_photos"))
    assertEquals("second", DatabaseUtils.stringForQuery(db, "SELECT id FROM inbox_items ORDER BY rowid LIMIT 1", null))
    assertTrue(InboxStore.usage(db) < 10_000_000L)
  }

  @Test fun stoppingUnlimitedCollectionPreservesSavedRecordsAndStatistics() = database { db ->
    db.execSQL("INSERT INTO schedules VALUES('s')")
    db.execSQL("INSERT INTO inbox_sources VALUES('s','테스트')")
    db.execSQL("INSERT INTO inbox_memos VALUES('m','테스트','test','메모','내용',1,1,'s')")
    db.execSQL("UPDATE inbox_stats SET organized=1")
    db.add("m", 1, "memo")
    db.photo("m", 123)
    assertEquals(0, active.prune(db, now))
    assertEquals(1, active.copy(session = null).prune(db, now))
    assertEquals(0L, InboxStore.usage(db))
    assertEquals(0L, db.count("inbox_photos"))
    for (table in listOf("schedules", "inbox_memos", "inbox_sources")) assertEquals(1L, db.count(table))
    assertEquals(1L, DatabaseUtils.longForQuery(db, "SELECT organized FROM inbox_stats", null))
  }
}
