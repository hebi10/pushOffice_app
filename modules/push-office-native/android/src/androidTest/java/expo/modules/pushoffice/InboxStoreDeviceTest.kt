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
    assertEquals(1,other.roomPending)
    assertEquals(15,InboxQuery.read(db, request + mapOf("mode" to "items", "room" to "1")).roomPending)
    assertEquals(0,InboxQuery.read(db, request + ("search" to "%")).total)
  }

  @Test fun messengerHistoryGroupsBeforePagingWithoutChangingStoredNotifications() {
    SQLiteDatabase.create(null).use { db ->
      db.execSQL("CREATE TABLE schedules(id TEXT)")
      InboxStore.createTables(db)
      InboxStore.upgradeArchive(db)
      val kakao = "com.kakao.talk"
      val instagram = "com.instagram.android"
      fun add(pkg: String, title: String, body: String, at: Int, key: String? = null, name: String? = null) {
        db.execSQL("""INSERT INTO inbox_items(id,fingerprint,sourceApp,packageName,title,body,receivedAt,kind,
          suggestedTitle,roomKey,roomName) VALUES(?,?,?,?,?,?,?,'memo','',?,?)""",
          arrayOf<Any?>(at, at, if (pkg == kakao) "카카오톡" else "Instagram", pkg, title, body, at, key, name))
      }
      add(kakao, "민지", "첫 약속", 1)
      for (n in 2..32) add(kakao, "민지", "다음 약속", n)
      add(kakao, "준호", "다른 약속", 33)
      add(kakao, "카카오톡", "새 메시지가 있습니다", 34)
      add(instagram, "Instagram", "민지: 안녕", 35)
      add(instagram, "민지", "반가워요", 36)
      db.execSQL("UPDATE inbox_items SET state='ignore' WHERE id='2'")
      db.execSQL("INSERT INTO inbox_photos(id,jpeg) VALUES('1',?)", arrayOf<Any>(byteArrayOf(1,2,3)))
      val used = InboxStore.usage(db)
      val apps = InboxQuery.read(db, mapOf("mode" to "apps"))
      assertEquals(2, apps.total)
      assertTrue(apps.groups.all { it["hasRooms"] == true })
      val archive = mapOf("source" to kakao, "mode" to "rooms")
      val groups = InboxQuery.read(db, archive).groups
      assertEquals(listOf(1, 1, 32), groups.map { it["count"] })
      assertEquals(31, groups.last()["pending"])
      val latest = groups.last()["latest"] as Map<*, *>
      assertEquals("민지", latest["roomName"])
      val key = latest["roomKey"] as String
      assertTrue(key.startsWith("name:"))
      val detail = archive + mapOf("mode" to "items", "room" to key)
      val last = InboxQuery.read(db, detail + ("page" to 9999))
      assertEquals(32, last.total)
      assertEquals(31, last.roomPending)
      assertEquals(1, InboxQuery.read(db, detail + ("photos" to true)).roomPending)
      assertEquals(2, last.page)
      assertEquals(listOf("2", "1"), last.items.map { it["id"] })
      assertEquals("1", InboxQuery.read(db, detail + ("photos" to true)).items.single()["id"])
      assertEquals("1", InboxQuery.read(db, detail + ("search" to "첫 약속")).items.single()["id"])
      assertEquals("34", InboxQuery.read(db, detail + ("room" to "")).items.single()["id"])
      val other = InboxQuery.read(db, archive + ("source" to instagram)).groups.single()
      assertEquals(2, other["count"])
      assertNotEquals(key, (other["latest"] as Map<*, *>)["roomKey"])
      assertEquals(0, InboxQuery.read(db, detail + ("source" to instagram)).total)
      assertEquals(0, InboxQuery.read(db, archive, grouping = false).total)
      assertEquals(0, InboxQuery.read(db, detail, grouping = false).total)
      assertEquals(34, InboxQuery.read(db, archive + ("mode" to "items"), grouping = false).total)
      assertEquals(used, InboxStore.usage(db))
      assertEquals(36L, db.count("inbox_items WHERE roomKey IS NULL AND roomName IS NULL"))
      assertEquals(1L, db.count("inbox_photos"))
    }
  }

  @Test fun olderTitlesJoinOnlyAnUnambiguousRoomAndSearchDoesNotMergeNamesakes() {
    SQLiteDatabase.create(null).use { db ->
      db.execSQL("CREATE TABLE schedules(id TEXT)")
      InboxStore.createTables(db)
      InboxStore.upgradeArchive(db)
      val pkg = "org.telegram.messenger"
      fun add(at: Long, key: String?) {
        val id = db.sample(at)
        db.execSQL("UPDATE inbox_items SET packageName=?,title='유진',roomKey=?,roomName=?,body=? WHERE id=?",
          arrayOf(pkg, key, key?.let { "유진" }, "알림 $at", id))
      }
      val req = mapOf("mode" to "rooms", "source" to pkg)
      add(1, null)
      add(2, "room-a")
      assertEquals(2, InboxQuery.read(db, req).groups.single()["count"])
      val room = req + mapOf("mode" to "items", "room" to "room-a")
      assertEquals(2, InboxQuery.read(db, room).total)
      add(3, "room-b")
      assertEquals(3, InboxQuery.read(db, req).total)
      assertEquals(1, InboxQuery.read(db, room).total)
      val historical = InboxQuery.read(db, req + ("search" to "알림 1")).groups.single()
      val key = (historical["latest"] as Map<*, *>)["roomKey"] as String
      assertTrue(key.startsWith("name:"))
      assertEquals("알림 1", InboxQuery.read(db, room + ("room" to key)).items.single()["body"])
      // A name-only MessagingStyle record without an account is as ambiguous as
      // a legacy title, even when both kinds arrive after the real room.
      add(4, InboxConversation.nameKey(pkg, "유진"))
      assertEquals(2, InboxQuery.read(db, room + ("room" to key)).total)
      db.execSQL("UPDATE inbox_items SET roomKey='room-a' WHERE roomKey='room-b'")
      assertEquals(4, InboxQuery.read(db, room).total)
      assertEquals(1, InboxQuery.read(db, req).total)
      val latest = InboxQuery.read(db, req).groups.single()["latest"] as Map<*, *>
      assertEquals("room-a", latest["roomKey"])
      assertEquals("유진", latest["roomName"])
      assertEquals(4, InboxQuery.read(db, room + ("room" to latest["roomKey"])).total)
      add(5, InboxConversation.nameKey(pkg, "유진", "separate-account"))
      assertEquals(3, InboxQuery.read(db, req).total)
      assertEquals(2, InboxQuery.read(db, room).total)
    }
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
