package expo.modules.pushoffice

import java.time.Instant
import java.time.LocalTime
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

/** One snapshot of an inline draft. The full editor receives the same parser state. */
internal class CalendarEntry private constructor(
  val draft: QuickEntryDraft,
  private val now: ZonedDateTime,
  private val requestId: String
) {
  companion object {
    const val EXTRA_DRAFT = "calendarEntryDraft"
    private val clock = Regex("""(?:[01][0-9]|2[0-3]):[0-5][0-9]""")
    private val conflictTime = DateTimeFormatter.ofPattern("M월 d일 HH:mm", Locale.KOREAN)

    fun fromMap(input: Map<String, Any?>, now: ZonedDateTime): CalendarEntry {
      val date = requireNotNull(CalendarQuickEntryDate.parse(input["date"] as? String))
      val text = requireNotNull(input["text"] as? String)
      val id = requireNotNull(input["requestId"] as? String)
      require(text.length <= 4096 && id.isNotBlank() && id.length <= 128)
      val draft = QuickEntryDraft(date, now)
      draft.input(text, now)
      input["pickedDate"]?.let { draft.pickDate(requireNotNull(CalendarQuickEntryDate.parse(it as? String))) }
      input["time"]?.let {
        require(it is String && clock.matches(it))
        draft.pickTime(LocalTime.parse(it))
      }
      if (input["allDay"] == true) draft.setAllDay(true)
      return CalendarEntry(draft, now, id)
    }
  }

  private fun result(status: String, message: String? = null) = buildMap {
    put("status", status)
    put("date", draft.date.toString())
    put("title", draft.title)
    draft.time?.let { put("time", it.toString()) }
    draft.endTime?.let { put("endTime", it.toString()) }
    message?.let { put("message", it) }
  }

  private fun validationError(): Map<String, String>? {
    if (draft.shiftMinutes != null || draft.repeatType != "none")
      return result("detail", "반복이나 일정 변경은 상세 입력에서 확인해 주세요.")
    if (draft.date.isBefore(now.toLocalDate())) return result("invalid", "오늘 이후 날짜를 선택해 주세요.")
    draft.error?.let {
      // Commands, ranges and ambiguous sentences cannot become a one-off event.
      return result(if (draft.time == null) "detail" else "invalid", it)
    }
    if (draft.title.isBlank() || draft.title.length > 500)
      return result("invalid", "일정 제목을 입력해 주세요 (500자 이하).")
    if (!draft.allDay && draft.time == null)
      return result("needsTime", "시간을 선택하거나 종일로 지정해 주세요.")
    return null
  }

  private fun record(): ScheduleRecord {
    val (start, end) = draft.bounds(now.zone)
    val timestamp = now.toInstant().toEpochMilli()
    val todayAllDay = draft.allDay && draft.date == now.toLocalDate()
    val row = ScheduleRecord("calendar-$requestId", "local", "event", draft.title.trim(),
      start, endAt = end, isAllDay = draft.allDay, notificationEnabled = !todayAllDay,
      sourceText = draft.source, createdAt = timestamp, updatedAt = timestamp, anchorZone = now.zone.id,
      reminderOffsets = ScheduleReminders.defaults)
    ScheduleTime.validate(row, timestamp)
    return row
  }

  fun preview(): Map<String, String> {
    validationError()?.let { return it }
    record()
    return result("ready")
  }

  /** The caller holds ScheduleSerial across reading existing rows, checking conflicts and persisting. */
  fun save(expectedDate: String, allowOverlap: Boolean, existing: List<ScheduleRecord>,
           persist: (ScheduleRecord) -> String?): Map<String, String> {
    validationError()?.let { return it }
    if (draft.date.toString() != expectedDate)
      return result("invalid", "입력한 날짜가 바뀌었어요. 날짜를 다시 확인해 주세요.")
    val row = record()
    existing.firstOrNull { it.id == row.id }?.let {
      // A second tap or bridge retry has the same request ID. Never upsert over an existing row.
      return if (it.title == row.title && it.startAt == row.startAt && it.endAt == row.endAt &&
        it.isAllDay == row.isAllDay && it.sourceText == row.sourceText) result("saved")
      else result("invalid", "이미 저장된 요청입니다. 일정을 다시 확인해 주세요.")
    }
    if (!allowOverlap) {
      val hits = ScheduleConflicts.find(row, existing, row.createdAt, now.zone)
      if (hits.isNotEmpty()) return result("overlap", hits.joinToString("\n") {
        "${Instant.ofEpochMilli(it.startAt).atZone(now.zone).format(conflictTime)} · ${it.title}"
      })
    }
    return result("saved", persist(row))
  }
}
