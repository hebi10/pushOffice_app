package expo.modules.pushoffice

import android.database.sqlite.SQLiteDatabase
import org.junit.Assert.*
import org.junit.Test

/** Exercise both indexed rooms and the name projection against the actual archive schema. */
class InboxRoomWindowDeviceTest {
  private val pkg = "com.kakao.talk"
  private val request = mapOf("mode" to "items", "source" to pkg, "room" to "room-a")

  private fun database(test: (SQLiteDatabase) -> Unit) = SQLiteDatabase.create(null).use { db ->
    InboxRoomView.clear()
    db.execSQL("CREATE TABLE schedules(id TEXT)")
    InboxStore.createTables(db)
    InboxStore.upgradeArchive(db)
    test(db)
  }

  private fun SQLiteDatabase.add(id: Int, key: String? = "room-a", time: Long = 100, title: String = "유진") {
    execSQL("""INSERT INTO inbox_items(id,fingerprint,sourceApp,packageName,title,body,receivedAt,kind,
      suggestedTitle,roomKey,roomName) VALUES(?,?,'카카오톡',?,?,'회의',?,'memo','',?,?)""",
      arrayOf<Any?>(id.toString(), "room-window-$id", pkg, title, time, key, key?.let { title }))
  }

  private fun InboxQuery.Page.ids() = items.map { (it["id"] as String).toInt() }

  @Test fun homeAndBothEdgesKeepTheSameOrderAcrossRepostsAndExpiry() {
    for (legacy in listOf(false, true)) database { db ->
      fun page(direction: String, anchor: Int) = InboxQuery.read(db,
        request + mapOf("direction" to direction, "anchorId" to anchor.toString()))
      for (n in 1..61) db.add(n, if (legacy && n % 2 == 0) null else "room-a")
      db.execSQL("UPDATE inbox_items SET state='ignore' WHERE id='61'")
      val home = InboxQuery.read(db, request + ("page" to 2))
      assertEquals((31 downTo 2).toList(), home.ids())
      assertTrue(home.hasOlder)
      assertTrue(home.hasNewer)
      val middle = page("around", 31)
      assertEquals((46 downTo 17).toList(), middle.ids())
      assertEquals(60, middle.roomPending)
      assertEquals((16 downTo 1).toList(), page("older", 17).ids())
      assertFalse(page("older", 17).hasOlder)
      assertEquals((61 downTo 47).toList(), page("newer", 46).ids())
      assertFalse(page("newer", 46).hasNewer)

      db.add(62)
      db.add(63, time = 99) // Higher rowid, but earlier delivery.
      db.add(64, time = 101)
      assertEquals((31 downTo 2).toList(), page("newer", 1).ids())
      assertEquals((30 downTo 1).toList(), page("older", 31).ids())
      assertEquals(listOf(63), page("older", 1).ids())
      assertEquals(listOf(64, 62), page("newer", 61).ids())
      assertTrue(page("newer", 64).items.isEmpty())
      assertTrue(page("older", 63).items.isEmpty())
      val refresh = InboxQuery.read(db, request + mapOf("direction" to "around", "anchorId" to "31", "size" to 100))
      assertEquals(listOf(64) + (62 downTo 1).toList() + 63, refresh.ids())

      db.delete("inbox_items", "id=?", arrayOf("31"))
      val expired = page("around", 31)
      assertTrue(expired.anchorMissing)
      assertTrue(expired.items.isEmpty())
      assertEquals(63, expired.total)
      assertEquals(62, expired.roomPending)
    }
  }

  @Test fun aLargeRoomReadsOnlyTheCorrectWindowsAndSearchesBeyondThem() = database { db ->
    db.execSQL("""WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i<100000)
      INSERT INTO inbox_items(id,fingerprint,sourceApp,packageName,title,body,receivedAt,kind,
        suggestedTitle,roomKey,roomName)
      SELECT i, 'test-'||i, '테스트', ?, '테스트', CASE WHEN i=1 THEN '목표' ELSE '일반' END, i,
        'memo','','room-a','테스트' FROM ids""", arrayOf(pkg))
    val middle = InboxQuery.read(db, request + mapOf("direction" to "around", "anchorId" to "50000"))
    assertEquals(100000, middle.total)
    assertEquals((50015 downTo 49986).toList(), middle.ids())
    assertTrue(middle.hasOlder && middle.hasNewer)
    val past = InboxQuery.read(db, request + mapOf("direction" to "older", "anchorId" to "49986"))
    assertEquals((49985 downTo 49956).toList(), past.ids())
    val recent = InboxQuery.read(db, request + mapOf("direction" to "newer", "anchorId" to "50015"))
    assertEquals((50045 downTo 50016).toList(), recent.ids())
    assertEquals(listOf(1), InboxQuery.read(db, request + ("search" to "목표")).ids())
  }

  @Test fun aNamesakeAnotherAppOrAnExcludedPhotoCannotServeAsAnchor() = database { db ->
    db.add(1)
    db.add(2, "room-b")
    db.add(3, null)
    db.add(4, null, title = "카카오톡")
    db.add(5)
    db.execSQL("UPDATE inbox_items SET packageName='another.app' WHERE id='5'")
    val around = request + ("direction" to "around")
    for (id in listOf("2", "3", "4", "5")) {
      val result = InboxQuery.read(db, around + ("anchorId" to id))
      assertTrue(result.anchorMissing)
      assertEquals(1, result.total)
      assertTrue(result.items.isEmpty())
    }
    assertTrue(InboxQuery.read(db, around + mapOf("anchorId" to "1", "photos" to true)).anchorMissing)
    val named = InboxConversation.nameKey(pkg, "유진")
    assertEquals(listOf(3), InboxQuery.read(db, around + mapOf("anchorId" to "3", "room" to named)).ids())
    assertEquals(listOf(4), InboxQuery.read(db, around + mapOf("anchorId" to "4", "room" to "")).ids())
  }
}
