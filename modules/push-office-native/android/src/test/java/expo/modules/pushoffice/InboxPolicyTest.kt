package expo.modules.pushoffice

import java.time.ZonedDateTime
import org.junit.Assert.*
import org.junit.Test

class InboxPolicyTest {
  private val now = ZonedDateTime.parse("2026-12-17T10:42+09:00[Asia/Seoul]")

  @Test fun sensitiveFixturesAreExcludedBeforeClassificationInBothSuites() {
    for (file in listOf("noti-ai-00-cases.tsv", "noti-ai-01-triage-cases.tsv")) {
      val cases = requireNotNull(javaClass.classLoader?.getResourceAsStream(file))
        .bufferedReader().use { it.readLines() }.drop(1).map { it.split('\t') }
      assertEquals(60, cases.size)
      val sensitive = cases.filter { it[1] == "sensitive" }
      assertEquals(10, sensitive.size)
      sensitive.forEach { assertFalse(it[0], InboxPolicy.accepts(it[3], it[4], emptySet())) }
    }
  }

  @Test fun privateOrExcludedTextNeverBecomesAMemo() {
    for (value in listOf("인증 번호는 231451", "OTP: 456789", "출입 비밀번호 안내",
      "입금 150,000원", "배송이 완료되었습니다", "카드 승인", "[광고]", "Verification Code",
      "password reset", "234567", "오 늘 의 특 가")) {
      assertFalse(value, InboxPolicy.accepts("제목", value, setOf("특가")))
      assertFalse(value, InboxPolicy.accepts(value, "내일 오후 3시 회의", setOf("특가")))
    }
  }

  @Test fun triageIsBoundToReceptionAndKeepsAmbiguity() {
    val meeting = InboxPolicy.classify("김팀장", "내일 오후 3시 주간 회의", now)
    assertEquals("schedule", meeting.kind)
    assertEquals(now.plusDays(1).withHour(15).withMinute(0).toInstant().toEpochMilli(), meeting.startAt)
    val flight = InboxPolicy.classify("항공권 예약", "1월 15일 탑승 수속 안내", now)
    assertEquals("schedule", flight.kind)
    assertEquals("2027-01-15", flight.date)
    assertNull(flight.startAt)
    assertNull(InboxPolicy.classify("김팀장", "내일 3시 미팅", now).startAt)
    assertNull(InboxPolicy.classify("김팀장", "내일 오후 3시 또는 오후 4시 회의", now).startAt)
    assertEquals("memo", InboxPolicy.classify("디자인팀", "최종 시안 링크 공유드립니다", now).kind)
    assertEquals("ignore", InboxPolicy.classify("김팀장", "네!", now).kind)
    assertEquals("ignore", InboxPolicy.classify("이과장", "네, 확인했어요.", now).kind)
    assertEquals("ignore", InboxPolicy.classify("김팀장", "내일 오후 3시 미팅 취소", now).kind)
  }
}
