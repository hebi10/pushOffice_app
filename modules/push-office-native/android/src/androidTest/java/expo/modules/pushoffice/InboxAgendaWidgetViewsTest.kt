package expo.modules.pushoffice

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Bundle
import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import kotlin.math.roundToInt
import org.junit.Assert.*
import org.junit.Test

class InboxAgendaWidgetViewsTest {
  private val base = ApplicationProvider.getApplicationContext<Context>()
  private val events = (1..4).map { WidgetEvent("day-$it", "12/31 23:59", "고객사와 다음 분기 예산을 검토하는 긴 회의 제목", "비공개 장소") }
  private val summary = InboxAgendaSnapshot(days = 14, enabled = false, time = "08:00", pending = 2, events = events)
  private val rows = listOf(R.id.widget_event_1, R.id.widget_event_2, R.id.widget_event_3)

  @Test fun installedProviderAndSummaryLinkStayInTheApp() {
    val provider = ComponentName(base, InboxAgendaWidgetProvider::class.java)
    val receiver = base.packageManager.getReceiverInfo(provider, PackageManager.GET_META_DATA)
    assertFalse(receiver.exported)
    assertTrue(receiver.metaData.containsKey("android.appwidget.provider"))
    val intent = ReminderNotifications.inboxAgendaIntent(base)
    assertEquals(Intent.ACTION_VIEW, intent.action)
    assertEquals(base.packageName, intent.`package`)
    assertEquals("pushofficeapp://inbox-agenda", intent.dataString)
    assertNull(intent.extras)
  }

  @Test fun disabledPushStillShowsAllCountsAndOnlyTheFirstFittingEvents() = onMain {
    for (scale in listOf(1f, 2f)) {
      for ((width, height, count) in listOf(Triple(146, 110, 1), Triple(250, 160, 2), Triple(310, 220, 3))) {
        val root = render(summary, width, height, scale)
        val heading = root.findViewById<TextView>(R.id.widget_heading)
        val counts = root.findViewById<TextView>(R.id.widget_inbox_agenda_counts)
        assertTrue(heading.text.contains("14일"))
        assertTrue(counts.text.contains("4건"))
        assertTrue(counts.text.contains("검토 2건"))
        assertEquals(0, counts.layout.getEllipsisCount(0))
        assertTrue(root.findViewById<View>(R.id.widget_header).hasOnClickListeners())
        val open = root.findViewById<View>(R.id.widget_inbox_agenda_open)
        if (width == 250 && scale == 1f) assertEquals(View.VISIBLE, open.visibility)
        if (open.visibility == View.VISIBLE) assertTrue(open.hasOnClickListeners())
        val visible = rows.map { root.findViewById<TextView>(it) }.filter { it.visibility == View.VISIBLE }
        assertEquals(count, visible.size)
        visible.forEach { row ->
          assertTrue(row.hasOnClickListeners())
          assertTrue(row.text.startsWith("12/31 23:59"))
          assertTrue(row.text.contains("고객사"))
          assertFalse(row.text.contains("비공개 장소"))
          assertFalse(row.contentDescription.contains("비공개 장소"))
          assertTrue(row.bottom <= root.height)
          if (width == 146) {
            assertEquals(2, row.layout.lineCount)
            assertEquals(0, row.layout.getEllipsisCount(0))
            assertTrue(row.layout.getEllipsisStart(1) > 0)
          }
        }
      }
    }
  }

  @Test fun emptyWidgetOpensTheSummaryAndDoesNotImplyPendingItemsWithoutConsent() = onMain {
    for (pending in listOf(0, 2)) {
      val root = render(summary.copy(days = 1, events = emptyList(), pending = pending), 250, 160, 1f)
      assertTrue(root.findViewById<TextView>(R.id.widget_heading).text.contains("오늘"))
      val counts = root.findViewById<TextView>(R.id.widget_inbox_agenda_counts)
      assertEquals(pending > 0, counts.text.contains("검토"))
      val empty = root.findViewById<TextView>(R.id.widget_event_1)
      assertTrue(empty.hasOnClickListeners())
      assertTrue(empty.text.contains("없"))
      assertEquals(View.GONE, root.findViewById<View>(R.id.widget_event_2).visibility)
    }
  }

  private fun render(snapshot: InboxAgendaSnapshot, width: Int, height: Int, scale: Float): View {
    val context = base.createConfigurationContext(Configuration(base.resources.configuration).apply { fontScale = scale })
    val options = Bundle().apply {
      putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, width)
      putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, height)
    }
    val root = InboxAgendaWidgetViews.create(context, snapshot, options).apply(context, FrameLayout(context))
    fun pixels(dp: Int) = (dp * context.resources.displayMetrics.density).roundToInt()
    fun exact(dp: Int) = View.MeasureSpec.makeMeasureSpec(pixels(dp), View.MeasureSpec.EXACTLY)
    root.measure(exact(width), exact(height))
    root.layout(0, 0, pixels(width), pixels(height))
    return root
  }

  private fun onMain(block: () -> Unit) = InstrumentationRegistry.getInstrumentation().runOnMainSync(block)
}
