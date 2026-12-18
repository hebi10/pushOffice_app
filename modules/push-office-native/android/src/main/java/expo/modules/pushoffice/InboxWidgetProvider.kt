package expo.modules.pushoffice

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.os.Build
import android.os.Bundle
import java.util.UUID

private const val PIN_RESULT = "expo.modules.pushoffice.INBOX_PINNED."
private const val PIN_APPS = "pinPackages"
private const val PIN_PREVIOUS = "previousIds"

class InboxWidgetProvider : AppWidgetProvider() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, Intent.ACTION_LOCALE_CHANGED,
      Intent.ACTION_PACKAGE_FULLY_REMOVED, Intent.ACTION_PACKAGE_REPLACED, Intent.ACTION_PACKAGE_CHANGED ->
        InboxWidgets.refresh(context)
      else -> if (intent.action?.startsWith(PIN_RESULT) == true) {
        val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        val previous = intent.getIntArrayExtra(PIN_PREVIOUS)?.toList() ?: return
        val packages = intent.getStringArrayListExtra(PIN_APPS) ?: return
        if (InboxWidgetPolicy.acceptPin(id, previous, InboxWidgets.ids(context), InboxWidgets.read(context, id))) {
          InboxWidgets.save(context, id, packages)
        }
      } else super.onReceive(context, intent)
    }
  }

  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) =
    InboxWidgets.refresh(context)

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
    InboxWidgets.refresh(context)

  override fun onDeleted(context: Context, ids: IntArray) = InboxWidgetStore.delete(context, ids)

  override fun onRestored(context: Context, oldWidgetIds: IntArray, newWidgetIds: IntArray) =
    InboxWidgetStore.restore(context, oldWidgetIds, newWidgetIds)
}

internal object InboxWidgets {
  private fun provider(context: Context) = ComponentName(context, InboxWidgetProvider::class.java)

  fun ids(context: Context): List<Int> =
    AppWidgetManager.getInstance(context).getAppWidgetIds(provider(context)).toList()

  fun read(context: Context, id: Int): List<String> =
    InboxWidgetStore.slots(context, id).map { it.packageName }

  fun available(context: Context): List<ApplicationInfo> {
    val selected = InboxSettings.read(context).packages
    if (selected.isEmpty()) return emptyList()
    val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    return context.packageManager.queryIntentActivities(launcher, 0)
      .map { it.activityInfo.applicationInfo }
      .filter { it.enabled && it.packageName != context.packageName && it.packageName in selected }
      .distinctBy { it.packageName }
  }

  fun save(context: Context, id: Int, packages: List<String>): Boolean {
    if (id !in ids(context)) return false
    val apps = available(context).associateBy { it.packageName }
    if (!InboxWidgetPolicy.valid(packages, apps.keys)) return false
    if (!InboxWidgetStore.write(context, id, packages)) return false
    update(context, id, apps)
    return true
  }

  fun pin(context: Context, packages: List<String>): Boolean {
    val manager = AppWidgetManager.getInstance(context)
    return runCatching {
      if (!manager.isRequestPinAppWidgetSupported ||
        !InboxWidgetPolicy.valid(packages, available(context).map { it.packageName }.toSet())) return false
      // The system adds EXTRA_APPWIDGET_ID on success. Keep the one mutable
      // callback explicit, single-use and separate from immutable tap intents.
      val result = Intent(context, InboxWidgetProvider::class.java)
        .setAction(PIN_RESULT + UUID.randomUUID())
        .putExtra(PIN_PREVIOUS, ids(context).toIntArray())
        .putStringArrayListExtra(PIN_APPS, ArrayList(packages))
      val mutable = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
      val callback = PendingIntent.getBroadcast(context, 0, result, PendingIntent.FLAG_ONE_SHOT or mutable)
      manager.requestPinAppWidget(provider(context), null, callback)
    }.getOrDefault(false)
  }

  fun refresh(context: Context) {
    val active = ids(context)
    if (active.isEmpty()) return
    val apps = available(context).associateBy { it.packageName }
    active.forEach { update(context, it, apps) }
  }

  private fun update(context: Context, id: Int, apps: Map<String, ApplicationInfo>) {
    val manager = AppWidgetManager.getInstance(context)
    val views = InboxWidgetViews.create(context, id, InboxWidgetStore.slots(context, id), apps,
      manager.getAppWidgetOptions(id))
    manager.updateAppWidget(id, views)
  }

  @Synchronized
  fun takeTarget(context: Context, intent: Intent): String? = runCatching {
    if (intent.action != Intent.ACTION_MAIN || !intent.hasExtra(InboxWidgetViews.KEY)) return null
    val key = intent.getStringExtra(InboxWidgetViews.KEY)
    val index = intent.getIntExtra(InboxWidgetViews.SLOT, -1)
    val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    intent.removeExtra(InboxWidgetViews.KEY)
    intent.removeExtra(InboxWidgetViews.SLOT)
    intent.removeExtra(AppWidgetManager.EXTRA_APPWIDGET_ID)
    if (intent.component != InboxWidgetViews.main(context) || intent.data != null ||
      intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0 || id !in ids(context)) return null
    val slots = InboxWidgetStore.slots(context, id)
    InboxWidgetPolicy.target(slots, available(context).map { it.packageName }.toSet(), index, key)
  }.getOrNull()
}
