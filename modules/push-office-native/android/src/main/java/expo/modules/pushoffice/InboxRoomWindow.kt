package expo.modules.pushoffice

/** Coordinates are zero-based ranks in the filtered, newest-first room. End is exclusive. */
internal class InboxRoomWindow(total: Int, size: Int, requested: Int, direction: String?, rank: Int) {
  val anchorMissing = direction != null && rank !in 0 until total
  val start: Int
  val end: Int
  init {
    val last = (total - 1).coerceAtLeast(0) / size
    start = when {
      anchorMissing -> 0
      direction == "older" -> rank + 1
      direction == "newer" -> (rank - size).coerceAtLeast(0)
      direction == "around" -> (rank - size / 2).coerceIn(0, (total - size).coerceAtLeast(0))
      else -> (requested - 1).coerceIn(0, last) * size
    }
    end = when {
      anchorMissing -> 0
      direction == "newer" -> rank
      else -> start + minOf(size, total - start)
    }
  }
  val page = start.coerceAtMost((total - 1).coerceAtLeast(0)) / size + 1
  val hasOlder = !anchorMissing && end < total
  val hasNewer = start > 0
}
