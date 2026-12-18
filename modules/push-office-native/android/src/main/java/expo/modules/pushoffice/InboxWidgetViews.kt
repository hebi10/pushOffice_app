package expo.modules.pushoffice

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import kotlin.math.roundToInt

internal object InboxWidgetViews {
  const val SLOT = "expo.modules.pushoffice.INBOX_WIDGET_SLOT"
  const val KEY = "expo.modules.pushoffice.INBOX_WIDGET_KEY"
  private val views = listOf(R.id.widget_inbox_1, R.id.widget_inbox_2, R.id.widget_inbox_3, R.id.widget_inbox_4)

  fun main(context: Context) = ComponentName(context, "${context.packageName}.MainActivity")

  fun openIntent(context: Context, id: Int, index: Int, slot: InboxWidgetSlot): Intent =
    Intent.makeMainActivity(main(context))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
      .putExtra(SLOT, index)
      .putExtra(KEY, slot.key)

  fun button(context: Context, id: Int, index: Int, slot: InboxWidgetSlot?): PendingIntent {
    // A MAIN/LAUNCHER intent may simply bring an existing task forward and drop a later tap.
    val intent = if (slot != null) Intent(context, InboxWidgetLaunchActivity::class.java)
      .putExtras(openIntent(context, id, index, slot))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_MULTIPLE_TASK)
    else Intent(context, InboxWidgetActivity::class.java)
      .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)
      .putExtra("edit", true)
    // Revoke older buttons on edit instead of changing the target of a stale handle.
    return PendingIntent.getActivity(context, id * InboxWidgetPolicy.MAX_APPS + index, intent,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_CANCEL_CURRENT)
  }

  private class Button(val icon: Bitmap, val description: String, val action: PendingIntent)

  fun create(context: Context, id: Int, slots: List<InboxWidgetSlot>, apps: Map<String, ApplicationInfo>,
             options: Bundle): RemoteViews {
    val buttons = InboxWidgetPolicy.visible(slots, apps.keys, 0).mapIndexed { index, slot ->
      val app = slot?.let { apps[it.packageName] }
      val icon = app?.let { runCatching { icon(context, it) }.getOrNull() }
      if (app == null || icon == null) {
        Button(icon(context, null), context.getString(R.string.widget_inbox_setup), button(context, id, index, null))
      } else {
        val label = app.loadLabel(context.packageManager)
        Button(icon, context.getString(R.string.widget_inbox_open, label), button(context, id, index, slot))
      }
    }

    fun layout(width: Int): RemoteViews {
      val count = InboxWidgetPolicy.visible(slots, apps.keys, width).size
      return RemoteViews(context.packageName, R.layout.widget_inbox).apply {
        views.forEachIndexed { index, view ->
          val item = buttons.getOrNull(index)?.takeIf { index < count }
          setViewVisibility(view, if (item == null) View.GONE else View.VISIBLE)
          if (item == null) setImageViewResource(view, 0) else setImageViewBitmap(view, item.icon)
          setContentDescription(view, item?.description)
          setOnClickPendingIntent(view, item?.action)
        }
      }
    }

    val portrait = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
    val landscape = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH)
    return if (landscape > 0 && landscape != portrait) RemoteViews(layout(landscape), layout(portrait))
    else layout(portrait)
  }

  private fun icon(context: Context, app: ApplicationInfo?): Bitmap {
    val drawable = if (app == null) {
      context.getDrawable(android.R.drawable.ic_menu_preferences)!!.mutate().apply {
        setTint(context.getColor(R.color.po_widget_accent))
      }
    } else app.loadIcon(context.packageManager)
    val size = ((if (app == null) 28 else 44) * context.resources.displayMetrics.density).roundToInt()
    val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    drawable.setBounds(0, 0, size, size)
    drawable.draw(Canvas(bitmap))
    return bitmap
  }
}
