package expo.modules.pushoffice

import android.app.Activity
import android.content.Intent
import android.os.Build
import expo.modules.kotlin.Promise
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.cancel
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

  private val io = CoroutineScope(SupervisorJob() + Dispatchers.IO)
  private var picker: Pair<String,Promise>? = null

  private fun export(id: String, promise: Promise, uri: android.net.Uri? = null) {
    io.launch {
      try {
        InboxPhotoExport.save(context, id, uri)
        promise.resolve(true)
      } catch (e: Exception) {
        promise.reject("PHOTO_WRITE","사진을 저장하지 못했어요.",e)
      }
    }
  }

  override fun definition() = ModuleDefinition {
    Name("PushOfficeInbox")
    Events("inboxChanged", "inboxWidget")
    OnNewIntent { sendEvent("inboxWidget", emptyMap<String, Any>()) }
    AsyncFunction("takeWidgetTarget") {
      InboxWidgetLaunchActivity.take()?.let { InboxWidgets.takeTarget(context, it) }
    }
    AsyncFunction("openWidgetSettings") { manage: Boolean ->
      val activity = requireNotNull(appContext.currentActivity)
      activity.startActivity(Intent(activity, InboxWidgetActivity::class.java)
        .putExtra(if (manage) "manage" else "pin", true))
    }
    OnCreate { InboxStore.listeners.add(listener) }
    OnDestroy {
      InboxStore.listeners.remove(listener)
      picker?.second?.resolve(false)
      picker = null
      io.cancel()
    }
    OnActivityResult { _, result ->
      if (result.requestCode == 59303) {
        val target = picker
        picker = null
        val uri = result.data?.data
        if (target != null) {
          if (result.resultCode == Activity.RESULT_OK && uri != null) export(target.first,target.second,uri)
          else target.second.resolve(false)
        }
      }
    }
    AsyncFunction("retained") { ids: List<String> -> InboxStore.retained(context,ids) }
    AsyncFunction("locate") { packageName: String, itemId: String? ->
      InboxDestination.locate(context, packageName, itemId)
    }
    AsyncFunction("photo") { id: String, thumbnail: Boolean -> InboxPhotoExport.display(context,id,thumbnail) }
    AsyncFunction("savePhoto") { id: String, promise: Promise ->
      val activity = appContext.currentActivity
      if (Build.VERSION.SDK_INT >= 29) export(id,promise)
      else if (activity == null) promise.reject("PHOTO_ACTIVITY","화면을 다시 열어 주세요.",null)
      else activity.runOnUiThread {
        if (picker != null) {
          promise.reject("PHOTO_BUSY","이전 저장을 먼저 완료해 주세요.",null)
        } else try {
          picker = id to promise
          val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("image/jpeg").putExtra(Intent.EXTRA_TITLE, InboxPhotoExport.fileName())
          activity.startActivityForResult(intent,59303)
        } catch (e: Exception) {
          picker = null
          promise.reject("PHOTO_PICKER","저장 위치를 선택하지 못했어요.",e)
        }
      }
    }

    AsyncFunction("apps") {
      val pm = context.packageManager
      val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
      pm.queryIntentActivities(intent, 0).map { it.activityInfo.applicationInfo }
        .filter { it.packageName != context.packageName }.distinctBy { it.packageName }
        .map { mapOf("packageName" to it.packageName, "name" to it.loadLabel(pm).toString()) }
        .sortedBy { it["name"] }
    }

    AsyncFunction("configure") { input: Map<String, Any?> -> InboxSettings.configure(context, input) }
    AsyncFunction("preview") { input: Map<String, Any?> -> InboxSettings.preview(context, input) }
    AsyncFunction("snapshot") { query: Map<String, Any?> ->
      val snapshot = InboxStore.snapshot(context, query)
      val items = snapshot["items"] as List<*>
      val groups = snapshot["groups"] as List<*>
      val packages = (items + groups.map { (it as Map<*,*>)["latest"] })
        .mapNotNull { (it as? Map<*, *>)?.get("packageName") as? String }.distinct()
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
