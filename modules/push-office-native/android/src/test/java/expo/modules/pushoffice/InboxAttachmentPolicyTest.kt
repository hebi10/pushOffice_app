package expo.modules.pushoffice

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream

class InboxAttachmentPolicyTest {
  @Test fun separatePostsWithTheSameKeyAndContentAreKeptButReplaysCollapse() {
    fun id(posted: Long, event: String? = null, photo: ByteArray? = null) =
      InboxAttachmentPolicy.fingerprint("pkg", "same-key", "sender", "사진", null, event, posted, photo)
    val image = byteArrayOf(1, 2)
    assertEquals(id(100), id(100))
    assertNotEquals(id(100), id(101))
    assertNotEquals(id(100, photo = image), id(101, photo = image))
    assertEquals(id(100, photo = image), id(100, photo = image.copyOf()))
    assertNotEquals(id(100, photo = image), id(100, photo = byteArrayOf(1)))
    assertEquals(id(100, "90"), id(101, "90"))
    assertNotEquals(id(100, "90"), id(101, "91"))
  }

  @Test fun roomIdentityNeverFallsBackToLabelsAndIsScopedByPublisherAndAccount() {
    val key = InboxAttachmentPolicy.roomKey("com.test", "user-a", "same-name-1")
    assertNotNull(key)
    assertEquals(key, InboxAttachmentPolicy.roomKey("com.test", "user-a", "same-name-1"))
    assertNotEquals(key, InboxAttachmentPolicy.roomKey("com.test", "user-b", "same-name-1"))
    assertNotEquals(key, InboxAttachmentPolicy.roomKey("com.other", "user-a", "same-name-1"))
    assertNotEquals(key, InboxAttachmentPolicy.roomKey("com.test", "user-a", "same-name-2"))
    assertFalse(key!!.contains("user-a") || key.contains("same-name"))
    assertNull(InboxAttachmentPolicy.roomKey("com.test", "user-a", null))
    assertNull(InboxAttachmentPolicy.roomKey("com.test", "user-a", "  "))
    assertNull(InboxAttachmentPolicy.roomKey("com.test", "user-a", "x".repeat(4097)))
  }

  @Test fun concealedOneTimeAndSensitiveLabelsDoNotUnlockAttachments() {
    for (label in listOf("사진 한 번만 보기", "내용이 숨겨져 있습니다", "1회 보기", "사라지는 사진",
      "새 메시지가 있습니다", "View once", "One-time photo", "Disappearing photo", "Sensitive content hidden",
      "내일 인증번호를 보낼게요", "입금 알림", "비공개 채팅", "기밀자료", "잠금 해제 후 확인하세요",
      "프로필 사진이 변경되었습니다.", "Liked your photo", "Profile image has been updated",
      "사진을 한 번 볼 수 있습니다.", "사진을 보려면 앱을 열어 주세요")) {
      assertFalse(label, InboxAttachmentPolicy.visible(label, setOf("기밀")))
    }
    assertTrue(InboxAttachmentPolicy.visible("가족 모임", setOf("기밀")))
    assertTrue(InboxAttachmentPolicy.visible("사진을 보냈습니다.", emptySet()))
  }

  @Test fun compressedPicturesCannotRequestUnboundedPixelBuffers() {
    assertNull(InboxAttachmentPolicy.sampleSize(-1, 30))
    assertNull(InboxAttachmentPolicy.sampleSize(Int.MAX_VALUE, Int.MAX_VALUE))
    assertNull(InboxAttachmentPolicy.sampleSize(30, 30000))
    assertNull(InboxAttachmentPolicy.sampleSize(8192, 8192))
    assertEquals(1, InboxAttachmentPolicy.sampleSize(640, 480))
    assertEquals(4, InboxAttachmentPolicy.sampleSize(3024, 4032))
  }

  @Test fun unknownSizeRequiresEofBeforeTheByteAndTimeLimits() {
    val bytes = byteArrayOf(1, 2, 3)
    fun load(data: ByteArray, length: Long, ready: () -> Boolean = { true }) =
      InboxAttachmentPolicy.readBytes(ByteArrayInputStream(data), length, ready)
    assertArrayEquals(bytes, load(bytes, -1))
    assertArrayEquals(bytes, load(bytes, 3))
    assertNull(load(bytes, 4))
    assertNull(load(bytes, 4_000_001))
    assertNull(load(bytes, 0))
    assertNull(load(bytes, -2))
    assertNull(load(byteArrayOf(), -1))
    var polls = 0
    assertNull(load(bytes, -1) { ++polls == 1 })
    assertEquals(4_000_000, load(ByteArray(4_000_000), -1)?.size)
    val over = ByteArrayInputStream(ByteArray(4_000_010))
    assertNull(InboxAttachmentPolicy.readBytes(over, -1) { true })
    assertEquals(9, over.available())
  }
}
