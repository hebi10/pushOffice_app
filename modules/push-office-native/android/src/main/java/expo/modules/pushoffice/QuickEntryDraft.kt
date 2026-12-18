package expo.modules.pushoffice

import java.io.Serializable
import java.time.Duration
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime

/** One editor session. Only values are retained, never Views or a pending save action. */
internal class QuickEntryDraft(calendarDate: LocalDate?, now: ZonedDateTime) : Serializable {
  private val fallback = calendarDate ?: now.toLocalDate()
  private var reference = now
  private var literalTitle = false
  private var pickedDate: LocalDate? = null
  private var pickedTime: LocalTime? = null
  private var pickedRepeat: String? = null
  private var pickedEndDate: LocalDate? = null
  private var pickedEndTime: LocalTime? = null
  private var duration: Duration? = Duration.ofHours(1)
  private var dayOnly = false

  var source: String = ""
    private set
  var title: String = ""
    private set
  var date: LocalDate = fallback
    private set
  var time: LocalTime? = null
    private set
  var repeatType: String = "none"
    private set
  var recognized = false
    private set
  var error: String? = null
    private set
  var shiftMinutes: Int? = null
    private set

  val allDay: Boolean get() = dayOnly
  private val automaticEnd: ZonedDateTime? get() {
    val clock = time ?: return null
    val length = duration ?: return null
    return date.atTime(clock).atZone(reference.zone).plus(length)
  }
  val endDate: LocalDate get() = pickedEndDate ?: automaticEnd?.toLocalDate() ?: date
  val endTime: LocalTime? get() = if (allDay) null else pickedEndTime ?: automaticEnd?.toLocalTime()

  fun input(text: String, now: ZonedDateTime) {
    if (!literalTitle) {
      reference = now
      source = text
    }
    title = text.trim()
    refresh()
  }

  // Already structured titles may contain literal date/time words. Preserve the
  // original sentence for sourceText and never interpret such titles as commands.
  fun seed(title: String, start: ZonedDateTime?, end: ZonedDateTime?, allDay: Boolean,
           repeatType: String, preserveOpenEnd: Boolean = false) {
    literalTitle = true
    this.title = title
    if (start != null) reference = reference.withZoneSameInstant(start.zone)
    pickedDate = start?.toLocalDate()
    pickedTime = if (allDay) null else start?.toLocalTime()
    pickedRepeat = repeatType
    dayOnly = allDay
    duration = when {
      end == null && preserveOpenEnd -> null
      !allDay && start != null && end != null && end.isAfter(start) -> Duration.between(start, end)
      else -> Duration.ofHours(1)
    }
    pickedEndDate = if (allDay && end != null) end.minusNanos(1).toLocalDate() else null
    pickedEndTime = null
    refresh()
  }

  fun pickDate(value: LocalDate) { pickedDate = value; refresh() }
  fun pickTime(value: LocalTime) { pickedTime = value; dayOnly = false; refresh() }
  fun pickRepeat(value: String) { pickedRepeat = value; refresh() }
  fun setAllDay(value: Boolean) { dayOnly = value; refresh() }

  fun pickEndDate(value: LocalDate) {
    if (duration == null) duration = Duration.ofHours(1)
    pickedEndDate = value
  }

  fun pickEndTime(value: LocalTime) {
    pickedEndDate = endDate
    pickedEndTime = value
  }

  private fun refresh() {
    date = pickedDate ?: fallback
    time = if (allDay) null else pickedTime
    repeatType = pickedRepeat ?: "none"
    recognized = false
    shiftMinutes = null
    error = null
    if (literalTitle) return
    val text = source.trim()
    title = text
    if (text.isEmpty()) return

    var pending: ScheduleParser.Terms? = null
    val parsed = ScheduleParser.parse(text, reference, date) { pending = it }
    if (parsed.shiftMinutes != null) {
      shiftMinutes = parsed.shiftMinutes
      title = parsed.title
      return
    }
    val terms = pending
    if (terms == null) {
      error = parsed.error ?: "일정 문장을 확인해 주세요."
      return
    }

    try {
      // Only an untouched sentence can move the start to the next recurrence.
      val automatic = pickedDate == null && pickedTime == null && pickedRepeat == null && !allDay
      val start = parsed.start?.takeIf { automatic }
      date = pickedDate ?: start?.toLocalDate() ?: terms.date ?: fallback
      repeatType = pickedRepeat ?: terms.repeat
      if (terms.date != null || terms.time != null || terms.repeat != "none") {
        title = terms.title
        recognized = automatic
      }
      if (!allDay) time = pickedTime ?: start?.toLocalTime() ?: terms.time?.let(ScheduleLanguage::resolveTime)
      require(date.year in 1970..9999) { "날짜 범위를 확인해 주세요." }
      require(!allDay || !date.isBefore(reference.toLocalDate())) { "오늘 이후 날짜를 선택해 주세요." }
      time?.let {
        require(ScheduleLanguage.strictStart(date, it, reference.zone).isAfter(reference)) {
          "미래 날짜와 시간을 지정해 주세요."
        }
      }
    } catch (e: Exception) {
      recognized = false
      error = e.message?.takeIf { it.contains("주세요") } ?: "날짜와 시간을 확인해 주세요."
    }
  }

  /** Dates are inclusive in the form. Storage uses an exclusive end for all-day events. */
  fun bounds(zone: ZoneId): Pair<Long, Long?> {
    require(shiftMinutes == null) { "변경할 일정을 선택해 주세요." }
    error?.let { throw IllegalArgumentException(it) }
    require(title.isNotBlank()) { "일정 제목을 입력해 주세요." }
    val start = if (allDay) date.atStartOfDay(zone)
      else ScheduleLanguage.strictStart(date, requireNotNull(time) { "시작 시간을 선택해 주세요." }, zone)
    val end = when {
      duration == null && pickedEndTime == null -> null
      allDay -> endDate.plusDays(1).atStartOfDay(zone)
      pickedEndDate == null && pickedEndTime == null -> start.plus(requireNotNull(duration))
      else -> ScheduleLanguage.strictStart(endDate, requireNotNull(endTime) { "종료 시간을 선택해 주세요." }, zone)
    }
    require(end == null || end.isAfter(start)) { "종료 시간은 시작 시간 이후여야 합니다. 다시 확인해 주세요." }
    return start.toInstant().toEpochMilli() to end?.toInstant()?.toEpochMilli()
  }
}
