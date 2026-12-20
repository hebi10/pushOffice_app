package expo.modules.pushoffice

import android.content.Context
import android.os.Bundle
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import kotlin.math.roundToInt

internal object InboxAgendaWidgetViews {
  private val rows = listOf(R.id.widget_event_1, R.id.widget_event_2, R.id.widget_event_3)

  fun create(context: Context, summary: InboxAgendaSnapshot, options: Bundle): RemoteViews {
    val all = ScheduleWidgetViews.pending(context, ReminderNotifications.inboxAgendaIntent(context))
    val period = if (summary.days == 1) "오늘" else "${summary.days}일 이내"
    val count = "${summary.events.size}건"
    val review = if (summary.pending > 0) " · 검토 ${summary.pending}건" else ""
    val scale = context.resources.configuration.fontScale
    val accent = context.getColor(R.color.po_widget_accent)
    val empty = context.getString(R.string.widget_inbox_agenda_empty)
    fun dp(value: Int) = (value * context.resources.displayMetrics.density).roundToInt()
    return ScheduleWidgetViews.forSizes(options, 250, 160) { width, height ->
      val layout = InboxAgendaWidgetLayout(width, height, scale)
      RemoteViews(context.packageName, R.layout.widget_inbox_agenda).apply {
        setViewPadding(R.id.widget_root, dp(8), dp(layout.padding), dp(8), dp(layout.padding))
        setTextViewText(R.id.widget_heading, if (layout.compact) period else "알림 일정 · $period")
        setTextViewText(R.id.widget_inbox_agenda_counts, if (layout.compact) "$count$review" else "일정 $count$review")
        setContentDescription(R.id.widget_header, "$period 알림 일정 $count$review, 전체 보기")
        setViewVisibility(R.id.widget_inbox_agenda_open, if (layout.showOpen) View.VISIBLE else View.GONE)
        setOnClickPendingIntent(R.id.widget_root, all)
        setOnClickPendingIntent(R.id.widget_header, all)
        setOnClickPendingIntent(R.id.widget_inbox_agenda_open, all)
        rows.forEachIndexed { index, row ->
          val event = summary.events.getOrNull(index)?.takeIf { index < layout.rows }
          val visible = event != null || index == 0
          setViewVisibility(row, if (visible) View.VISIBLE else View.GONE)
          setTextViewTextSize(row, TypedValue.COMPLEX_UNIT_SP, minOf(15f, 19f / scale))
          setTextViewText(row, event?.let {
            ScheduleWidgetViews.eventText(it.copy(location = null), !layout.stacked, accent)
          } ?: empty)
          setContentDescription(row, event?.let { "${it.time}, ${it.title}" } ?: empty)
          setOnClickPendingIntent(row, when {
            event != null -> ScheduleWidgetViews.pending(context,
              ReminderNotifications.openIntent(context, event.id, event.occurrenceAt))
            visible -> all
            else -> null
          })
        }
      }
    }
  }
}
