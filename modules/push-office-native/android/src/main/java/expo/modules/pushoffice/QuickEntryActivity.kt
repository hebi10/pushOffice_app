package expo.modules.pushoffice

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import androidx.core.view.WindowCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import android.content.res.Configuration
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.speech.*
import android.view.View
import android.view.Gravity
import android.view.WindowInsets
import android.view.WindowManager
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.*
import kotlinx.coroutines.*
import java.time.*
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.UUID

/** A small native surface shared by the tile, widgets and app. Recording is always user initiated. */
class QuickEntryActivity : Activity() {
  private val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main.immediate)
  private lateinit var root: LinearLayout
  private lateinit var form: QuickEntryForm
  private var original: ScheduleRecord? = null
  private var saving = false
  private var committed = false
  private var savedCalendarDate: String? = null

  private fun calendarResult(date: String) {
    savedCalendarDate = date
    setResult(RESULT_OK, Intent().putExtra(CalendarQuickEntryDate.EXTRA_DATE, date))
  }
  private lateinit var transcript: EditText
  private lateinit var status: TextView
  private var recognizer: SpeechRecognizer?=null
  private var voiceRequested=false
  private val session=CaptureSession()
  private var applyingSpeech=false
  private var modelJob: Job?=null
  private var chooserVisible = false
  private val calendarDate: LocalDate? by lazy {
    runCatching { CalendarQuickEntryDate.parse(intent.getStringExtra(CalendarQuickEntryDate.EXTRA_DATE)) }.getOrNull()
  }
  internal val isDark: Boolean get() = when(
    getSharedPreferences("push_office_ui", MODE_PRIVATE).getString("themeMode","system")
  ) {
    "dark" -> true
    "light" -> false
    else -> (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
  }
  internal val actionColor: Int get() = if(isDark) Color.rgb(231,233,236) else Color.rgb(35,38,43)
  internal val onPrimary: Int get() = if(isDark) Color.rgb(17,19,21) else Color.WHITE
  internal val surface: Int get() = if(isDark) Color.rgb(28,31,34) else Color.WHITE
  internal val foregroundColor: Int get() = if(isDark) Color.rgb(245,246,247) else Color.rgb(28,30,33)
  internal val secondary: Int get() = if(isDark) Color.rgb(177,182,189) else Color.rgb(93,98,105)
  internal val fieldBackground: Int get() = if(isDark) Color.rgb(41,45,49) else Color.rgb(236,238,241)
  private val inputBorder: Int get() = if(isDark) Color.rgb(119,127,136) else Color.rgb(129,136,145)
  internal val dangerColor: Int get() = if(isDark) Color.rgb(255,120,120) else Color.rgb(180,35,24)
  private val zone get()=ScheduleZone.fallback(ReminderSettings.load(this).timezone,ZoneId.systemDefault())
  private fun eventZone(record: ScheduleRecord)=record.anchorZone?.let(ZoneId::of) ?: zone
  @Suppress("DEPRECATION")
  override fun onCreate(state: Bundle?) {
    setTheme(if (isDark) R.style.PushOfficeEntryDark else R.style.PushOfficeEntryLight)
    super.onCreate(state)
    InboxWidgetLaunchActivity.editing(this)
    state?.getString("savedCalendarDate")?.let(::calendarResult)
    if (state?.getBoolean("committed") == true) { finish(); return }
    WindowCompat.setDecorFitsSystemWindows(window, false)
    WindowCompat.getInsetsController(window, window.decorView).apply {
      isAppearanceLightStatusBars = !isDark
      isAppearanceLightNavigationBars = !isDark
    }
    window.setLayout(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT)
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    if (Build.VERSION.SDK_INT >= 33) {
      onBackInvokedDispatcher.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT) {
        if (chooserVisible) finish() else closeEditor()
      }
    }
    val restored = state?.getSerializable("entry") as? EntryState
    if (restored != null) {
      val suggestionId = intent.getStringExtra("suggestionId")
      if (suggestionId != null && NotificationSuggestionStore.get(this, suggestionId) == null) {
        finish()
        return
      }
      restored.originalId?.let { id ->
        val latest = ScheduleStore(this).use { it.get(id) }
        if (latest == null || latest.updatedAt != restored.originalRevision) {
          Toast.makeText(this, "기존 일정이 변경됐어요. 다시 열어 주세요.", Toast.LENGTH_LONG).show()
          finish()
          return
        }
        original = latest
      }
      display(restored, false)
      return
    }
    val calendarEntry = intent.getSerializableExtra(CalendarEntry.EXTRA_DRAFT) as? EntryState
    if (calendarEntry != null) {
      display(calendarEntry, calendarEntry.input.isBlank())
      return
    }
    when(intent.getStringExtra("entryMode")) {
      "text" -> editor(false)
      "sharedText" -> {
        val shared = SharedScheduleText.accept(Intent.ACTION_SEND, "text/plain", intent.getStringExtra(SharedScheduleText.EXTRA))
        if (shared == null) chooser() else {
          val entry = emptyEntry()
          entry.guidance = "공유한 텍스트를 확인하고 직접 저장해 주세요."
          entry.input = shared
          entry.draft.input(shared, ZonedDateTime.now(zone))
          display(entry, false)
        }
      }
      "voice" -> editor(true)
      "notificationSuggestion" -> {
        val suggestion = intent.getStringExtra("suggestionId")?.let { NotificationSuggestionStore.get(this, it) }
        if (suggestion == null) { finish(); return }
        val date = suggestion.startAt?.let { Instant.ofEpochMilli(it).atZone(zone) }
        val entry = emptyEntry()
        entry.chooseDate = suggestion.triage == "needs_confirmation" || date == null
        entry.input = suggestion.title
        entry.source = suggestion.excerpt
        entry.guidance = "알림 출처: " + suggestion.sourceApp + "\n내용: " + suggestion.excerpt +
          if (entry.chooseDate) "\n날짜와 시간을 직접 선택해 주세요." else ""
        entry.draft.seed(entry.input, if (entry.chooseDate) null else date, null, false, "none")
        display(entry, false)
      }
      else -> if (calendarDate != null) editor(false) else chooser()
    }
  }
  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    savedCalendarDate?.let { outState.putString("savedCalendarDate", it) }
    if (committed) outState.putBoolean("committed", true)
    else if (!chooserVisible && ::form.isInitialized) {
      form.syncCategory()
      outState.putSerializable("entry", form.state)
    }
  }
  private fun availableViewport(): Pair<Int,Int> {
    if(Build.VERSION.SDK_INT>=30) {
      val metrics=windowManager.currentWindowMetrics
      val insets=metrics.windowInsets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
      return (metrics.bounds.width()-insets.left-insets.right).coerceAtLeast(1) to
        (metrics.bounds.height()-insets.top-insets.bottom).coerceAtLeast(1)
    }
    return resources.displayMetrics.widthPixels.coerceAtLeast(1) to resources.displayMetrics.heightPixels.coerceAtLeast(1)
  }
  private fun boundedEntryWidth(full: Boolean = false, inset: Int = 0): Int =
    QuickEntryViewport.width(availableViewport().first - inset, dp(400), full)

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    if (chooserVisible) chooser()
    else if (::form.isInitialized) window.decorView.requestApplyInsets()
  }
  private fun chooser() {
    chooserVisible=true
    exitEditor()
    root=LinearLayout(this).apply {
      orientation=LinearLayout.VERTICAL
      setPadding(dp(20),dp(12),dp(20),dp(22))
      background=GradientDrawable().apply {
        setColor(surface)
        val r=dp(10).toFloat()
        cornerRadii=floatArrayOf(r,r,r,r,0f,0f,0f,0f)
      }
    }
    val scroll=object: ScrollView(this) {
      override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val maxHeight=(availableViewport().second-dp(32)).coerceAtLeast(1)
        val height=if(MeasureSpec.getMode(heightMeasureSpec)==MeasureSpec.UNSPECIFIED) maxHeight
          else MeasureSpec.getSize(heightMeasureSpec).coerceAtMost(maxHeight)
        super.onMeasure(widthMeasureSpec,MeasureSpec.makeMeasureSpec(height,MeasureSpec.AT_MOST))
      }
    }.apply { addView(root); isFillViewport=false }
    val backdrop = FrameLayout(this).apply {
      setBackgroundColor(0x66000000)
      setOnClickListener { finish() }
      addView(scroll, FrameLayout.LayoutParams(boundedEntryWidth(full = true), -2,
        Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL))
    }
    ViewCompat.setOnApplyWindowInsetsListener(backdrop) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      insets
    }
    setContentView(backdrop)
    root.addView(View(this).apply {
      background=GradientDrawable().apply {
        setColor(inputBorder)
        cornerRadius=dp(3).toFloat()
      }
      importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO
    },LinearLayout.LayoutParams(dp(42),dp(4)).apply {
      gravity=Gravity.CENTER_HORIZONTAL
      bottomMargin=dp(10)
    })
    val heading=LinearLayout(this).apply {
      orientation=LinearLayout.HORIZONTAL
      gravity=Gravity.CENTER_VERTICAL
    }
    heading.addView(TextView(this).apply {
      text=getString(R.string.tile_label)
      textSize=12f
      setTextColor(actionColor)
      setTypeface(null,Typeface.BOLD)
    },LinearLayout.LayoutParams(0,-2,1f))
    heading.addView(TextView(this).apply {
      text="×"
      contentDescription=getString(R.string.quick_entry_close)
      textSize=28f
      gravity=Gravity.CENTER
      setTextColor(secondary)
      minimumHeight=dp(48)
      minimumWidth=dp(48)
      isClickable=true
      isFocusable=true
      setOnClickListener { finish() }
    },LinearLayout.LayoutParams(dp(48),dp(48)))
    root.addView(heading)
    root.addView(ImageView(this).apply {
      setImageResource(R.drawable.quick_entry_mono)
      setColorFilter(actionColor)
      scaleType=ImageView.ScaleType.FIT_CENTER
      importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO
    },LinearLayout.LayoutParams(dp(140),dp(106)).apply {
      gravity=Gravity.CENTER_HORIZONTAL
      bottomMargin=dp(10)
    })
    root.addView(TextView(this).apply {
      text=getString(R.string.quick_entry_title)
      textSize=22f
      setTextColor(foregroundColor)
      setTypeface(null,Typeface.BOLD)
      gravity=Gravity.CENTER
      setPadding(0,0,0,dp(8))
    })
    root.addView(TextView(this).apply {
      text=getString(R.string.quick_entry_description)
      textSize=14f
      setTextColor(secondary)
      gravity=Gravity.CENTER
      setPadding(0,0,0,dp(12))
    })
    fun choice(title: Int, detail: Int, description: Int, iconRes: Int, primary: Boolean, action: ()->Unit) {
      val textColor=if(primary) (onPrimary) else foregroundColor
      val row=LinearLayout(this).apply {
        orientation=LinearLayout.HORIZONTAL
        gravity=Gravity.CENTER_VERTICAL
        setPadding(dp(14),dp(12),dp(14),dp(12))
        minimumHeight=dp(72)
        background=GradientDrawable().apply {
          setColor(if(primary) actionColor else fieldBackground)
          cornerRadius=dp(8).toFloat()
          if(!primary) setStroke(dp(1),inputBorder)
        }
        val attributes=obtainStyledAttributes(intArrayOf(android.R.attr.selectableItemBackground))
        foreground=attributes.getDrawable(0)
        attributes.recycle()
        isClickable=true
        isFocusable=true
        contentDescription=getString(description)
        accessibilityDelegate=object: View.AccessibilityDelegate() {
          override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfo) {
            super.onInitializeAccessibilityNodeInfo(host,info)
            info.className=Button::class.java.name
          }
        }
        setOnClickListener { action() }
      }
      row.addView(ImageView(this).apply {
        setImageResource(iconRes)
        setColorFilter(textColor)
        importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO
      },LinearLayout.LayoutParams(dp(24),dp(24)).apply { marginEnd=dp(12) })
      val copy=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL }
      copy.addView(TextView(this).apply {
        text=getString(title)
        textSize=16f
        setTextColor(textColor)
        setTypeface(null,Typeface.BOLD)
        importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO
      })
      copy.addView(TextView(this).apply {
        text=getString(detail)
        textSize=13f
        setTextColor(if(primary) textColor else secondary)
        alpha=if(primary) 0.85f else 1f
        setPadding(0,dp(3),0,0)
        importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO
      })
      row.addView(copy,LinearLayout.LayoutParams(0,-2,1f))
      row.addView(TextView(this).apply {
        text="›"
        textSize=24f
        setTextColor(textColor)
        gravity=Gravity.CENTER
        importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO
      },LinearLayout.LayoutParams(dp(22),-2))
      root.addView(row,LinearLayout.LayoutParams(-1,-2).apply { topMargin=dp(10) })
    }
    choice(R.string.quick_entry_text,R.string.quick_entry_text_detail,R.string.quick_entry_text_accessibility,android.R.drawable.ic_menu_edit,true) { editor(false) }
    choice(R.string.quick_entry_voice,R.string.quick_entry_voice_detail,R.string.quick_entry_voice_accessibility,android.R.drawable.ic_btn_speak_now,false) { editor(true) }
  }

  private fun emptyEntry() = EntryState(QuickEntryDraft(calendarDate, ZonedDateTime.now(zone)), zone.id)
  private fun editor(voice: Boolean) {
    val entry = emptyEntry()
    entry.fromChooser = chooserVisible
    display(entry, !voice)
    if (voice) status.text="음성 입력 시작을 누르면 기기 내 한국어 인식을 확인합니다."
  }

  private fun display(entry: EntryState, focus: Boolean) {
    chooserVisible = false
    session.enterEditor()
    form = QuickEntryForm(this, entry, ::closeEditor, ::save, {
      if (recognizer == null) beginSpeech() else { stopSpeech(); status.text = "음성 입력을 중지했어요." }
    }) {
      session.inputChanged()
      if (!applyingSpeech) stopSpeech()
    }
    transcript = form.transcript
    status = form.status
    form.install(focus)
  }

  @Deprecated("Back is delegated to the active editor")
  override fun onBackPressed() {
    if (chooserVisible) finish() else closeEditor()
  }

  private fun closeEditor() {
    if (saving) return
    fun leave() {
      form.hideKeyboard()
      if (form.state.fromChooser) { original = null; chooser() } else finish()
    }
    if (!form.state.dirty) leave()
    else AlertDialog.Builder(this).setTitle("작성 중인 일정을 닫을까요?")
      .setMessage("저장하지 않은 내용은 사라져요.")
      .setNegativeButton("계속 작성", null)
      .setPositiveButton("닫기") { _, _ -> leave() }.show()
  }

  private fun shift(entry: EntryState, minutes: Int) {
    val parsed = ParsedSchedule(title = entry.draft.title, shiftMinutes = minutes)
    val candidates = ScheduleStore(this).use { ScheduleParser.targets(parsed, it.all()) }.filterNot { it.isAllDay }
    if (candidates.isEmpty()) { form.report("시간을 변경할 일정이 없습니다. 제목을 확인해 주세요."); return }
    val choices: List<Pair<String, () -> Unit>> = candidates.map { record ->
      val before = Instant.ofEpochMilli(record.startAt).atZone(eventZone(record))
      val after = before.plusMinutes(minutes.toLong())
      val end = record.endAt?.let { Instant.ofEpochMilli(it).atZone(before.zone).plusMinutes(minutes.toLong()) }
      ("${record.title} · ${before.format(FORMAT)} (${before.zone.id})") to {
        val next = EntryState(QuickEntryDraft(null, ZonedDateTime.now(before.zone)), before.zone.id)
        next.originalId = record.id
        next.originalRevision = record.updatedAt
        next.fromChooser = entry.fromChooser
        next.dirty = true
        next.input = record.title
        next.source = entry.input
        next.guidance = "변경 전 · " + before.format(FORMAT) + "\n변경 후 · " + after.format(FORMAT)
        next.category = record.category
        next.location = record.location.orEmpty()
        next.meeting = record.meetingUrl.orEmpty()
        next.notes = record.notes.orEmpty()
        next.offsets = record.reminderOffsets.toMutableSet()
        next.notify = record.notificationEnabled
        next.draft.seed(record.title, after, end, false, record.repeatType, preserveOpenEnd = true)
        original = record
        display(next, false)
      }
    }
    showBrandedDialog("변경할 일정을 선택해 주세요", null, choices, "취소") {}
  }

  private fun save() {
    if (saving) return
    stopSpeech()
    val entry = form.state
    form.syncCategory()
    val model = entry.draft
    model.shiftMinutes?.let { shift(entry, it); return }
    if (entry.chooseDate) { form.pickDate(false); return }
    if (model.error == null && !model.allDay && model.time == null) { form.pickTime(false); return }
    val formZone = form.zone
    val original = this.original
    saving = true
    try {
      val (start, endAt) = model.bounds(formZone)
      val location = ScheduleExtras.location(entry.location)
      val meetingUrl = ScheduleExtras.meetingUrl(entry.meeting)
      val notes = ScheduleExtras.notes(entry.notes)
      val category = ScheduleCategory.validate(entry.category)
      val now = System.currentTimeMillis()
      val todayAllDay = form.startedAllDay()
      val base = original ?: ScheduleRecord(UUID.randomUUID().toString(), "local", "event", model.title,
        start, createdAt = now, updatedAt = now, anchorZone = formZone.id)
      val draft = base.copy(title = model.title.trim(), startAt = start, endAt = endAt, isAllDay = model.allDay,
        repeatType = model.repeatType, sourceText = entry.source ?: entry.input, updatedAt = now,
        location = location, meetingUrl = meetingUrl, notes = notes, category = category,
        notificationEnabled = entry.notify && !todayAllDay,
        reminderOffsets = ScheduleReminders.validate(entry.offsets.toList()))
      require(start > now || todayAllDay || draft.isAllDay && model.date == LocalDate.now(formZone) ||
        original != null && draft.repeatType != "none") { "미래 날짜와 시간을 지정해 주세요." }
      ScheduleTime.validate(draft,now)
      fun persistDraft() {
        try {
          // Re-read under the same global mutation lock; a stale preview must never overwrite another edit.
          val result = ScheduleSerial.withLock {
            if(original!=null) require(ScheduleStore(this).use { it.get(original.id) }==original) { "일정이 변경되었습니다. 다시 입력해 주세요." }
            val suggestionId = intent.getStringExtra("suggestionId")
            if (suggestionId != null) {
              require(NotificationSuggestionStore.get(this, suggestionId) != null) { "일정 후보가 만료됐습니다. 다시 확인해 주세요." }
              val duplicate = ScheduleStore(this).use { it.all().any { row -> row.title == draft.title && row.startAt == draft.startAt } }
              require(!duplicate) { "이미 같은 제목과 시각의 일정이 있습니다. 다시 확인해 주세요." }
            }
            val saved = ScheduleRuntime.save(this,draft)
            val dismissed = runCatching {
              if (suggestionId != null) NotificationSuggestionStore.dismiss(this, suggestionId)
            }.isSuccess
            saved.sync to dismissed
          }
          committed = true
          if (intent.hasExtra(CalendarEntry.EXTRA_DRAFT)) calendarResult(model.date.toString())
          val message = when {
            !result.first.alarmsReady -> "일정은 저장했습니다. 알림 예약을 확인하지 못했습니다. 설정에서 다시 예약해 주세요."
            !result.first.widgetsReady -> "일정은 저장했습니다. 위젯 갱신을 다시 확인해 주세요."
            !result.second -> "일정은 저장했습니다. 일정 후보 삭제는 다시 확인해 주세요."
            todayAllDay -> "오늘 종일 일정으로 저장했어요. 시작 시각이 지나 알림은 없어요."
            else -> "일정을 저장했습니다."
          }
          // A permission UI failure must never send a committed draft through the save path twice.
          runCatching { afterScheduleSave(draft,message) }.onFailure {
            Toast.makeText(this,"$message 알림 설정을 확인해 주세요.",Toast.LENGTH_LONG).show()
            finish()
          }
        } catch (e: Exception) {
          saving=false
          form.report(e.message?.takeIf { it.contains("주세요") || it.contains("일정") } ?: "일정을 저장하지 못했습니다. 다시 확인해 주세요.")
        }
      }
      val overlaps = ScheduleSerial.withLock {
        ScheduleStore(this).use { ScheduleConflicts.find(draft, it.all(), now, formZone) }
      }
      if (overlaps.isEmpty()) persistDraft()
      else {
        val lines = overlaps.joinToString("\n") { hit ->
          "${Instant.ofEpochMilli(hit.startAt).atZone(formZone).format(FORMAT)} · ${hit.title}"
        }
        AlertDialog.Builder(this).setTitle("겹치는 일정 확인")
          .setMessage(lines + "\n\n최대 8건 표시 · 반복 일정은 첫 예정 회차부터 30일 범위를 확인합니다. 종료 미지정 일정은 시작 시각만 비교합니다.")
          .setNegativeButton("다시 확인") { _, _ -> saving=false }
          .setPositiveButton("그대로 저장") { _, _ -> persistDraft() }
          .setOnCancelListener { saving=false }.show()
      }
    } catch(e: Exception) {
      saving=false
      form.report(e.message?.takeIf { it.contains("주세요") || it.contains("일정") || it.contains("시간") || it.contains("알림") }
        ?: "날짜와 시간을 다시 확인해 주세요.")
    }
  }
  private fun showBrandedDialog(
    title: String,
    message: String?,
    choices: List<Pair<String, () -> Unit>>,
    cancelLabel: String,
    onCancel: () -> Unit
  ) {
    val container=LinearLayout(this).apply {
      orientation=LinearLayout.VERTICAL
      setPadding(dp(20),dp(20),dp(20),dp(16))
      background=GradientDrawable().apply {
        setColor(surface)
        cornerRadius=dp(10).toFloat()
      }
    }
    container.addView(TextView(this).apply {
      text=title
      textSize=20f
      setTypeface(null,Typeface.BOLD)
      setTextColor(foregroundColor)
      setPadding(0,0,0,dp(10))
    })
    if(!message.isNullOrBlank()) container.addView(TextView(this).apply {
      text=message
      textSize=14f
      setTextColor(secondary)
      setPadding(0,0,0,dp(12))
    })
    val maxHeight=(resources.displayMetrics.heightPixels*0.78f).toInt().coerceAtLeast(dp(240))
    val scroll=object: ScrollView(this) {
      override fun onMeasure(widthSpec: Int, heightSpec: Int) {
        val size=if(MeasureSpec.getMode(heightSpec)==MeasureSpec.UNSPECIFIED) maxHeight
          else MeasureSpec.getSize(heightSpec).coerceAtMost(maxHeight)
        super.onMeasure(widthSpec,MeasureSpec.makeMeasureSpec(size,MeasureSpec.AT_MOST))
      }
    }.apply { addView(container); isFillViewport=false }
    val dialog=AlertDialog.Builder(this).setView(scroll).create()
    choices.forEachIndexed { index, entry ->
      val emphasized=choices.size==1 && index==0
      container.addView(TextView(this).apply {
        text=entry.first
        contentDescription=entry.first
        textSize=15f
        setTypeface(null,if(emphasized) Typeface.BOLD else Typeface.NORMAL)
        setTextColor(if(emphasized) (onPrimary) else foregroundColor)
        gravity=Gravity.CENTER_VERTICAL
        minimumHeight=dp(52)
        setPadding(dp(14),dp(12),dp(14),dp(12))
        isClickable=true
        isFocusable=true
        background=GradientDrawable().apply {
          setColor(if(emphasized) actionColor else fieldBackground)
          cornerRadius=dp(8).toFloat()
          if(!emphasized) setStroke(dp(1),inputBorder)
        }
        setOnClickListener { dialog.dismiss(); entry.second() }
      },LinearLayout.LayoutParams(-1,-2).apply { topMargin=dp(8) })
    }
    container.addView(TextView(this).apply {
      text=cancelLabel
      contentDescription=cancelLabel
      textSize=14f
      setTypeface(null,Typeface.BOLD)
      setTextColor(actionColor)
      gravity=Gravity.CENTER
      minimumHeight=dp(48)
      isClickable=true
      isFocusable=true
      setOnClickListener { dialog.dismiss(); onCancel() }
    },LinearLayout.LayoutParams(-1,dp(48)).apply { topMargin=dp(8) })
    dialog.setOnCancelListener { onCancel() }
    dialog.show()
    dialog.window?.setBackgroundDrawableResource(android.R.color.transparent)
    dialog.window?.setLayout(
      boundedEntryWidth(full = true, inset = dp(32)),
      WindowManager.LayoutParams.WRAP_CONTENT
    )
  }
  private fun beginSpeech() {
    session.inputChanged(); cancelModel()
    if(Build.VERSION.SDK_INT<31 || !SpeechRecognizer.isOnDeviceRecognitionAvailable(this)) { status.text="이 기기는 기기 내 음성 인식을 지원하지 않습니다. 텍스트를 이용해 주세요. 온라인 인식은 사용하지 않습니다."; return }
    if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED) { voiceRequested=true; status.text="마이크 권한을 허용한 뒤 음성 입력 시작을 다시 눌러 주세요."; requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO),80); return }
    stopSpeech()
    val token=session.startVoice() ?: return
    val recognizer=SpeechRecognizer.createOnDeviceSpeechRecognizer(this); this.recognizer=recognizer; form.setRecording(true)
    recognizer.setRecognitionListener(object: RecognitionListener {
      override fun onResults(results: Bundle?) {
        if(!session.accepts(token)) return
        applySpeech(results); stopSpeech()
        status.text="인식 결과를 확인해 주세요."
      }
      override fun onPartialResults(results: Bundle?) { if(session.accepts(token)) applySpeech(results) }
      override fun onError(error: Int) { if(!session.accepts(token)) return; stopSpeech(); status.text="기기 내 음성 인식 오류 ($error). 다시 시도하거나 텍스트를 입력해 주세요." }
      override fun onReadyForSpeech(params: Bundle?) {}
      override fun onBeginningOfSpeech() {}
      override fun onRmsChanged(rmsdB: Float) {}
      override fun onBufferReceived(buffer: ByteArray?) {}
      override fun onEndOfSpeech() {}
      override fun onEvent(eventType: Int, params: Bundle?) {}
    })
    val request=Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_LANGUAGE,"ko-KR").putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE,true).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS,true)
    if(Build.VERSION.SDK_INT>=33) {
      recognizer.checkRecognitionSupport(request,mainExecutor,object: RecognitionSupportCallback {
        override fun onSupportResult(support: RecognitionSupport) {
          if(!session.accepts(token) || isFinishing || isDestroyed) return
          if(support.installedOnDeviceLanguages.any { it.equals("ko-KR",true) || it.equals("ko",true) }) {
            status.text="듣고 있습니다…"; recognizer.startListening(request)
          } else {
            status.text="기기 내 한국어 모델이 설치되지 않았습니다. 다운로드 후 음성 입력을 다시 눌러 주세요."
            if(support.supportedOnDeviceLanguages.any { it.startsWith("ko",true) }) {
              val actions: List<Pair<String, () -> Unit>> = listOf(
                "다운로드 요청" to {
                  if(session.accepts(token)) try { recognizer.triggerModelDownload(request) }
                  catch(e: Exception) { status.text="모델 다운로드를 요청하지 못했습니다. 텍스트를 이용해 주세요." }
                }
              )
              showBrandedDialog(
                "한국어 음성 모델 다운로드",
                "기기의 음성 인식 서비스에 한국어 모델 다운로드를 요청할까요?",
                actions,
                "텍스트 사용"
              ) { stopSpeech() }
            }
          }
        }
        override fun onError(error: Int) { if(session.accepts(token)) { stopSpeech(); status.text="기기 내 한국어 지원 여부를 확인할 수 없습니다 ($error). 텍스트를 이용해 주세요." } }
      })
    } else { stopSpeech(); status.text="이 Android 버전에서는 한국어 모델 설치 상태를 확인할 수 없습니다. 텍스트를 이용해 주세요." }
  }
  private fun applySpeech(results: Bundle?) {
    results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.let {
      applyingSpeech=true
      try { transcript.setText(it) } finally { applyingSpeech=false }
    }
  }
  private fun afterScheduleSave(draft: ScheduleRecord, message: String) {
    val prefs = getSharedPreferences("push_office_ui", MODE_PRIVATE)
    val missing = Build.VERSION.SDK_INT >= 33 &&
      checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    val mayRequest = missing && (!prefs.getBoolean("askedReminderPermission",false) ||
      shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))
    val action = NotificationReadiness.afterSave(ScheduleReminders.enabled(draft),
      ReminderSettings.load(this).pushEnabled, ReminderNotifications.allowed(this), mayRequest)
    if (action == NotificationReadiness.Action.NONE || action == NotificationReadiness.Action.APP_DISABLED) {
      val suffix = if (action == NotificationReadiness.Action.APP_DISABLED) " 전체 일정 알림이 꺼져 있습니다." else ""
      Toast.makeText(this,message + suffix,Toast.LENGTH_LONG).show()
      finish()
      return
    }
    val request = action == NotificationReadiness.Action.REQUEST
    AlertDialog.Builder(this).setTitle("기기 알림이 꺼져 있어요")
      .setMessage(message + "\n기기 알림을 허용해야 일정 알림을 받을 수 있어요. 다른 앱의 알림을 읽는 권한은 필요하지 않습니다.")
      .setNegativeButton("나중에") { _, _ -> finish() }
      .setOnCancelListener { finish() }
      .setPositiveButton(if (request) "알림 권한 요청" else "알림 설정 열기") { _, _ ->
        if (request && Build.VERSION.SDK_INT >= 33) {
          prefs.edit().putBoolean("askedReminderPermission",true).apply()
          runCatching { requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REMINDER_PERMISSION) }
            .onFailure { openReminderSettings() }
        } else openReminderSettings()
      }.show()
  }

  private fun openReminderSettings() {
    val app = Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
      .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName)
    runCatching {
      if (getSystemService(android.app.NotificationManager::class.java).areNotificationsEnabled()) {
        startActivity(Intent(android.provider.Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
          .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName)
          .putExtra(android.provider.Settings.EXTRA_CHANNEL_ID, ReminderReceiver.CHANNEL))
      } else startActivity(app)
    }.recoverCatching { startActivity(app) }
      .onFailure { Toast.makeText(this,"시스템 설정에서 일정 알림을 켜 주세요.",Toast.LENGTH_LONG).show() }
    finish()
  }

  override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
    super.onRequestPermissionsResult(code,permissions,results)
    if (code == REMINDER_PERMISSION) {
      if (!runCatching { ReminderNotifications.allowed(this) }.getOrDefault(false)) {
        AlertDialog.Builder(this).setTitle("일정은 저장했어요. 기기 알림이 꺼져 있어요.")
          .setPositiveButton("알림 설정 열기") { _, _ -> openReminderSettings() }
          .setNegativeButton("나중에") { _, _ -> finish() }.setOnCancelListener { finish() }.show()
        return
      }
      finish()
      return
    }
    if(code==80 && voiceRequested) {
      voiceRequested=false
      if(results.firstOrNull()==PackageManager.PERMISSION_GRANTED) beginSpeech() else status.text="마이크 권한 없이 텍스트로 입력할 수 있습니다."
    }
  }
  private fun cancelModel() { modelJob?.cancel(); modelJob=null }
  private fun stopSpeech() {
    session.stopVoice(); voiceRequested=false
    if (::form.isInitialized) form.setRecording(false)
    val old=recognizer; recognizer=null
    old?.cancel(); old?.destroy()
  }
  /** All internal screen changes pass here; leaving the editor is as strict as leaving the activity. */
  private fun exitEditor() { session.leaveEditor(); stopSpeech(); cancelModel() }
  override fun onResume() {
    super.onResume()
    val suggestionId = intent.getStringExtra("suggestionId")
    if (!committed && suggestionId != null && NotificationSuggestionStore.get(this, suggestionId) == null) {
      finish()
      return
    }
    session.resume()
  }
  override fun onPause() { session.pause(); stopSpeech(); cancelModel(); super.onPause() }
  override fun finish() {
    InboxWidgetLaunchActivity.finished(this)
    super.finish()
  }
  override fun onDestroy() { exitEditor(); scope.cancel(); super.onDestroy() }
  private fun dp(value: Int)=(resources.displayMetrics.density*value).toInt()
  companion object { private const val REMINDER_PERMISSION = 81; private val FORMAT=DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm") }
}
