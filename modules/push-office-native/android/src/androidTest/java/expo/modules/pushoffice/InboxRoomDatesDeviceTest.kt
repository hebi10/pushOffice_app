package expo.modules.pushoffice

import android.database.sqlite.SQLiteDatabase
import java.time.LocalDate
import java.time.ZoneId
import org.junit.Assert.*
import org.junit.Test

class InboxRoomDatesDeviceTest {
  private val pkg = "com.kakao.talk"
  private val room = mapOf("mode" to "items", "source" to pkg, "room" to "room-a")
  private val period = mapOf("fromDay" to "2026-12-18", "throughDay" to "2026-12-20")
  private val zone = ZoneId.systemDefault()
  private fun midnight(day: Int) = LocalDate.of(2026, 12, day).atStartOfDay(zone).toInstant().toEpochMilli()

  private fun database(test: (SQLiteDatabase) -> Unit) = SQLiteDatabase.create(null).use { db ->
    InboxRoomView.clear()
    db.execSQL("CREATE TABLE schedules(id TEXT)")
    InboxStore.createTables(db)
    InboxStore.upgradeArchive(db)
    test(db)
  }

  private fun SQLiteDatabase.add(id: String, time: Long, key: String? = "room-a", photo: Boolean = true,
    text: String = "회의", title: String = "유진") {
    execSQL("""INSERT INTO inbox_items(id,fingerprint,sourceApp,packageName,title,body,receivedAt,kind,
      suggestedTitle,roomKey,roomName) VALUES(?,?,'카카오톡',?,?,?,?,'memo','',?,?)""",
      arrayOf<Any?>(id, "room-dates-$id", pkg, title, text, time, key, key?.let { title }))
    if (photo) execSQL("INSERT INTO inbox_photos(id,jpeg) VALUES(?,zeroblob(1))", arrayOf<Any>(id))
  }

  @Test fun allConditionsApplyBeforeCountingAndFindingEitherNeighbor() {
    for (legacy in listOf(false, true)) database { db ->
      val key = if (legacy) null else "room-a"
      db.add("before", midnight(18) - 1)
      db.add("start", midnight(18), key)
      db.add("no-photo", midnight(18) + 1, key, photo = false)
      repeat(61) { db.add("noise-$it", midnight(19) + it, key, text = "점심") }
      db.add("last", midnight(21) - 1)
      db.add("after", midnight(21))
      db.execSQL("UPDATE inbox_items SET state='ignore' WHERE id='last'")

      val query = room + period
      assertEquals(64, InboxQuery.read(db, query).total)
      assertEquals(2, InboxQuery.read(db, query + ("throughDay" to "2026-12-18")).total)
      assertEquals(63, InboxQuery.read(db, query + ("photos" to true)).total)
      assertEquals(3, InboxQuery.read(db, query + ("search" to "회의")).total)
      val combined = query + mapOf("photos" to true, "search" to "회의")
      val result = InboxQuery.read(db, combined)
      assertEquals(listOf("last", "start"), result.items.map { it["id"] })
      assertEquals(2, result.total)
      assertEquals(1, result.roomPending)
      val older = InboxQuery.read(db, combined + mapOf("anchorId" to "last", "direction" to "older"))
      assertEquals("start", older.items.single()["id"])
      assertFalse(older.hasOlder)
      val newer = InboxQuery.read(db, combined + mapOf("anchorId" to "start", "direction" to "newer"))
      assertEquals("last", newer.items.single()["id"])
      assertFalse(newer.hasNewer)
      assertEquals(1, newer.roomPending)
      val excluded = InboxQuery.read(db, combined + mapOf("anchorId" to "after", "direction" to "around"))
      assertTrue(excluded.anchorMissing)
      assertTrue(excluded.items.isEmpty())
      assertEquals(0, InboxQuery.read(db, combined + ("search" to "없는 내용")).total)
      assertEquals(4, InboxQuery.read(db, room + mapOf("photos" to true, "search" to "회의")).total)
    }
  }

  @Test fun filteringOutANamesakeDoesNotMoveHistoricalOrUnclassifiedRows() = database { db ->
    db.add("identified", midnight(18))
    db.add("unscoped", midnight(19), key = null)
    db.add("other", midnight(19), key = null, title = "카카오톡")
    db.add("namesake", midnight(21), key = "room-b")
    val query = room + period + mapOf("photos" to true, "search" to "회의")
    val derived = InboxConversation.nameKey(pkg, "유진")
    assertEquals("identified", InboxQuery.read(db, query).items.single()["id"])
    assertEquals("unscoped", InboxQuery.read(db, query + ("room" to derived)).items.single()["id"])
    assertEquals("other", InboxQuery.read(db, query + ("room" to "")).items.single()["id"])
    assertEquals(0, InboxQuery.read(db, query + ("room" to "room-b")).total)
  }
}
