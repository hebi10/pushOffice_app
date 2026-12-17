package expo.modules.pushoffice

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.*
import org.junit.Test
import java.util.UUID

class LocalBackupRestoreTest {
  private val context = ApplicationProvider.getApplicationContext<Context>()

  private fun fixture(id: String, title: String = "복원 확인"): ScheduleRecord {
    val now = System.currentTimeMillis()
    return ScheduleRecord(
      id = id, userId = "local", type = "event", title = title,
      startAt = now + 7 * 24 * 60 * 60 * 1000L,
      endAt = null, isAllDay = false, repeatType = "monthly",
      notificationEnabled = false, notificationId = null, sourceText = "",
      createdAt = now, updatedAt = now, anchorZone = "Asia/Seoul"
    )
  }

  @Test fun existingRecordsAreNeverOverwrittenAndRepeatImportAddsNothing() {
    val id = "backup-qa-" + UUID.randomUUID()
    ScheduleStore(context).use { store ->
      val original = fixture(id, "보존할 일정")
      assertEquals(1, store.importBackupRecords(listOf(original)))
      assertEquals(0, store.importBackupRecords(listOf(original.copy(title = "덮어쓰기 금지"))))
      assertEquals("보존할 일정", store.get(id)?.title)
      store.delete(id)
    }
  }

  @Test fun v5MigrationKeepsExistingExclusionsWithoutGuessingOrigins() {
    android.database.sqlite.SQLiteDatabase.create(null).use { db ->
      db.execSQL("CREATE TABLE schedules(id TEXT, excludedStarts TEXT)")
      db.execSQL("INSERT INTO schedules VALUES('old','100,200')")
      ScheduleStore(context).use { it.onUpgrade(db, 5, 6) }
      db.rawQuery("SELECT excludedStarts, originId, originAt FROM schedules", null).use { row ->
        assertTrue(row.moveToFirst())
        assertEquals("100,200", row.getString(0))
        assertTrue(row.isNull(1) && row.isNull(2))
      }
    }
  }

  @Test fun mergeRequiresApprovalAndRestoresExactlyOneMovedOccurrence() {
    val row = fixture("qa-" + UUID.randomUUID()).copy(repeatType = "weekly")
    val at = row.startAt + 7 * 86400000L
    val changed = row.copy(title = "백업의 다른 제목", excludedStarts = listOf(at))
    val moved = row.copy(id = UUID.randomUUID().toString(), startAt = at + 7200000L,
      repeatType = "none", originId = row.id, originAt = at)
    val batch = listOf(moved, changed)
    ScheduleStore(context).use { store ->
      try {
        store.importBackupRecords(listOf(row))
        for (approval in listOf(emptyMap(), mapOf(row.id to row.updatedAt - 1L))) {
          assertThrows(IllegalArgumentException::class.java) { store.importBackupRecords(batch, approval) }
          assertNull(store.get(moved.id))
          assertTrue(store.get(row.id)!!.excludedStarts.isEmpty())
        }
        assertEquals(1, store.importBackupRecords(batch, mapOf(row.id to row.updatedAt)))
        assertEquals(row.title, store.get(row.id)!!.title)
        assertEquals(listOf(at), store.get(row.id)!!.excludedStarts)
        assertEquals(at, store.get(moved.id)!!.originAt)
        assertEquals(row.id, store.get(moved.id)!!.originId)
        assertEquals(0, store.importBackupRecords(batch))
      } finally {
        store.delete(row.id)
        store.delete(moved.id)
      }
    }
  }

  @Test fun invalidBatchAddsNoRecords() {
    val first = fixture("backup-valid-" + UUID.randomUUID())
    val second = fixture("backup-invalid-" + UUID.randomUUID()).copy(
      endAt = System.currentTimeMillis()
    )
    ScheduleStore(context).use { store ->
      assertThrows(IllegalArgumentException::class.java) {
        store.importBackupRecords(listOf(first, second))
      }
      assertNull(store.get(first.id))
      assertNull(store.get(second.id))
    }
  }

  @Test fun duplicateIdsInOneBackupAreRejected() {
    val first = fixture("backup-duplicate-" + UUID.randomUUID())
    ScheduleStore(context).use { store ->
      assertThrows(IllegalArgumentException::class.java) {
        store.importBackupRecords(listOf(first, first))
      }
      assertNull(store.get(first.id))
    }
  }
}
