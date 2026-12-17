package expo.modules.pushoffice

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream

class InboxModule : Module() {
  private val context get() = appContext.reactContext ?: error("앱 컨텍스트가 준비되지 않았습니다.")
  private val listener: () -> Unit = { sendEvent("inboxChanged", emptyMap<String, Any>()) }

  private fun icon(pkg: String): String? = runCatching {
    val drawable = context.packageManager.getApplicationIcon(pkg)
    val bitmap = Bitmap.createBitmap(72, 72, Bitmap.Config.ARGB_8888)
    drawable.setBounds(0, 0, bitmap.width, bitmap.height)
    drawable.draw(Canvas(bitmap))
    val png = ByteArrayOutputStream()
    check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, png))
    "data:image/png;base64," + Base64.encodeToString(png.toByteArray(), Base64.NO_WRAP)
  }.getOrNull()

  override fun definition() = ModuleDefinition {
    Name("PushOfficeInbox")
    Events("inboxChanged")
    OnCreate { InboxStore.listeners.add(listener) }
    OnDestroy { InboxStore.listeners.remove(listener) }

    AsyncFunction("apps") {
      val pm = context.packageManager
      val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
      pm.queryIntentActivities(intent, 0).map { it.activityInfo.applicationInfo }
        .filter { it.packageName != context.packageName }.distinctBy { it.packageName }
        .map { mapOf("packageName" to it.packageName, "name" to it.loadLabel(pm).toString()) }
        .sortedBy { it["name"] }
    }

    AsyncFunction("configure") { input: Map<String, Any?> -> InboxSettings.configure(context, input) }
    AsyncFunction("snapshot") {
      val snapshot = InboxStore.snapshot(context)
      val packages = (snapshot["items"] as List<*>).mapNotNull { (it as Map<*, *>)["packageName"] as? String }.distinct()
      snapshot + ("icons" to packages.associateWith(::icon))
    }
    AsyncFunction("confirm") { choices: List<Map<String, Any?>> ->
      InboxStore.confirm(context, choices) { ScheduleRuntime.changed(context).alarmsReady }
    }
    AsyncFunction("editMemo") { id: String, version: Long, title: String, body: String ->
      InboxStore.editMemo(context, id, version, title, body)
    }
    AsyncFunction("deleteMemo") { id: String, version: Long ->
      InboxStore.editMemo(context, id, version, null, null)
    }
    AsyncFunction("convertMemo") { id: String, version: Long, title: String, startAt: Long ->
      InboxStore.convertMemo(context, id, version, title, startAt).also { ScheduleRuntime.changed(context) }
    }
  }
}
