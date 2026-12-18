package expo.modules.pushoffice

import android.app.Notification
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.*
import org.junit.Test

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

  @Test fun aPlainIconOrUnrelatedPromotionCannotBecomeAChatPhoto() {
    val bitmap = Bitmap.createBitmap(360, 240, Bitmap.Config.ARGB_8888)
    try {
      val n = NotificationCompat.Builder(context, "synthetic-chat").setLargeIcon(bitmap).build()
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
