package expo.modules.pushoffice

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import java.util.UUID
import org.junit.Assert.*
import org.junit.Test

class InboxCalendarTransferDeviceTest {
  @Test fun onlyCommittedSchedulesReturnTheirActualDeviceId() = ScheduleSerial.withLock {
    val context = ApplicationProvider.getApplicationContext<Context>()
    ScheduleStore(context).use { store ->
      val db = store.writableDatabase
      val now = System.currentTimeMillis()
      db.beginTransaction()
      try {
        fun choice(kind: String, startAt: Long = now + 300000L): Map<String, Any> {
          val id = UUID.randomUUID().toString()
          db.execSQL("""INSERT INTO inbox_items(id,fingerprint,sourceApp,packageName,title,body,receivedAt,kind,suggestedTitle)
            VALUES(?,?,'테스트','com.test','확인','테스트',?,'schedule','회의')""", arrayOf<Any>(id,id,now))
          return mapOf("id" to id, "kind" to kind, "title" to "회의", "startAt" to startAt)
        }
        val first = choice("schedule")
        val second = choice("schedule",now + 600000L)
        val rows = listOf(first, choice("memo"), choice("ignore"), second)
        val ids = rows.map { InboxStore.applyChoice(store,it,now - 1) }
        assertNull(ids[1])
        assertNull(ids[2])
        assertNotEquals(ids[0],ids[3])
        for (i in listOf(0,3)) {
          val id = checkNotNull(ids[i])
          assertNotEquals(rows[i]["id"],id)
          val event = store.get(id)
          assertEquals("회의",event?.title)
          assertEquals(rows[i]["startAt"],event?.startAt)
          assertEquals("",event?.sourceText)
        }
        val duplicate = choice("schedule")
        assertThrows(IllegalArgumentException::class.java) {
          InboxStore.applyChoice(store,duplicate,now - 1)
        }
        db.rawQuery("SELECT state FROM inbox_items WHERE id=?",arrayOf(duplicate["id"] as String)).use {
          assertTrue(it.moveToFirst())
          assertEquals("pending",it.getString(0))
        }
      } finally {
        db.endTransaction()
      }
    }
  }
}
