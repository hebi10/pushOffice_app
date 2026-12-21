package expo.modules.pushoffice

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.security.MessageDigest
import java.text.Normalizer
import java.util.Base64

/** Additional metadata must be safe independently of the ordinary title/body checks. */
internal object InboxAttachmentPolicy {
  private val separators = Regex("""[\s\p{Z}\p{Cf}\p{P}]+""")
  private val concealed = Regex(
    """(?:한번|1회|일회)(?:만|용|보기|볼수|열람)|사라지|사라질|휘발성|비공개|비밀채팅|숨겨|숨김|""" +
    """보려면(?:잠금|앱)|잠금해제|내용을표시할수없|새(?:로운)?(?:알림|메시지)[이가]?있습니다|""" +
    """viewonce|onetime|disappearing|vanishmode|contenthidden|hiddencontent|newmessage$|unlocktoview|""" +
    """프로필(?:사진|이미지)|사진에좋아요|profile(?:image|photo|picture)|likedyourphoto""",
    RegexOption.IGNORE_CASE)

  fun visible(value: String, keywords: Set<String>): Boolean {
    if (!InboxPolicy.accepts("", value, keywords)) return false
    return !concealed.containsMatchIn(Normalizer.normalize(value, Normalizer.Form.NFKC).replace(separators, ""))
  }

  // Only an app-scoped conversation ID, never a person's name, group label, or notification key.
  fun roomKey(pkg: String, account: String?, id: String?): String? {
    if (id.isNullOrBlank() || id.length > 1024 || (account?.length ?: 0) > 1024) return null
    return Base64.getUrlEncoder().withoutPadding().encodeToString(digest(listOf(pkg, account.orEmpty(), id)))
  }

  // A publisher can reuse a notification key indefinitely. Prefer the message's own
  // timestamp across re-posts, falling back to the OS post time when it is absent.
  fun fingerprint(pkg: String, key: String, title: String, body: String, room: String?,
    eventKey: String?, receivedAt: Long, photo: ByteArray?): String {
    val parts = listOfNotNull(pkg, key, title, body, room, eventKey ?: "post:$receivedAt")
    return Base64.getEncoder().encodeToString(digest(parts, if (eventKey == null) photo else null))
  }

  private fun digest(parts: List<String>, photo: ByteArray? = null): ByteArray {
    val hash = MessageDigest.getInstance("SHA-256")
    for (part in parts) {
      val bytes = part.toByteArray(Charsets.UTF_8)
      hash.update(bytes.size.toString().toByteArray(Charsets.US_ASCII))
      hash.update(':'.code.toByte())
      hash.update(bytes)
    }
    if (photo != null) hash.update(photo)
    return hash.digest()
  }

  private const val MAX_INPUT_BYTES = 4_000_000

  /** A pipe has no declared length. Require EOF and read at most one byte beyond the limit. */
  fun readBytes(stream: InputStream, length: Long, ready: () -> Boolean): ByteArray? {
    if (length != -1L) {
      if (length !in 1L..MAX_INPUT_BYTES.toLong()) return null
      val buffer = ByteArray(length.toInt())
      var used = 0
      while (used < buffer.size) {
        val n = stream.read(buffer, used, buffer.size - used)
        if (n <= 0) return null
        used += n
      }
      return buffer
    }
    val buffer = ByteArray(16 * 1024)
    val out = ByteArrayOutputStream(buffer.size)
    while (ready()) {
      val remaining = MAX_INPUT_BYTES - out.size()
      val n = stream.read(buffer, 0, minOf(buffer.size, remaining + 1))
      if (n < 0) return if (out.size() == 0) null else out.toByteArray()
      if (n == 0 || n > remaining) return null
      out.write(buffer, 0, n)
    }
    return null
  }

  const val MAX_EDGE = 1280
  fun sampleSize(width: Int, height: Int): Int? {
    if (width !in 1..16384 || height !in 1..16384 || width.toLong() * height > 32_000_000L) return null
    var sample = 1
    while (maxOf(width, height) > MAX_EDGE * sample) sample *= 2
    return sample
  }
}
