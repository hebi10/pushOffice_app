package expo.modules.pushoffice

import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

internal data class InboxAgendaSettings(val days: Int = 1, val enabled: Boolean = false, val time: String = "09:00") {
  init {
    require(days in setOf(1, 3, 7, 14)) { "일정 요약 기간을 확인해 주세요." }
    require(Regex("""(?:[01][0-9]|2[0-3]):[0-5][0-9]""").matches(time)) { "요약 시각을 00:00~23:59로 입력해 주세요." }
  }

  fun version(zone: ZoneId) = "$days/$time/${zone.id}"

  /** Preserve an inexact alarm still due today. Yesterday's reminder must not announce today's data. */
  fun reserve(now: ZonedDateTime, pushEnabled: Boolean, previous: ReminderReservation?): ReminderReservation? {
    if (!pushEnabled || !enabled) return null
    val clock = LocalTime.parse(time)
    fun at(offset: Long) = now.toLocalDate().plusDays(offset).atTime(clock).atZone(now.zone).toInstant().toEpochMilli()
    val today = at(0)
    val next = if (today > now.toInstant().toEpochMilli()) today else at(1)
    return ReminderLifecycle.choose(previous?.takeIf { it.at == next || it.at == today },
      ID, KIND, version(now.zone), next)
  }

  companion object {
    const val ID = "daily"
    const val KIND = "inbox-agenda"
  }
}

internal class InboxAgendaWindow(now: ZonedDateTime, days: Int) {
  private val zone = now.zone
  val asOf = now.toInstant().toEpochMilli()
  val firstDate = now.toLocalDate()
  val untilDate = firstDate.plusDays(days.toLong())
  val first = firstDate.atStartOfDay(zone).toInstant().toEpochMilli()
  val until = untilDate.atStartOfDay(zone).toInstant().toEpochMilli()

  fun events(records: List<ScheduleRecord>, sources: Set<String>): List<WidgetEvent> {
    val rows = mutableListOf<Pair<Long, WidgetEvent>>()
    for (record in records) {
      if (record.id !in sources && record.originId !in sources) continue
      var after = first - 1
      while (true) {
        val at = ScheduleTime.nextOccurrence(record, after, zone) ?: break
        if (at >= until) break
        val local = Instant.ofEpochMilli(at).atZone(zone)
        val label = if (record.isAllDay) local.format(day) + " 종일" else local.format(dateTime)
        rows.add(at to WidgetEvent(record.id, label, record.title,
          occurrenceAt = at.takeIf { record.repeatType != "none" }))
        if (record.repeatType == "none") break
        after = at
      }
    }
    return rows.sortedBy { it.first }.map { it.second }
  }

  private companion object {
    val day = DateTimeFormatter.ofPattern("M/d", Locale.ROOT)
    val dateTime = DateTimeFormatter.ofPattern("M/d HH:mm", Locale.ROOT)
  }
}

internal data class InboxAgendaSnapshot(
  val days: Int, val enabled: Boolean, val time: String, val pending: Int, val events: List<WidgetEvent>
) {
  fun toMap(): Map<String, Any> = mapOf(
    "days" to days, "enabled" to enabled, "time" to time, "pending" to pending,
    "events" to events.map {
      mapOf("id" to it.id, "time" to it.time, "title" to it.title, "occurrenceAt" to it.occurrenceAt)
    }
  )

  fun notification(): Pair<String, String>? {
    if (events.isEmpty() && pending == 0) return null
    val range = if (days == 1) "오늘" else "${days}일 이내"
    if (events.isEmpty()) return "$range 검토할 일정 후보 ${pending}건" to
      "저장한 일정 0건 · 날짜와 시간을 확인하고 필요한 일정만 저장하세요."
    val lines = buildList {
      if (pending > 0) add("검토할 일정 후보 ${pending}건")
      events.take(5).forEach { add("${it.time} ${it.title}") }
      if (events.size > 5) add("외 ${events.size - 5}건")
    }
    return "$range 알림 일정 ${events.size}건" to lines.joinToString("\n")
  }
}
