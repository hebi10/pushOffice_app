package expo.modules.pushoffice

import android.app.Activity
import android.content.pm.ApplicationInfo
import android.content.res.Configuration
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/** Match the native quick-entry controls, including an explicit in-app theme override. */
internal class InboxWidgetEditorViews(private val host: Activity, dark: Boolean) {
  private val colors = host.createConfigurationContext(Configuration(host.resources.configuration).apply {
    uiMode = (uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or
      (if (dark) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO)
  })
  private val surface = colors.getColor(R.color.po_native_surface)
  private val primary = colors.getColor(R.color.po_native_primary)
  private val onPrimary = colors.getColor(R.color.po_native_on_primary)
  private val border = colors.getColor(R.color.po_widget_border)
  private val secondary = colors.getColor(R.color.po_native_secondary)
  private val textColor = colors.getColor(R.color.po_native_text)
  private val page = if (dark) 0xff111315.toInt() else 0xfff7f8fa.toInt()
  val accent = if (dark) 0xff93c5fd.toInt() else 0xff2563eb.toInt()
  fun dp(value: Int) = (value * host.resources.displayMetrics.density + .5f).toInt()
  fun block(gap: Int = 0) = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(gap) }
  fun fill() = LinearLayout.LayoutParams(0, -2, 1f)
  fun row() = LinearLayout(host).apply { gravity = Gravity.CENTER_VERTICAL }
  fun column() = LinearLayout(host).apply { orientation = LinearLayout.VERTICAL }

  private fun shape(color: Int, radius: Int, outlined: Boolean) = GradientDrawable().apply {
    setColor(color)
    cornerRadius = dp(radius).toFloat()
    if (outlined) setStroke(dp(1), border)
  }

  fun card() = column().apply {
    background = shape(surface, 12, true)
    setPadding(dp(12), dp(6), dp(12), dp(6))
  }

  fun label(value: String, size: Float = 15f, strong: Boolean = false) = TextView(host).apply {
    text = value
    textSize = size
    setTextColor(if (strong) textColor else secondary)
    if (strong) setTypeface(null, Typeface.BOLD)
  }

  fun heading(value: String) = label(value, 20f, true).apply {
    ViewCompat.setAccessibilityHeading(this, true)
  }

  private fun View.touchFeedback() {
    val attrs = host.obtainStyledAttributes(intArrayOf(android.R.attr.selectableItemBackground))
    foreground = attrs.getDrawable(0)
    attrs.recycle()
    minimumHeight = dp(48)
    minimumWidth = dp(48)
  }

  fun action(value: String, emphasized: Boolean = false, click: () -> Unit) = Button(host).apply {
    text = value
    textSize = if (emphasized) 16f else 15f
    isAllCaps = false
    stateListAnimator = null
    setPadding(dp(8), dp(8), dp(8), dp(8))
    setTextColor(if (emphasized) onPrimary else textColor)
    if (emphasized) setTypeface(null, Typeface.BOLD)
    background = shape(if (emphasized) primary else surface, 9, !emphasized)
    touchFeedback()
    setOnClickListener { click() }
  }

  fun controls(confirm: Button, cancel: () -> Unit) = row().apply {
    addView(action("취소", click = cancel), fill().apply { weight = .65f; marginEnd = dp(8) })
    addView(confirm, fill())
  }

  fun icon(app: ApplicationInfo, description: String? = null) = ImageView(host).apply {
    setImageDrawable(app.loadIcon(host.packageManager))
    contentDescription = description
    if (description == null) importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
    layoutParams = LinearLayout.LayoutParams(dp(44), dp(44))
    setPadding(dp(4), dp(4), dp(4), dp(4))
  }

  fun tool(resource: Int, description: String, enabled: Boolean, click: () -> Unit) = ImageButton(host).apply {
    setImageResource(resource)
    setColorFilter(textColor)
    contentDescription = description
    scaleType = ImageView.ScaleType.FIT_CENTER
    setPadding(dp(12), dp(12), dp(12), dp(12))
    background = null
    layoutParams = LinearLayout.LayoutParams(dp(48), dp(48))
    touchFeedback()
    isEnabled = enabled
    alpha = if (enabled) 1f else .32f
    setOnClickListener { click() }
  }

  fun scroll(body: View, offset: Int = 0) = ScrollView(host).apply {
    addView(body)
    if (offset > 0) post { scrollTo(0, offset) }
  }

  fun install(content: View, actions: View) {
    val panel = column().apply {
      setPadding(dp(16), dp(12), dp(16), dp(12))
      addView(content, LinearLayout.LayoutParams(-1, 0, 1f))
      addView(actions, block(10))
    }
    val frame = FrameLayout(host).apply {
      setBackgroundColor(page)
      addView(panel, FrameLayout.LayoutParams(-1, -1, Gravity.CENTER_HORIZONTAL))
    }
    ViewCompat.setOnApplyWindowInsetsListener(frame) { view, insets ->
      val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
        WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
      view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
      insets
    }
    frame.addOnLayoutChangeListener { view, left, _, right, _, _, _, _, _ ->
      val width = minOf(right - left - view.paddingLeft - view.paddingRight, dp(640))
      if (width > 0 && panel.layoutParams.width != width) {
        panel.layoutParams = FrameLayout.LayoutParams(width, -1, Gravity.CENTER_HORIZONTAL)
      }
    }
    host.setContentView(frame)
    ViewCompat.requestApplyInsets(frame)
  }
}
