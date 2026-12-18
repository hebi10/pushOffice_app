package expo.modules.pushoffice

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import androidx.test.core.app.ApplicationProvider
import java.util.UUID
import org.junit.Assert.*
import org.junit.Test

class InboxStoreDeviceTest {
  private val context = ApplicationProvider.getApplicationContext<Context>()

  @Test fun archivedRowsBeyondTheFirstPageStaySearchable() {
    SQLiteDatabase.create(null).use { db ->
      db.execSQL("CREATE TABLE schedules(id TEXT)")
      InboxStore.createTables(db)
      InboxStore.upgradeArchive(db)
      db.execSQL("""WITH RECURSIVE entries(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM entries WHERE n<100000)
        INSERT INTO inbox_items(id,fingerprint,sourceApp,packageName,title,body,receivedAt,kind,suggestedTitle)
        SELECT n,n,'앱','com.test','대화',CASE WHEN n=1 THEN '첫 알림' ELSE '다른 알림' END,n,
        CASE WHEN n%2=1 THEN 'schedule' ELSE 'memo' END,'대화' FROM entries""")
      val home = mapOf("mode" to "home", "filter" to "schedule", "size" to 30, "page" to 9999)
      val result = InboxQuery.read(db, home)
      assertEquals(50000,result.total)
      assertEquals(1667,result.page)
      assertEquals(20,result.items.size)
      assertEquals("1",result.items.last()["id"])
      val search = InboxQuery.read(db,mapOf("mode" to "items","search" to "첫 알림"))
      assertEquals("1",search.items.single()["id"])
    }
  }

  @Test fun migratingV7PreservesRowsAndCountsOnlyStoredNotificationData() {
    SQLiteDatabase.create(null).use { db ->
      db.execSQL("CREATE TABLE schedules(id TEXT)")
      InboxStore.createTables(db)
      val id = db.sample(10)
      ScheduleStore(context).use { it.onUpgrade(db, 7, 8) }
      assertTrue(InboxStore.usage(db) > 0)
      assertEquals(1L, db.count("inbox_items"))
      db.execSQL("INSERT INTO inbox_photos(id,jpeg) VALUES(?,?)", arrayOf<Any>(id, byteArrayOf(1,2,3)))
      db.delete("inbox_items", "id=?", arrayOf(id))
      assertEquals(0L, db.count("inbox_photos"))
      assertEquals(0L, InboxStore.usage(db))
    }
  }

  @Test fun filtersBeforePagingAndKeepsEqualNamedRoomsAndOtherSeparate() = isolated { _, db ->
    val pkg = UUID.randomUUID().toString()
    val ids = List(32) { index ->
      db.sample(100L).also { id ->
        db.execSQL("UPDATE inbox_items SET packageName=?,roomKey=?,roomName='같은 이름',state=? WHERE id=?",
          arrayOf(pkg, if (index == 0) null else (index % 2).toString(), if (index == 31) "ignore" else "pending",id))
      }
    }
    val request = mapOf("source" to pkg, "mode" to "home", "page" to 2, "size" to 30)
    val home = InboxQuery.read(db, request)
    assertEquals(31, home.total)
    assertEquals(ids.first(), home.items.single()["id"])
    val rooms = InboxQuery.read(db, request + ("mode" to "rooms"))
    assertEquals(3, rooms.groups.size)
    assertEquals(32, rooms.groups.sumOf { (it["count"] as Number).toInt() })
    val other = InboxQuery.read(db, request + mapOf("mode" to "items","room" to ""))
    assertEquals(ids.first(),other.items.single()["id"])
    assertEquals(0,InboxQuery.read(db, request + ("search" to "%")).total)
  }

  @Test fun upgradingFromV6PreservesSchedulesAndDoesNotImportOldCandidates() {
    SQLiteDatabase.create(null).use { db ->
      db.execSQL("CREATE TABLE schedules(id TEXT, originId TEXT)")
      db.execSQL("INSERT INTO schedules VALUES('detached','weekly')")
      ScheduleStore(context).use { it.onUpgrade(db, 6, 7) }
      db.rawQuery("SELECT originId FROM schedules", null).use {
        assertTrue(it.moveToFirst())
        assertEquals("weekly", it.getString(0))
      }
      assertEquals(0L, db.count("inbox_items"))
      assertEquals(0L, db.count("inbox_memos"))
    }
  }

