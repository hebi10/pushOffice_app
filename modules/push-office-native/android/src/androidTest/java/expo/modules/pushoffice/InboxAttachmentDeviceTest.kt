package expo.modules.pushoffice

import android.app.Notification
import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayOutputStream

class InboxAttachmentDeviceTest {
  private val context = ApplicationProvider.getApplicationContext<Context>()
  private val images = InboxAttachment(context)
  private fun read(n: Notification, groups: Boolean = true, pictures: Boolean = true) =
    images.collect(n, "com.test", null, "가족", "사진을 보냈습니다.", emptySet(), groups, pictures, 10, 20)

  private fun chat() = NotificationCompat.Builder(context, "synthetic-chat")
    .setCategory(Notification.CATEGORY_MESSAGE)
    .setShortcutId("stable-conversation")
    .setStyle(NotificationCompat.MessagingStyle(Person.Builder().setName("나").setKey("account-a").build())
      .setConversationTitle("가족 모임")
      .setGroupConversation(true)
      .addMessage(NotificationCompat.MessagingStyle.Message("사진을 보냈습니다.", 20L,
        Person.Builder().setName("발신자").build()).setData("image/jpeg", Uri.parse("content://com.test/msg"))))
    .build()

  @Test fun optInsAreIndependentAndRoomNameIsNotTheSender() {
    val n = chat()
    val groupsOnly = read(n, pictures = false)
    assertNotNull(groupsOnly.roomKey)
    assertEquals("가족 모임", groupsOnly.roomName)
    assertNull(groupsOnly.uri)
    val photosOnly = read(n, groups = false)
    assertNull(photosOnly.roomKey)
    assertNull(photosOnly.roomName)
    assertNotNull(photosOnly.uri)
    assertNull(images.resolve("com.test", photosOnly))
    assertEquals(InboxAttachment.Extra(), read(n, groups = false, pictures = false))
  }

  @Test fun missingConversationIdUsesTheLatestSenderOnlyForDirectMessages() {
    fun message(group: Boolean, room: String? = null) = NotificationCompat.Builder(context, "synthetic-chat")
      .setStyle(NotificationCompat.MessagingStyle(Person.Builder().setName("나").setKey("account-a").build())
        .also { style -> if (room != null) style.setConversationTitle(room) }
        .setGroupConversation(group)
        .addMessage("이전", 15L, Person.Builder().setName("지수").build())
        .addMessage("안녕", 20L, Person.Builder().setName("민지").build()))
      .build()
    fun extra(n: Notification, channel: String? = null, exclude: Set<String> = emptySet()) =
      images.collect(n, "chat.example", channel, "새 대화", "안녕", exclude, true, false, 10, 20)
    val direct = message(false)
    val sender = extra(direct)
    assertEquals("민지", sender.roomName)
    assertEquals(InboxConversation.nameKey("chat.example", "민지", "account-a"), sender.roomKey)
    assertNull(extra(direct, exclude = setOf("민지")).roomKey)
    assertEquals(InboxAttachmentPolicy.roomKey("chat.example", "account-a", "room-1"),
      extra(direct, "room-1").roomKey)
    val group = extra(message(true, "가족 모임"))
    assertEquals("가족 모임", group.roomName)
    assertEquals(InboxConversation.nameKey("chat.example", "가족 모임", "account-a"), group.roomKey)
    assertNull(extra(message(true)).roomKey)
    val unnamed = extra(message(true), "room-2")
    assertEquals(InboxAttachmentPolicy.roomKey("chat.example", "account-a", "room-2"), unnamed.roomKey)
    assertNull(unnamed.roomName)
    assertNull(read(direct, groups = false).roomKey)
    assertNull(read(direct, groups = false).roomName)
  }

  @Test fun aMessageCategoryAloneDoesNotTurnAnotherAppIntoAMessenger() {
    val n = NotificationCompat.Builder(context, "synthetic-chat")
      .setCategory(Notification.CATEGORY_MESSAGE).setContentTitle("민지").build()
    assertNull(read(n).roomKey)
  }

