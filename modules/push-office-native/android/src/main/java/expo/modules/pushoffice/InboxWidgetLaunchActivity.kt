package expo.modules.pushoffice

import android.app.Activity
import android.app.ActivityManager
import android.content.Intent
import android.os.Bundle
import java.util.WeakHashMap
import java.util.concurrent.atomic.AtomicReference

// Starting the singleTask MainActivity directly would close a native editor above it.
// Keep only the latest widget coordinates in memory and validate them when Main resumes.
class InboxWidgetLaunchActivity : Activity() {
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    if (state == null && intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) {
      pending = Intent.makeMainActivity(InboxWidgetViews.main(this)).putExtras(intent)
      deliver(this)
    }
    finish()
  }

  companion object {
    // Activity lifecycle callbacks and incoming taps all run on the main thread.
    private val editors = WeakHashMap<Activity, Boolean>()
    private var pending: Intent? = null
    private val ready = AtomicReference<Intent?>()

    // Expo may replace the launcher intent while bootstrapping. Only this private
    // activity can enqueue a tap. No widget data enters recents or public intents.
    internal fun take() = ready.getAndSet(null)

    fun editing(activity: Activity) { editors[activity] = true }

    fun finished(activity: Activity) {
      if (editors.remove(activity) == true) deliver(activity)
    }

    private fun deliver(activity: Activity) {
      val target = pending ?: return
      val editor = editors.keys.firstOrNull { !it.isFinishing && !it.isDestroyed }
      if (editor != null) {
        @Suppress("DEPRECATION")
        (activity.getSystemService(ACTIVITY_SERVICE) as ActivityManager).appTasks
          .firstOrNull { it.taskInfo.id == editor.taskId }?.moveToFront()
        return
      }
      pending = null
      ready.set(target)
      activity.startActivity(Intent.makeMainActivity(InboxWidgetViews.main(activity))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
    }
  }
}