  private fun SQLiteDatabase.count(table: String) = rawQuery("SELECT COUNT(*) FROM $table", null)
    .use { it.moveToFirst(); it.getLong(0) }

  /** Roll back all test writes, including any stats increments. No production notifications or alarms. */
  private fun isolated(test: (ScheduleStore, SQLiteDatabase) -> Unit) = ScheduleSerial.withLock {
    ScheduleStore(context).use { store ->
      val db = store.writableDatabase
      db.beginTransaction()
      try { test(store, db) } finally { db.endTransaction() }
    }
  }

  private fun SQLiteDatabase.sample(now: Long): String {
    val id = UUID.randomUUID().toString()
    execSQL("""INSERT INTO inbox_items(id,fingerprint,sourceApp,packageName,title,body,receivedAt,kind,suggestedTitle)
      VALUES(?,?,'테스트','com.test','회의','원문은 일정에 복사하지 않음',?,'schedule','주간 회의')""",
      arrayOf<Any>(id, id, now))
    return id
  }

  @Test fun confirmCommitsEachResultOnceAndKeepsOnlySourceOnSchedule() = isolated { store, db ->
    val now = System.currentTimeMillis()
    val previousMemos = db.count("inbox_memos")
    val previousSchedules = db.count("schedules")
    val id = db.sample(now)
    val next = db.sample(now)
    val later = db.sample(now)
    val title = "주간 회의 " + UUID.randomUUID()
    val event = mapOf("id" to id, "kind" to "schedule", "title" to title, "startAt" to now + 300000L)
    InboxStore.applyChoice(store, event, now - 1)
    InboxStore.applyChoice(store, mapOf("id" to next, "kind" to "ignore"), now - 1)
    InboxStore.applyChoice(store, mapOf("id" to next, "kind" to "memo", "title" to "자료",
      "expectedState" to "ignore"), now - 1)
    val saved = store.all().single { it.title == title }
    assertEquals("", saved.sourceText)
    assertNull(saved.notes)
    db.rawQuery("SELECT sourceApp FROM inbox_sources WHERE scheduleId=?", arrayOf(saved.id)).use {
      assertTrue(it.moveToFirst())
      assertEquals("테스트", it.getString(0))
    }
    assertThrows(IllegalArgumentException::class.java) { InboxStore.applyChoice(store, event, now - 1) }
    assertThrows(IllegalArgumentException::class.java) {
      InboxStore.applyChoice(store, event + ("id" to later), now)
    }
    assertEquals(previousMemos + 1, db.count("inbox_memos"))
    assertEquals(previousSchedules + 1, db.count("schedules"))
    db.rawQuery("SELECT state FROM inbox_items WHERE id=?", arrayOf(later)).use {
      assertTrue(it.moveToFirst())
      assertEquals("pending", it.getString(0))
    }
  }

  @Test fun expiredOrIncompleteRowsCannotCreateEvents() = isolated { store, db ->
    val before = db.count("schedules")
    val now = System.currentTimeMillis()
    val id = db.sample(now)
    assertThrows(IllegalArgumentException::class.java) {
      InboxStore.applyChoice(store, mapOf("id" to id, "kind" to "schedule", "title" to "시간 미정"), now - 1)
    }
    assertEquals(before, db.count("schedules"))
    db.rawQuery("SELECT state FROM inbox_items WHERE id=?", arrayOf(id)).use {
      assertTrue(it.moveToFirst())
      assertEquals("pending", it.getString(0))
    }
  }

  @Test fun duplicateMemoRestorePreservesLocalEdits() = isolated { _, db ->
    val before = db.count("inbox_memos")
    val id = UUID.randomUUID().toString()
    val memo = mapOf("id" to id, "title" to "로컬 원본", "body" to "안내",
      "sourceApp" to "테스트", "packageName" to "com.test", "createdAt" to 100L, "updatedAt" to 110L)
    InboxStore.restore(db, listOf(memo), emptyMap(), emptySet())
    InboxStore.restore(db, listOf(memo + ("title" to "덮어쓰기 금지")), emptyMap(), emptySet())
    assertEquals(before + 1, db.count("inbox_memos"))
    db.rawQuery("SELECT title FROM inbox_memos WHERE id=?", arrayOf(id)).use {
      assertTrue(it.moveToFirst())
      assertEquals("로컬 원본", it.getString(0))
    }
  }
}
