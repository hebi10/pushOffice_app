package expo.modules.pushoffice

internal class InboxAgendaWidgetLayout(width: Int, height: Int, fontScale: Float) {
  // Keep the summary and each event independently tappable at 48dp.
  val padding = ((height - 2 * 48) / 2).coerceIn(0, 8)
  val rows = ((height - padding * 2) / 48 - 1).coerceIn(1, 3)
  private val textWidth = (width - 16) / fontScale.coerceAtLeast(1f)
  val stacked = textWidth < 180
  val showOpen = textWidth >= 208
  val compact = textWidth < 130
}
