package expo.modules.pushoffice

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import kotlin.math.roundToInt

class InboxWidgetDeviceTest {
  private val context = ApplicationProvider.getApplicationContext<Context>()
  private val slots = listOf("a.one", "a.two", "a.three", "a.four").map { InboxWidgetSlot(it) }
  private val apps = slots.associate { it.packageName to context.applicationInfo }

  @Test fun realRemoteViewsKeepOnlyTheVisibleIconsClickableInBothThemes() {
    InstrumentationRegistry.getInstrumentation().runOnMainSync {
      for (mode in listOf(Configuration.UI_MODE_NIGHT_NO, Configuration.UI_MODE_NIGHT_YES)) {
        val host = context.createConfigurationContext(Configuration(context.resources.configuration).apply {
          uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or mode
          fontScale = 2f
        })
        val dp = host.resources.displayMetrics.density
        for ((width, count) in listOf(250 to 4, 180 to 3, 120 to 2, 48 to 1, 250 to 4,
          303 to 4, 146 to 2, 67 to 1, 224 to 3, 303 to 4)) {
          val options = Bundle().apply { putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, width) }
          val views = InboxWidgetViews.create(host, 9001, slots, apps, options)
          val row = views.apply(host, FrameLayout(host)) as ViewGroup
          val widthPx = (width * dp).roundToInt()
          val heightPx = (48 * dp).roundToInt()
          row.measure(View.MeasureSpec.makeMeasureSpec(widthPx, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(heightPx, View.MeasureSpec.EXACTLY))
          row.layout(0, 0, widthPx, heightPx)
          val buttons = (0 until row.childCount).map { row.getChildAt(it) as ImageView }
          assertEquals(count, buttons.count { it.visibility == View.VISIBLE })
          buttons.take(count).forEach {
            assertNotNull(it.drawable)
            assertTrue(it.hasOnClickListeners())
            assertTrue(it.width >= heightPx && it.height >= heightPx)
            assertFalse(it.contentDescription.isNullOrBlank())
          }
          buttons.drop(count).forEach {
            assertFalse(it.hasOnClickListeners())
            assertNull(it.drawable)
            assertNull(it.contentDescription)
          }
        }
        for (saved in listOf(emptyList(), slots.take(1))) {
          val missing = InboxWidgetViews.create(host, 9001, saved, emptyMap(), Bundle())
            .apply(host, FrameLayout(host)) as ViewGroup
          assertEquals(host.getString(R.string.widget_inbox_setup), missing.getChildAt(0).contentDescription)
          assertTrue(missing.getChildAt(0).hasOnClickListeners())
        }
      }
    }
  }

  @Test fun distinctImmutableButtonsRouteToMainAndIgnoreDeletedWidgets() {
    val first = InboxWidgetViews.openIntent(context, 9001, 0, slots[0])
    assertEquals(context.packageName, first.component?.packageName)
    assertTrue(first.component?.className?.endsWith(".MainActivity") == true)
    assertNull(first.data)
    val buttons = listOf(
      InboxWidgetViews.button(context, 9001, 0, slots[0]),
      InboxWidgetViews.button(context, 9001, 1, slots[1]),
      InboxWidgetViews.button(context, 9002, 0, slots[0]),
      InboxWidgetViews.button(context, 9002, 1, null)
    )
    assertEquals(4, buttons.distinct().size)
    if (Build.VERSION.SDK_INT >= 31) assertTrue(buttons.all { it.isImmutable })
    assertNull(InboxWidgets.takeTarget(context, first))
    assertNull(InboxWidgets.takeTarget(context, first))
    assertFalse(InboxWidgets.save(context, AppWidgetManager.INVALID_APPWIDGET_ID, listOf("a.one")))
    val unrelated = Intent(Intent.ACTION_VIEW).putExtra("packageName", "com.example")
    assertNull(InboxWidgets.takeTarget(context, unrelated))
    assertEquals("com.example", unrelated.getStringExtra("packageName"))
  }

  @Test fun deletingAndRestoringWidgetsIsScopedAndDoesNotRecycleOldTapKeys() {
    val isolated = object : ContextWrapper(context) {
      override fun getSharedPreferences(name: String, mode: Int) =
        super.getSharedPreferences("widget-test-$name", mode)
    }
    val original = slots.map { it.packageName }
    assertTrue(InboxWidgetStore.write(isolated, 9011, original))
    assertTrue(InboxWidgetStore.write(isolated, 9012, original.reversed()))
    val old = InboxWidgetStore.slots(isolated, 9011)
    assertEquals(original, InboxWidgets.read(isolated, 9011))
    assertEquals(old.first().key, InboxWidgetStore.slots(isolated, 9011).first().key)
    val provider = InboxWidgetProvider()
    provider.onRestored(isolated, intArrayOf(9011), intArrayOf(9013))
    assertEquals(emptyList<String>(), InboxWidgets.read(isolated, 9011))
    assertEquals(original, InboxWidgets.read(isolated, 9013))
    assertNotEquals(old.first().key, InboxWidgetStore.slots(isolated, 9013).first().key)
    provider.onDeleted(isolated, intArrayOf(9013))
    assertEquals(emptyList<String>(), InboxWidgets.read(isolated, 9013))
    assertEquals(original.reversed(), InboxWidgets.read(isolated, 9012))
    provider.onDeleted(isolated, intArrayOf(9012))
  }

  @Test fun launcherConfigurationResolvesButPrivateEntryPointsAreNotExported() {
    val pm = context.packageManager
    val receiver = pm.getReceiverInfo(ComponentName(context, InboxWidgetProvider::class.java), PackageManager.GET_META_DATA)
    assertFalse(receiver.exported)
    assertEquals(R.xml.widget_inbox_info, receiver.metaData.getInt("android.appwidget.provider"))
    val activity = pm.getActivityInfo(ComponentName(context, InboxWidgetActivity::class.java), 0)
    assertFalse(activity.exported)
    val receiverActivity = pm.getActivityInfo(ComponentName(context, InboxWidgetLaunchActivity::class.java), 0)
    assertFalse(receiverActivity.exported)
    assertTrue(receiverActivity.taskAffinity.isNullOrEmpty())
    assertTrue(receiverActivity.flags and android.content.pm.ActivityInfo.FLAG_EXCLUDE_FROM_RECENTS != 0)
    val providers = AppWidgetManager.getInstance(context).installedProviders
    val info = providers.single { it.provider == ComponentName(context, InboxWidgetProvider::class.java) }
    assertEquals(0, info.widgetFeatures and android.appwidget.AppWidgetProviderInfo.WIDGET_FEATURE_CONFIGURATION_OPTIONAL)
    val system = Intent(AppWidgetManager.ACTION_APPWIDGET_CONFIGURE).setComponent(info.configure)
    val alias = pm.resolveActivity(system, 0)!!.activityInfo
    assertTrue(alias.exported)
    assertEquals(InboxWidgetActivity::class.java.name, alias.targetActivity)
  }
}