  @Test fun aPlainIconOrUnrelatedPromotionCannotBecomeAChatPhoto() {
    val bitmap = Bitmap.createBitmap(360, 240, Bitmap.Config.ARGB_8888)
    try {
      val n = NotificationCompat.Builder(context, "synthetic-chat").setWhen(20L).setLargeIcon(bitmap).build()
      assertNull(images.resolve("com.test", read(n)))
      n.extras.putParcelable(Notification.EXTRA_PICTURE, bitmap)
      n.category = Notification.CATEGORY_PROMO
      assertNull(images.resolve("com.test", read(n)))
      n.category = Notification.CATEGORY_MESSAGE
      val bytes = requireNotNull(images.resolve("com.test", read(n)))
      assertTrue(bytes.size <= 512000)
      val decoded = requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size))
      assertEquals(360, decoded.width)
      decoded.recycle()
    } finally { bitmap.recycle() }
  }

  @Test fun neverRecoversAnOlderPhotoWhenTheLastMessageHasNoAttachment() {
    val n = chat()
    val style = requireNotNull(NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(n))
    style.addMessage("도착", 21L, Person.Builder().setName("사람").build())
    val update = NotificationCompat.Builder(context, "synthetic-chat").setStyle(style).build()
    val extra = images.collect(update, "com.test", null, "가족", "도착", emptySet(), true, true, 10, 22)
    assertNull(extra.uri)
    assertNull(images.resolve("com.test", extra))
  }

  @Test fun delayedPhotoCompletesOnlyTheSameRetainedMessageOnce() {
    SQLiteDatabase.create(null).use { db ->
      db.execSQL("CREATE TABLE schedules(id TEXT)")
      InboxStore.createTables(db)
      InboxStore.upgradeArchive(db)
      val pkg = "com.kakao.talk"
      val settings = InboxSettings("session", setOf(pkg), emptySet(), 7, 10, optionsConfirmed = true)
      val jpeg = byteArrayOf(1, 2, 3, 4)
      fun post(id: String, image: ByteArray?, event: String = "20", room: String = "chat-a",
        key: String = "key", now: Long = 40, config: InboxSettings = settings): Boolean {
        val values = ContentValues().apply {
          put("id", id)
          put("sourceApp", "테스트")
          put("packageName", pkg)
          put("roomKey", room)
          put("title", "민지")
          put("body", "사진을 보냈습니다.")
          put("receivedAt", now)
          put("kind", "memo")
          put("suggestedTitle", "사진")
        }
        return InboxStore.insertCapture(db, values, key, event, image, config, now)
      }
      db.beginTransaction()
      try {
        assertTrue(post("first", null, now = 25))
        db.execSQL("UPDATE inbox_items SET state='ignore' WHERE id='first'")
        val before = InboxStore.usage(db)
        assertFalse(post("disabled", jpeg, config = settings.copy(preferredImages = false)))
        assertFalse(post("before-consent", jpeg, config = settings.copy(since = 30)))
        assertTrue(post("update", jpeg))
        repeat(3) { assertFalse(post("repeat-$it", byteArrayOf(9), now = 41L + it)) }
        assertEquals(before + 4, InboxStore.usage(db))
        db.rawQuery("""SELECT i.id, i.receivedAt, i.state, i.hasImage, p.jpeg FROM inbox_items i
          LEFT JOIN inbox_photos p ON p.id=i.id""", null).use {
          assertEquals(1, it.count)
          assertTrue(it.moveToFirst())
          assertEquals("first", it.getString(0))
          assertEquals(25L, it.getLong(1))
          assertEquals("ignore", it.getString(2))
          assertEquals(1, it.getInt(3))
          assertArrayEquals(jpeg, it.getBlob(4))
        }
        assertTrue(post("other-message", jpeg, event = "21"))
        assertTrue(post("other-room", jpeg, room = "chat-b"))
        assertTrue(post("other-key", jpeg, key = "another"))
        assertEquals(4L, android.database.DatabaseUtils.queryNumEntries(db, "inbox_photos"))
        val expired = 8 * InboxSettings.DAY
        assertEquals(4, settings.prune(db, expired))
        assertFalse(post("expired", jpeg, now = expired))
        assertEquals(0L, InboxStore.usage(db))
        assertEquals(0L, android.database.DatabaseUtils.queryNumEntries(db, "inbox_items"))
      } finally { db.endTransaction() }
    }
  }

  @Test fun expandedPictureMustBelongToOneCurrentIncomingPhotoNotice() {
    val bitmap = Bitmap.createBitmap(32, 24, Bitmap.Config.ARGB_8888)
    val sender = Person.Builder().setName("발신자").build()
    val body = "사진을 보냈습니다."
    fun notice(text: String = body, previous: Boolean = false, whenAt: Long = 20L, history: Boolean = false): Notification {
      val style = NotificationCompat.MessagingStyle(Person.Builder().setName("나").build())
      if (previous) style.addMessage(body, 15L, sender)
      if (history) style.addHistoricMessage(NotificationCompat.MessagingStyle.Message(body, 15L, sender))
      style.addMessage(text, 20L, sender)
      return NotificationCompat.Builder(context, "synthetic-chat").setWhen(whenAt)
        .setCategory(Notification.CATEGORY_MESSAGE).setStyle(style).build().apply {
          this.`when` = whenAt
          extras.putParcelable(Notification.EXTRA_PICTURE, bitmap)
        }
    }
    try {
      val current = read(notice(), groups = false)
      assertNull(current.roomKey)
      assertEquals("20", current.eventKey)
      assertNotNull(images.resolve("com.test", current))
      assertNull(read(notice(), pictures = false).picture)
      assertNull(read(notice(previous = true)).picture)
      assertNull(read(notice(history = true)).picture)
      assertNull(read(notice(whenAt = 19L)).picture)
      assertNull(read(notice("다음 메시지")).picture)
      assertNull(read(notice("프로필 사진")).picture)
      assertNull(read(notice("사진 한 번만 보기")).picture)
      val caption = "여행 사진에 대해 물어볼게요"
      val textOnly = images.collect(notice(caption), "com.test", null, "가족", caption, emptySet(),
        false, true, 10L, 20L)
      assertNull(textOnly.picture)
      assertEquals("20", textOnly.eventKey)
      val withUri = chat().apply { extras.putParcelable(Notification.EXTRA_PICTURE, bitmap) }
      val direct = read(withUri)
      assertNotNull(direct.uri)
      assertNull(direct.picture)
      assertNull(images.resolve("com.test", direct))
    } finally { bitmap.recycle() }
  }

  @Test fun aRepostedBigPictureMustStillBeWithinConsentAndRetention() {
    val bitmap = Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888)
    val pkg = "com.kakao.talk"
    val postedAt = 8 * InboxSettings.DAY
    val settings = InboxSettings("s", setOf(pkg), emptySet(), 7, 10L, optionsConfirmed = true)
    val cutoff = settings.cutoff(postedAt)
    val n = NotificationCompat.Builder(context, "synthetic-chat").setCategory(Notification.CATEGORY_MESSAGE).build()
    n.extras.putParcelable(Notification.EXTRA_PICTURE, bitmap)
    fun collect(at: Long): InboxAttachment.Extra {
      n.`when` = at
      return images.collect(n, pkg, null, "가족", "사진", emptySet(), false, true, settings.since,
        postedAt, cutoff)
    }
    try {
      assertNull(collect(cutoff).picture)
      assertNull(collect(postedAt + 1).picture)
      val fresh = collect(cutoff + 1)
      assertNull(fresh.eventKey)
      val bytes = requireNotNull(images.resolve(pkg, fresh))
      SQLiteDatabase.create(null).use { db ->
        db.execSQL("CREATE TABLE schedules(id TEXT)")
        InboxStore.createTables(db)
        InboxStore.upgradeArchive(db)
        val values = ContentValues().apply {
          put("id", "synthetic")
          put("sourceApp", "테스트")
          put("packageName", pkg)
          put("title", "가족")
          put("body", "사진")
          put("receivedAt", postedAt)
          put("kind", "memo")
          put("suggestedTitle", "사진")
        }
        db.beginTransaction()
        try {
          assertTrue(InboxStore.insertCapture(db, values, "key", null, bytes, settings, postedAt + 1,
            fresh.pictureAt))
          assertEquals(0L, android.database.DatabaseUtils.queryNumEntries(db, "inbox_photos"))
          assertEquals(1L, android.database.DatabaseUtils.queryNumEntries(db, "inbox_items", "hasImage=0"))
        } finally { db.endTransaction() }
      }
    } finally { bitmap.recycle() }
  }

  @Test fun unknownLengthPipeCanDeliverARealPreviewButNotInvalidBytes() {
    val source = Bitmap.createBitmap(32, 24, Bitmap.Config.ARGB_8888)
    val png = ByteArrayOutputStream()
    try { assertTrue(source.compress(Bitmap.CompressFormat.PNG, 100, png)) }
    finally { source.recycle() }
    fun decode(bytes: ByteArray): Bitmap? {
      val (input, output) = ParcelFileDescriptor.createPipe()
      ParcelFileDescriptor.AutoCloseOutputStream(output).use { it.write(bytes) }
      assertEquals(-1L, input.statSize)
      return images.decode(input)
    }
    val decoded = requireNotNull(decode(png.toByteArray()))
    try { assertEquals(32, decoded.width) } finally { decoded.recycle() }
    assertNull(decode(byteArrayOf(1, 2, 3)))
    assertNull(decode(byteArrayOf()))
  }

  @Test fun rejectsImagesAndConversationMetadataOnHiddenStaleOrBlockedMessages() {
    val n = chat()
    fun collect(title: String = "가족", since: Long = 10L, excluded: Set<String> = emptySet()) =
      images.collect(n, "com.test", null, title, "사진을 보냈습니다.", excluded, true, true, since, 30)
    assertEquals(InboxAttachment.Extra(), collect(title = "일회용 사진"))
    assertEquals(InboxAttachment.Extra(), collect(since = 21L))
    assertEquals(InboxAttachment.Extra(), collect(excluded = setOf("모임")))
    n.visibility = Notification.VISIBILITY_SECRET
    assertEquals(InboxAttachment.Extra(), collect())
  }
}
