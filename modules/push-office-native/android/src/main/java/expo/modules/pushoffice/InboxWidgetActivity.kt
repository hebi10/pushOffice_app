package expo.modules.pushoffice

import android.app.Activity
import android.app.AlertDialog
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.BaseAdapter
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.ScrollView
import android.widget.SearchView
import android.widget.Toast
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class InboxWidgetActivity : Activity() {
  private lateinit var entry: InboxWidgetEntry
  private lateinit var ui: InboxWidgetEditorViews
  private lateinit var apps: Map<String, ApplicationInfo>
  private var widgetId = AppWidgetManager.INVALID_APPWIDGET_ID
  private var draft: InboxWidgetDraft? = null
  private var picking: InboxWidgetDraft? = null
  private var query = ""
  private var adjusted = false
  private var editor: ScrollView? = null
  private var offset = 0
  private val titleText get() = getString(R.string.widget_inbox_label)
  private val manual get() = "홈 화면을 길게 누른 뒤 위젯 → Push Office → $titleText 순으로 선택해 주세요."

  override fun onCreate(state: Bundle?) {
    val dark = when (getSharedPreferences("push_office_ui", MODE_PRIVATE).getString("themeMode", "system")) {
      "dark" -> true
      "light" -> false
      else -> resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    }
    setTheme(if (dark) R.style.PushOfficeEntryDark else R.style.PushOfficeEntryLight)
    super.onCreate(state)
    InboxWidgetLaunchActivity.editing(this)
    val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    setResult(RESULT_CANCELED, resultFor(id))
    // The exported alias accepts only the launcher's configure action. App modes are private.
    entry = InboxWidgetEntry.resolve(
      internal = intent.component?.className == InboxWidgetActivity::class.java.name,
      configure = intent.action == AppWidgetManager.ACTION_APPWIDGET_CONFIGURE,
      pin = intent.getBooleanExtra("pin", false), manage = intent.getBooleanExtra("manage", false),
      edit = intent.getBooleanExtra("edit", false), id = id, ids = InboxWidgets.ids(this)
    ) ?: run { finish(); return }
    widgetId = when (entry) {
      InboxWidgetEntry.EDIT -> id
      InboxWidgetEntry.MANAGE -> state?.getInt("target") ?: AppWidgetManager.INVALID_APPWIDGET_ID
      InboxWidgetEntry.PIN -> AppWidgetManager.INVALID_APPWIDGET_ID
    }
    WindowCompat.setDecorFitsSystemWindows(window, false)
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = !dark
      isAppearanceLightNavigationBars = !dark
    }
    if (Build.VERSION.SDK_INT >= 33) {
      onBackInvokedDispatcher.registerOnBackInvokedCallback(
        android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, ::cancel)
    }
    ui = InboxWidgetEditorViews(this, dark)
    query = state?.getString("query").orEmpty()
    offset = state?.getInt("offset") ?: 0
    adjusted = state?.getBoolean("adjusted") == true
    load(state?.getStringArrayList("draft"), state?.getStringArrayList("picking"))
  }

  private fun resultFor(id: Int) = Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)

  override fun finish() {
    InboxWidgetLaunchActivity.finished(this)
    super.finish()
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putInt("target", widgetId)
    outState.putInt("offset", editor?.scrollY ?: offset)
    outState.putBoolean("adjusted", adjusted)
    outState.putString("query", query)
    draft?.let { outState.putStringArrayList("draft", ArrayList(it.packages)) }
    picking?.let { outState.putStringArrayList("picking", ArrayList(it.packages)) }
  }

  override fun onRestart() {
    super.onRestart()
    offset = editor?.scrollY ?: offset
    load(draft?.packages, picking?.packages)
  }

  private fun load(saved: List<String>?, staged: List<String>?) {
    apps = InboxWidgets.available(this).associateBy { it.packageName }
    if (entry != InboxWidgetEntry.PIN && widgetId !in InboxWidgets.ids(this)) {
      if (entry == InboxWidgetEntry.MANAGE) manager() else finish()
      return
    }
    val original = saved ?: if (entry == InboxWidgetEntry.PIN) emptyList() else InboxWidgets.read(this, widgetId)
    val selection = InboxWidgetDraft(original, apps.keys)
    adjusted = adjusted || original != selection.packages
    draft = selection
    if (staged != null && apps.isNotEmpty()) picker(InboxWidgetDraft(staged, apps.keys))
    else edit(selection)
  }

  @Suppress("OVERRIDE_DEPRECATION")
  override fun onBackPressed() = cancel()

  private fun cancel() {
    when {
      picking != null -> edit(checkNotNull(draft))
      entry == InboxWidgetEntry.MANAGE && draft != null -> manager()
      else -> finish()
    }
  }

  private fun manager() = with(ui) {
    widgetId = AppWidgetManager.INVALID_APPWIDGET_ID
    draft = null
    picking = null
    editor = null
    adjusted = false
    offset = 0
    val body = column()
    body.addView(heading("$titleText 관리"))
    val ids = InboxWidgets.ids(this@InboxWidgetActivity)
    if (ids.isEmpty()) body.addView(label("홈 화면에 추가한 위젯이 없어요. $manual"), block(16))
    else body.addView(label("변경할 위젯을 선택해 주세요."), block(8))
    ids.forEachIndexed { index, id ->
      val names = InboxWidgets.read(this@InboxWidgetActivity, id).mapNotNull { apps[it] }
        .joinToString(", ") { it.loadLabel(packageManager).toString() }
      val item = action("위젯 ${index + 1}   ·   ${names.ifEmpty { "앱 선택 필요" }}") {
        widgetId = id
        load(null, null)
      }
      item.gravity = Gravity.START or Gravity.CENTER_VERTICAL
      item.setPadding(dp(14), dp(12), dp(14), dp(12))
      body.addView(item, block(10))
    }
    install(scroll(body), action("닫기") { finish() })
  }

  private fun edit(selection: InboxWidgetDraft): Unit = with(ui) {
    if (picking != null) WindowCompat.getInsetsController(window, window.decorView).hide(WindowInsetsCompat.Type.ime())
    picking = null
    query = ""
    draft = selection
    val body = column()
    body.addView(heading(titleText))
    val preview = card().apply { gravity = Gravity.CENTER; minimumHeight = dp(88) }
    if (apps.isEmpty()) {
      preview.addView(label("설정 → 알림 수집 및 필터 → 알림을 읽을 앱 선택에서 먼저 앱을 선택해 주세요."))
    } else if (selection.packages.isEmpty()) {
      preview.addView(label("홈 화면에 표시할 앱을 1~${InboxWidgetPolicy.MAX_APPS}개 선택해 주세요."))
    } else {
      val icons = row()
      selection.packages.forEach { pkg ->
        val info = apps.getValue(pkg)
        icons.addView(icon(info, info.loadLabel(packageManager).toString()))
      }
      preview.addView(icons, LinearLayout.LayoutParams(-2, -2))
      preview.addView(label("미리보기", 13f).apply { gravity = Gravity.CENTER })
    }
    body.addView(preview, block(16))
    if (adjusted) body.addView(label("설치되어 있지 않거나 알림 목록에서 해제한 앱은 제외했어요."), block(10))
    if (apps.isNotEmpty()) {
      val heading = row()
      heading.addView(label("선택한 앱 ${selection.packages.size}/${InboxWidgetPolicy.MAX_APPS}", 16f, true), fill())
      heading.addView(action("앱 선택") {
        offset = editor?.scrollY ?: 0
        editor = null
        picker(InboxWidgetDraft(selection.packages, apps.keys))
      }.apply { setTextColor(accent) })
      body.addView(heading, block(16))
      selection.packages.forEachIndexed { index, pkg ->
        val info = apps.getValue(pkg)
        val name = info.loadLabel(packageManager).toString()
        val appRow = row()
        appRow.addView(icon(info))
        appRow.addView(label(name, 15f, true), fill())
        val actions = row()
        fun change(update: () -> Unit) {
          offset = editor?.scrollY ?: 0
          update()
          edit(selection)
        }
        actions.addView(tool(android.R.drawable.arrow_up_float, "$name 위로 이동", index > 0) {
          change { selection.move(pkg, -1) }
        })
        actions.addView(tool(android.R.drawable.arrow_down_float, "$name 아래로 이동", index < selection.packages.lastIndex) {
          change { selection.move(pkg, 1) }
        })
        actions.addView(tool(android.R.drawable.ic_menu_close_clear_cancel, "$name 선택 해제", true) {
          change { selection.remove(pkg) }
        })
        val container = card()
        container.addView(appRow, block())
        if (resources.configuration.screenWidthDp < 360 || resources.configuration.fontScale > 1.3f) {
          actions.gravity = Gravity.END
          container.addView(actions, block())
        } else appRow.addView(actions)
        body.addView(container, block(8))
      }
    }
    val save = action(if (entry == InboxWidgetEntry.PIN) "위젯 추가 요청" else "저장", true, ::submit)
    save.isEnabled = selection.canSave
    if (!save.isEnabled) save.alpha = .45f
    editor = scroll(body, offset)
    install(checkNotNull(editor), controls(save, ::cancel))
  }

  private fun picker(selection: InboxWidgetDraft) = with(ui) {
    picking = selection
    val panel = column()
    panel.addView(heading("앱 선택"))
    val search = SearchView(this@InboxWidgetActivity).apply {
      isIconifiedByDefault = false
      queryHint = "앱 이름 검색"
      setQuery(this@InboxWidgetActivity.query, false)
      clearFocus()
    }
    panel.addView(search, block(8))
    val list = ListView(this@InboxWidgetActivity)
    val empty = label("검색 결과가 없어요.")
    panel.addView(empty, block(12))
    list.emptyView = empty
    panel.addView(list, LinearLayout.LayoutParams(-1, 0, 1f))
    val done = action("", true) { edit(selection) }
    val choices = apps.mapValues { it.value.loadLabel(packageManager).toString() }.toList().sortedBy { it.second }
    val adapter = object : BaseAdapter() {
      private var visible = choices
      fun update() {
        visible = choices.filter { (pkg, name) -> name.contains(query.trim(), true) || pkg.contains(query.trim(), true) }
        done.text = "선택 완료 (${selection.packages.size}/${InboxWidgetPolicy.MAX_APPS})"
        notifyDataSetChanged()
      }
      override fun getCount() = visible.size
      override fun getItem(position: Int) = visible[position]
      override fun getItemId(position: Int) = position.toLong()
      override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
        val (pkg, name) = getItem(position)
        return (convertView as? CheckBox ?: CheckBox(this@InboxWidgetActivity)).apply {
          text = name
          textSize = 16f
          minimumHeight = dp(56)
          isChecked = pkg in selection.packages
          isEnabled = isChecked || selection.packages.size < InboxWidgetPolicy.MAX_APPS
          val image = apps.getValue(pkg).loadIcon(packageManager)
          image.setBounds(0, 0, dp(36), dp(36))
          setCompoundDrawablesRelative(null, null, image, null)
          compoundDrawablePadding = dp(8)
          setOnClickListener {
            if (isChecked) selection.add(pkg) else selection.remove(pkg)
            update()
          }
        }
      }
    }
    list.adapter = adapter
    adapter.update()
    search.setOnQueryTextListener(object : SearchView.OnQueryTextListener {
      override fun onQueryTextSubmit(value: String?) = false
      override fun onQueryTextChange(value: String?): Boolean {
        query = value.orEmpty()
        adapter.update()
        return true
      }
    })
    install(panel, controls(done, ::cancel))
  }

  private fun submit() {
    val selection = draft ?: return
    val result = selection.submit(if (entry == InboxWidgetEntry.PIN) null else widgetId, InboxWidgets.ids(this),
      save = { id, packages -> InboxWidgets.save(this, id, packages) },
      pin = { packages -> InboxWidgets.pin(this, packages) })
    when (result) {
      InboxWidgetResult.SAVED -> {
        setResult(RESULT_OK, resultFor(widgetId))
        finish()
      }
      InboxWidgetResult.REQUESTED -> {
        Toast.makeText(this, "위젯 추가를 요청했어요. 홈 화면에서 확인해 주세요.", Toast.LENGTH_LONG).show()
        finish()
      }
      InboxWidgetResult.MANUAL -> AlertDialog.Builder(this).setTitle("홈 화면에서 직접 추가")
        .setMessage(manual).setPositiveButton("확인", null).show()
      InboxWidgetResult.FAILED -> {
        Toast.makeText(this, "위젯과 선택한 앱을 다시 확인해 주세요.", Toast.LENGTH_LONG).show()
        load(selection.packages, null)
      }
    }
  }
}
