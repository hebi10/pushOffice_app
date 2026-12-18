package expo.modules.pushoffice

import org.junit.Assert.*
import org.junit.Test

class InboxConversationTest {
  private fun sender(title: String, body: String = "내일 만날까요?") =
    InboxConversation.fallback("com.kakao.talk", "카카오톡", title, body)

  @Test fun recognisesChatPackagesWithoutMatchingLookalikes() {
    for (pkg in listOf("com.kakao.talk", "com.instagram.android", "jp.naver.line.android",
      "org.telegram.messenger", "com.whatsapp", "com.facebook.orca", "com.discord",
      "org.thoughtcrime.securesms", "com.google.android.apps.messaging", "com.samsung.android.messaging")) {
      assertTrue(pkg, InboxConversation.isMessenger(pkg))
    }
    assertFalse(InboxConversation.isMessenger("com.kakao.talk.fake"))
    assertFalse(InboxConversation.isMessenger("fake.com.instagram.android"))
  }

  @Test fun archiveUsesTheConversationTitleBeforeLookingForAnExplicitSender() {
    assertEquals("가족 모임", sender("  가족  모임 ", "민지: 저녁 먹자"))
    assertEquals("민지", sender("카카오톡", "민지: 저녁 먹자"))
    assertEquals("지수", sender("", "지수： 내일 봐요"))
    assertEquals("ji.su", InboxConversation.fallback("com.instagram.android", "Instagram",
      "Instagram", "ji.su: 안녕"))
    assertEquals("민지", sender("민지님이 보낸 메시지"))
    assertEquals("민지", sender("카카오톡", "민지님이 사진을 보냈습니다."))
  }

  @Test fun aMessageBodySummaryOrActivityIsNotAName() {
    for (title in listOf("", "카카오톡", "KakaoTalk", "com.kakao.talk", "새 메시지",
      "메시지 3개", "3 new messages", "2개의 새 메시지", "내용이 숨겨져 있습니다",
      "새로운 알림이 있습니다", "인증번호", "https://example.com", "13:00", "a".repeat(121))) {
      assertNull(title, sender(title))
    }
    for (body in listOf("https://example.com", "13:00에 만나요", "내용이 숨겨져 있습니다",
      "민지: 한 번만 보기", "인증번호: 123456", "민지님이 회원님을 팔로우하기 시작했습니다.")) {
      assertNull(body, sender("카카오톡", body))
    }
    assertNull(sender("민지", "민지님이 회원님의 게시물을 좋아합니다."))
    assertNull(sender("민지", "사진 한 번만 보기"))
    assertNull(sender("민지", "메시지 내용이 숨겨져 있습니다"))
  }

  @Test fun nameKeysAreScopedAndCannotCollideWithRealConversationIds() {
    val key = InboxConversation.nameKey("pkg", "민지", "account-A")
    assertTrue(key.startsWith("name:"))
    assertFalse(key.contains("민지") || key.contains("account-A"))
    assertEquals(key, InboxConversation.nameKey("pkg", " 민지 ", "account-A"))
    assertNotEquals(key, InboxConversation.nameKey("pkg", "민지", "account-B"))
    assertNotEquals(key, InboxConversation.nameKey("other", "민지", "account-A"))
    assertNotEquals(key, InboxConversation.nameKey("pkg", "지수", "account-A"))
    assertNotEquals(key, InboxAttachmentPolicy.roomKey("pkg", "account-A", "민지"))
  }
}
