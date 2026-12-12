package expo.modules.pushoffice

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.net.Uri
import android.os.SystemClock
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import com.google.android.play.core.appupdate.AppUpdateInfo
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference

class PushOfficePlayUpdatesModule : Module() {
  private var updateManager: AppUpdateManager? = null
  private var confirmation: Promise? = null
  private var activityGeneration = 0
  private var nextToken = 0
  private var prepared: PreparedUpdate? = null
  private var previewState: String? = null
  private val options = AppUpdateOptions.defaultOptions(AppUpdateType.FLEXIBLE)
  private val installListener = InstallStateUpdatedListener { state ->
    val status = when (state.installStatus()) {
      InstallStatus.FAILED -> "failed"
      InstallStatus.CANCELED, InstallStatus.INSTALLED -> "none"
      else -> installState(state.installStatus())
    }
    if (status != null) sendEvent("installStateChanged", mapOf("state" to status))
  }

  override fun definition() = ModuleDefinition {
    Name("PushOfficePlayUpdates")
    Events("installStateChanged")
    OnActivityEntersBackground { activityGeneration++ }
    OnNewIntent { activityGeneration++ }
    OnActivityResult { _, result ->
      if (result.requestCode == UPDATE_REQUEST_CODE) {
        val pending = confirmation
        confirmation = null
        pending?.resolve(when (result.resultCode) {
          Activity.RESULT_OK -> "accepted"
          Activity.RESULT_CANCELED -> "cancelled"
          else -> "failed"
        })
      }
    }
    OnDestroy {
      updateManager?.let { runCatching { it.unregisterListener(installListener) } }
      updateManager = null
      confirmation?.resolve("deferred")
      confirmation = null
      prepared = null
    }
    AsyncFunction("getState") { promise: Promise ->
      val preview = preview()?.let { if (it == "cancelled" || it == "failed") "available" else it }
      val manager = if (preview == null) manager() else null
      if (manager == null) {
        promise.resolve(preview ?: "none")
      } else {
        manager.appUpdateInfo
          .addOnSuccessListener { promise.resolve(updateState(it)) }
          .addOnFailureListener { promise.resolve("none") }
      }
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("prepareUpdate") { installing: Boolean, promise: Promise ->
      prepareUpdate(installing, promise)
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("performUpdate") { token: Int, openStore: Boolean, promise: Promise ->
      performUpdate(token, openStore, promise)
    }.runOnQueue(Queues.MAIN)
  }

  private fun manager(): AppUpdateManager? {
    updateManager?.let { return it }
    val context = appContext.reactContext?.applicationContext ?: return null
    return try {
      AppUpdateManagerFactory.create(context).also {
        it.registerListener(installListener)
        updateManager = it
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun resumedMainActivity(): ComponentActivity? {
    val activity = appContext.currentActivity as? ComponentActivity ?: return null
    return activity.takeIf {
      it.javaClass.name == "${it.packageName}.MainActivity" &&
        !it.isFinishing && it.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
    }
  }

  private fun prepareUpdate(installing: Boolean, promise: Promise) {
    val activity = resumedMainActivity()
    if (activity == null || confirmation != null) {
      promise.resolve("deferred")
      return
    }
    val generation = activityGeneration
    val token = ++nextToken
    prepared = null
    fun accept(state: String, info: AppUpdateInfo?) {
      val canPrepare = if (installing) state == "ready" else state in STARTABLE_STATES
      if (!canPrepare) {
        promise.resolve("unchanged")
        return
      }
      prepared = PreparedUpdate(
        token, WeakReference(activity), generation, installing, state, info, SystemClock.elapsedRealtime()
      )
      promise.resolve(token)
    }
    val preview = preview()
    if (preview != null) {
      accept(preview, null)
      return
    }
    val manager = manager()
    if (manager == null) {
      promise.resolve("failed")
      return
    }
    manager.appUpdateInfo
      .addOnSuccessListener { info ->
        if (updateManager !== manager || activity !== resumedMainActivity() ||
            generation != activityGeneration || token != nextToken || confirmation != null) {
          promise.resolve("deferred")
        } else {
          accept(updateState(info), info)
        }
      }
      .addOnFailureListener { promise.resolve("failed") }
  }

  private fun performUpdate(token: Int, openStore: Boolean, promise: Promise) {
    val action = prepared
    if (action == null || action.token != token) {
      promise.resolve("deferred")
      return
    }
    prepared = null
    val activity = resumedMainActivity()
    if (activity == null || activity !== action.activity.get() || action.generation != activityGeneration ||
        SystemClock.elapsedRealtime() - action.preparedAt > PREPARATION_TIMEOUT_MS || confirmation != null) {
      promise.resolve("deferred")
      return
    }
    val info = action.info
    if (info == null) {
      promise.resolve(when (action.state) {
        "ready" -> { previewState = "none"; "started" }
        "available" -> { previewState = "ready"; "accepted" }
        "store" -> "openedStore"
        else -> action.state
      })
      return
    }
    val manager = updateManager
    if (manager == null) {
      promise.resolve("failed")
      return
    }
    try {
      when {
        action.installing -> manager.completeUpdate()
          .addOnSuccessListener { promise.resolve("started") }
          .addOnFailureListener { promise.resolve("failed") }
        action.state == "store" || openStore ->
          promise.resolve(if (openPlayListing(activity)) "openedStore" else "failed")
        else -> {
          confirmation = promise
          if (!manager.startUpdateFlowForResult(info, activity, options, UPDATE_REQUEST_CODE)) {
            confirmation = null
            promise.resolve("failed")
          }
        }
      }
    } catch (_: Exception) {
      confirmation = null
      promise.resolve("failed")
    }
  }

  private fun updateState(info: AppUpdateInfo): String {
    installState(info.installStatus())?.let { return it }
    return when (info.updateAvailability()) {
      UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS -> "downloading"
      UpdateAvailability.UPDATE_AVAILABLE -> if (info.isUpdateTypeAllowed(options)) "available" else "store"
      else -> "none"
    }
  }

  private fun installState(status: Int): String? = when (status) {
    InstallStatus.DOWNLOADED -> "ready"
    InstallStatus.PENDING, InstallStatus.DOWNLOADING, InstallStatus.INSTALLING -> "downloading"
    else -> null
  }

  private fun openPlayListing(activity: Activity): Boolean {
    val id = activity.packageName
    val play = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$id"))
      .setPackage("com.android.vending")
    return try {
      activity.startActivity(play)
      true
    } catch (_: ActivityNotFoundException) {
      try {
        activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=$id")))
        true
      } catch (_: ActivityNotFoundException) {
        false
      }
    }
  }

  private fun preview(): String? {
    val activity = appContext.currentActivity ?: return null
    if ((activity.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) == 0) return null
    val extra = activity.intent.getStringExtra("pushofficePlayUpdatePreview")
    return previewState ?: extra?.takeIf {
      it in setOf("none", "available", "store", "downloading", "ready", "cancelled", "failed")
    }
  }

  private companion object {
    const val UPDATE_REQUEST_CODE = 59303
    const val PREPARATION_TIMEOUT_MS = 5_000L
    val STARTABLE_STATES = setOf("available", "store", "cancelled", "failed")
  }

  private data class PreparedUpdate(
    val token: Int,
    val activity: WeakReference<ComponentActivity>,
    val generation: Int,
    val installing: Boolean,
    val state: String,
    val info: AppUpdateInfo?,
    val preparedAt: Long,
  )
}
