package expo.modules.pushoffice

import android.database.sqlite.SQLiteDatabase
import org.junit.Assert.*
import org.junit.Test

/** Exercise real archive rows and ordering without needing access to anyone's notifications. */
class InboxDestinationDeviceTest {
  private val messenger = "org.telegram.messenger"
  private val other = "com.example.test"
  private val active = InboxSettings("active", setOf(messenger, other), emptySet(), 0, 0)

  private fun database(test: (SQLiteDatabase) -> Unit) = SQLiteDatabase.create(null).use { db ->
    db.execSQL("CREATE TABLE schedules(id TEXT)")
    InboxStore.createTables(db)
    InboxStore.upgradeArchive(db)
    test(db)
  }

  private fun SQLiteDatabase.add(id: String, key: String? = "room-a", pkg: String = messenger,
    at: Long = 100, state: String = "pending", title: String = "유진") {
    execSQL("""INSERT INTO inbox_items(id,fingerprint,sourceApp,packageName,title,body,receivedAt,kind,
      suggestedTitle,state,roomKey,roomName) VALUES(?,?,'테스트',?,?,'약속 확인',?,'memo','',?,?,?)""",
      arrayOf<Any?>(id, "destination-$id", pkg, title, at, state, key, key?.let { title }))
  }

  private fun SQLiteDatabase.locate(id: String?, pkg: String = messenger,
    settings: InboxSettings = active, granted: Boolean = true) =
    InboxDestination.resolve(this, settings, granted, pkg, id) { "설치된 앱" }

  private fun SQLiteDatabase.checkPage(id: String, page: Int, room: String?, settings: InboxSettings = active) {
    val result = locate(id, settings = settings)
    assertEquals("ready", result["status"])
    assertEquals(id, result["itemId"])
    assertEquals(page, result["page"])
    assertEquals(room, result["roomKey"])
    assertEquals(room?.let { "유진" }, result["roomName"])
    assertEquals(settings.preferredConversations, result["groupingEnabled"])
    val visible = InboxQuery.read(this, mapOf("mode" to "items", "source" to messenger,
      "room" to room, "page" to page, "size" to 30), grouping = settings.preferredConversations)
    assertEquals(page, visible.page)
    assertTrue(visible.items.any { it["id"] == id })
  }

  @Test fun equalTimeArrivalsMoveTheTargetAcrossPagesIncludingOrganizedItems() = database { db ->
    db.add("newer", at = 101, state = "schedule")
    db.add("earlier-insert")
    db.add("target")
    repeat(28) { db.add("row-$it", state = if (it % 2 == 0) "ignore" else "memo") }
    db.add("unrelated", "room-b")
    db.add("different-app", pkg = other)
    db.add("older", at = 99)
    db.checkPage("target", 1, "room-a")
    db.add("arrival")
    db.checkPage("target", 2, "room-a")
    val target = db.locate("target")
    assertEquals(messenger, target["packageName"])
    assertEquals("테스트", target["name"])
    assertEquals(true, target["canGroup"])
    assertEquals(setOf("status", "packageName", "name", "canGroup", "groupingEnabled", "page",
      "roomKey", "roomName", "itemId"), target.keys)
  }

  @Test fun olderNamesakeChangesWhichNewerLegacyRowsBelongToTheRoom() = database { db ->
    db.add("target")
    repeat(28) { db.add("row-$it") }
    db.add("legacy", null)
    db.add("inferred", InboxConversation.nameKey(messenger, "유진"))
    db.checkPage("target", 2, "room-a")
    db.add("older-namesake", "room-b", at = 90)
    db.checkPage("target", 1, "room-a")
  }

  @Test fun uncertainTargetsAndGroupingOffUseTheWholeAppEvenWhenOneNameMatches() = database { db ->
    db.add("target")
    db.add("other", null, title = "테스트")
    db.add("legacy", null)
    db.add("unscoped", InboxConversation.nameKey(messenger, "유진"))
    repeat(30) { db.add("row-$it", "room-b", title = "민지") }
    db.checkPage("other", 2, null)
    db.checkPage("legacy", 2, null)
    db.checkPage("unscoped", 2, null)
    db.checkPage("target", 2, null, active.copy(preferredConversations = false))
    db.add("scoped", InboxConversation.nameKey(messenger, "유진", "account"))
    db.checkPage("scoped", 1, null)
  }

  @Test fun missingExpiredAndInactiveTargetsDoNotExposeRoomMetadata() = database { db ->
    db.add("target")
    assertEquals("missing", db.locate("target", pkg = other)["status"])
    assertEquals("missing", db.locate("")["status"])
    val revoked = db.locate("target", granted = false)
    assertEquals("inactive", revoked["status"])
    assertNull(revoked["roomKey"])
    assertNull(revoked["roomName"])
    assertNull(revoked["itemId"])
    assertEquals("inactive", db.locate("target", settings = active.copy(session = null))["status"])
    val limited = active.copy(days = 7)
    assertEquals(1, limited.prune(db, 100 + 7 * InboxSettings.DAY))
    val expired = db.locate("target", settings = limited)
    assertEquals("missing", expired["status"])
    assertEquals("설치된 앱", expired["name"])
    assertEquals(true, expired["canGroup"])
    assertNull(expired["roomKey"])
    assertNull(expired["itemId"])
  }

  @Test fun widgetAllowsAnEmptySelectedAppAndRechecksAccessAndGrouping() = database { db ->
    val empty = db.locate(null)
    assertEquals("ready", empty["status"])
    assertEquals("설치된 앱", empty["name"])
    assertEquals(1, empty["page"])
    assertEquals(true, empty["canGroup"])
    assertEquals(false, db.locate(null, other)["canGroup"])
    db.add("target", pkg = other)
    val custom = db.locate(null, other)
    assertEquals(true, custom["canGroup"])
    assertNull(custom["itemId"])
    assertNull(custom["roomKey"])
    assertEquals("unavailable", db.locate(null, other, active.copy(packages = setOf(messenger)))["status"])
    assertEquals("unavailable", InboxDestination.resolve(db, active, true, other, null,
      installed = { false }) { error("uninstalled app") }["status"])
    assertEquals("inactive", db.locate(null, granted = false)["status"])
  }
}
