package expo.modules.pushoffice

import java.security.MessageDigest
import java.util.Base64

/** A limit of zero disables only that limit. Rows must be ordered by receivedAt, rowid. */
internal data class InboxRetention(val days: Int, val maxMB: Int) {
  init {
    require(days in setOf(0, 7, 14, 30, 90, 180, 365))
    require(maxMB in setOf(0, 10, 50, 100, 500))
  }

  fun cutoff(now: Long) = if (days == 0) Long.MIN_VALUE else now - days * 86_400_000L
  fun overflow(usedBytes: Long) = if (maxMB == 0) 0L else (usedBytes - maxMB * 1_000_000L).coerceAtLeast(0)

  data class Row(val rowId: Long, val id: String, val receivedAt: Long, val byteSize: Long, val state: String)
  data class Plan(val count: Int, val pending: Int, val token: String, val last: Row?)

  fun plan(now: Long, usedBytes: Long, disable: Boolean, session: String?, rows: Sequence<Row>): Plan {
    val digest = MessageDigest.getInstance("SHA-256")
    digest.update("$session:$disable:$days:$maxMB\n".toByteArray())
    val end = cutoff(now)
    var remaining = overflow(usedBytes)
    var count = 0
    var pending = 0
    var last: Row? = null
    for (row in rows) {
      if (!disable && row.receivedAt > end && remaining <= 0) break
      remaining -= row.byteSize
      count++
      if (row.state == "pending") pending++
      last = row
      // Never send IDs, notification text or chat metadata to the confirmation dialog.
      digest.update("${row.rowId}:${row.id}:${row.state}:${row.byteSize}\n".toByteArray())
    }
    return Plan(count, pending, Base64.getEncoder().encodeToString(digest.digest()), last)
  }
}
