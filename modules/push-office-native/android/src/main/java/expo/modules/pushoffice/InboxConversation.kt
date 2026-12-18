package expo.modules.pushoffice

import java.text.Normalizer

/** Source labels can be localized or copied by unrelated apps. Match exact package IDs instead. */
internal object InboxConversation {
  private val messengers = setOf(
    "com.kakao.talk", "com.instagram.android", "com.instagram.lite", "jp.naver.line.android",
    "org.telegram.messenger", "org.telegram.messenger.web", "org.thunderdog.challegram",
    "com.whatsapp", "com.whatsapp.w4b", "com.facebook.orca", "com.facebook.mlite",
    "org.thoughtcrime.securesms", "com.discord", "com.tencent.mm", "com.viber.voip",
    "com.Slack", "com.microsoft.teams", "com.google.android.apps.dynamite",
    "com.google.android.apps.messaging", "com.samsung.android.messaging", "com.android.messaging", "com.android.mms"
  )

  fun isMessenger(pkg: String) = pkg in messengers

  private val spaces = Regex("""[\p{Z}\t]+""")
  private val appLabel = Regex("""카카오톡|kakaotalk|인스타그램|instagram|whatsapp|telegram|line|messenger|discord|signal""",
    RegexOption.IGNORE_CASE)
  private val summary = Regex(
    """(?:\d+\s*(?:[개건]의?)?\s*)?(?:새(?:로운)?|new)?\s*(?:메[시세]지|알림|문자|대화|채팅|messages?|notifications?)""" +
    """(?:\s*\d+\s*[개건]?)?(?:\s*도착)?[.!]?""", RegexOption.IGNORE_CASE)
  private val activity = Regex(
    """님이 (?:회원님의|내 |나를|게시물|스토리|댓글|라이브)|(?:팔로우하기 시작|게시물을 좋아|스토리를 좋아)""" +
    """|(?:liked your|started following you|commented on your|posted a story|started a live video)""",
    RegexOption.IGNORE_CASE)
  private val prefix = Regex("""^([^:：\r\n]{1,64})[:：][ \t]+\S""")
  private val delivery = Regex(
    """^(.{1,64}?)님이 (?:보낸 (?:메시지|사진)|(?:회원님에게 )?(?:메시지를|사진을) 보냈(?:습니다|어요))[.!]?$""")

  private fun clean(name: String) = Normalizer.normalize(name.trim(), Normalizer.Form.NFC).replace(spaces, " ")

  // A presentation group is distinct from an authoritative Android conversation ID.
  fun nameKey(pkg: String, name: String, account: String? = null): String =
    "name:" + requireNotNull(InboxAttachmentPolicy.roomKey(pkg, account, clean(name)))

  /** Only for a known messaging source. Never interpret an arbitrary message as a display name. */
  fun fallback(pkg: String, sourceApp: String, title: String, body: String): String? {
    if (!InboxAttachmentPolicy.visible(body, emptySet()) || activity.containsMatchIn(body) ||
      (title.isNotBlank() && !InboxAttachmentPolicy.visible(title, emptySet()))) return null
    fun generic(name: String) = name.isBlank() || name == pkg || name.equals(sourceApp.trim(), ignoreCase = true) ||
      appLabel.matches(name) || summary.matches(name)
    val label = clean(title)
    val genericTitle = generic(label)
    val text = if (genericTitle) body.trim() else label
    val candidate = delivery.matchEntire(text)?.groupValues?.get(1)
      ?: prefix.find(text)?.groupValues?.get(1)
      ?: label.takeUnless { genericTitle } ?: return null
    val name = clean(candidate)
    return name.takeIf { it.length <= 120 && it.none(Char::isISOControl) && ':' !in it && '：' !in it && !generic(it) &&
      !activity.containsMatchIn(it) && it.any(Char::isLetterOrDigit) &&
      (it == title || InboxAttachmentPolicy.visible(it, emptySet())) }
  }
}
