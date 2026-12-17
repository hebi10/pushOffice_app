package expo.modules.pushoffice

import java.text.Normalizer
import java.time.ZonedDateTime
import java.util.Locale

internal data class InboxSuggestion(val kind: String, val title: String, val startAt: Long? = null, val date: String? = null)

internal object InboxPolicy {
  private val separators = Regex("""[\s\p{Z}\p{Cf}._-]+""")
  private val blocked = Regex("""인증번호|인증코드|인증문자|본인인증|비밀번호|비번|패스워드|보안코드|인증키|출입번호|인증숫자|공동현관|일회용|otp|verificationcode|securitycode|password|passcode|pin번호|signincode|login|카드승인|카드사용|체크카드|신용카드|입금|출금|송금|이체|거래내역|잔액|금융|은행|결제|계좌|광고|배송|택배|쿠폰|할인|이벤트당첨|특가""")
  private val bareCode = Regex("""(?:^|[^\d])\d{4,8}(?!\d|년|월|일|시|분)""")
  private val reply = Regex("""(?:네+[,\s]+확인했(?:어요|습니다)|네+|넵+|예+|응+|ㅇ+|ㅋ+|ㅎ+|감사(?:합니다)?|확인(?:했습니다)?|알겠(?:어요|습니다)|좋아요|ok(?:ay)?|thanks|👍)[\s.!~]*""", RegexOption.IGNORE_CASE)
  private val travel = Regex("""탑승|항공편|수속|출국|출발|출석|마감""")
  private val monthDay = Regex("""\d{1,2}월\s*\d{1,2}일""")

  private fun normalize(value: String) = Normalizer.normalize(value, Normalizer.Form.NFKC)
    .lowercase(Locale.ROOT).replace(separators, "")

  fun accepts(title: String, body: String, keywords: Set<String>): Boolean {
    if (title.length > 4096 || body.length !in 1..4096 || body.isBlank() ||
        NotificationSuggestionPolicy.isSensitive(title, body)) return false
    val combined = normalize("$title $body")
    return !blocked.containsMatchIn(combined) &&
      !bareCode.containsMatchIn(normalize(body)) && !bareCode.containsMatchIn(normalize(title)) &&
      keywords.none { normalize(it).let { term -> term.isNotEmpty() && term in combined } }
  }

  fun classify(title: String, body: String, now: ZonedDateTime): InboxSuggestion {
    val combined = "$title $body".trim()
    val brief = body.trim().take(120)
    if (ScheduleLanguage.isChange(combined) || reply.matches(body.trim()))
      return InboxSuggestion("ignore", brief)
    val decision = NotificationIntentPolicy.classify(title, body, now)
    val dateToken = ScheduleLanguage.dates(combined).singleOrNull()?.value
    if (decision.triage == NotificationTriage.DISCARD &&
        !(dateToken != null && travel.containsMatchIn(combined))) return InboxSuggestion("memo", brief)
    val date = dateToken?.let {
      runCatching {
        val value = ScheduleLanguage.resolveDate(it, now).first
        // Only offer the next year for an unqualified month/day. Never add an arbitrary hour.
        if (value.isBefore(now.toLocalDate()) && monthDay.matches(it)) value.plusYears(1) else value
      }.getOrNull()
    }
    val time = decision.startAt.takeIf { ScheduleLanguage.repeatWords(combined).isEmpty() }
    return InboxSuggestion("schedule", decision.title.ifBlank { brief }, time, date?.toString())
  }
}
