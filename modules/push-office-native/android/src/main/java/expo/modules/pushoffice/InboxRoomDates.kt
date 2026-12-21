package expo.modules.pushoffice

import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeParseException

/** Use the same local calendar as the chat day headers, including short and long days. */
internal data class InboxRoomDates(val start: Long, val endExclusive: Long) {
  companion object {
    private fun day(value: Any?): LocalDate {
      require(value is String && value.length == 10) { "날짜를 확인해 주세요." }
      return try {
        LocalDate.parse(value)
      } catch (_: DateTimeParseException) {
        throw IllegalArgumentException("날짜를 확인해 주세요.")
      }
    }

    fun read(query: Map<String, Any?>, zone: ZoneId = ZoneId.systemDefault()): InboxRoomDates? {
      val from = query["fromDay"]
      val through = query["throughDay"]
      if (from == null && through == null) return null
      val first = day(from)
      val last = day(through)
      require(!last.isBefore(first)) { "검색 기간을 확인해 주세요." }
      return InboxRoomDates(first.atStartOfDay(zone).toInstant().toEpochMilli(),
        last.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli())
    }
  }
}
