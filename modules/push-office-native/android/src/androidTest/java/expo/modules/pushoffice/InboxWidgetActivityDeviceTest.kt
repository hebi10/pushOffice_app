package expo.modules.pushoffice

import android.content.Context
import android.content.Intent
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.ScrollView
import android.widget.TextView
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.*
import org.junit.Test

class InboxWidgetActivityDeviceTest {
  @Test fun pinEditorStartsEmptyAndCancellationAfterRecreationDoesNotChangeSettings() {
    val context = ApplicationProvider.getApplicationContext<Context>()
    val before = InboxSettings.read(context)
    val intent = Intent(context, InboxWidgetActivity::class.java).putExtra("pin", true)
    ActivityScenario.launch<InboxWidgetActivity>(intent).use { scenario ->
      scenario.recreate()
      scenario.onActivity { activity ->
        val views = descendants(activity.findViewById(android.R.id.content))
        val buttons = views.filterIsInstance<Button>()
        val request = buttons.single { it.text.toString() == "위젯 추가 요청" }
        assertFalse(request.isEnabled)
        assertTrue(request.height >= (48 * activity.resources.displayMetrics.density).toInt())
        assertTrue(views.any { it is ScrollView })
        if (before.packages.isEmpty()) {
          assertTrue(views.filterIsInstance<TextView>().any { it.text.contains("알림을 읽을 앱 선택") })
        }
        buttons.single { it.text.toString() == "취소" }.performClick()
        assertTrue(activity.isFinishing)
      }
    }
    assertEquals(before, InboxSettings.read(context))
  }

  private fun descendants(view: View): List<View> = listOf(view) +
    if (view is ViewGroup) (0 until view.childCount).flatMap { descendants(view.getChildAt(it)) }
    else emptyList()
}
