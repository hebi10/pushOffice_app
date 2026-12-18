package expo.modules.pushoffice

import android.app.AlertDialog
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.InsetDrawable
import android.text.Editable
import android.text.InputFilter
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.*
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.time.*
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Saved only with this activity. No draft is written to the calendar until explicit confirmation. */
internal class EntryState(val draft: QuickEntryDraft, val zoneId: String) : java.io.Serializable {
  var input = ""
  var source: String? = null
  var guidance = ""
  var category: String? = null
  var location = ""
  var meeting = ""
  var notes = ""
  var expanded = false
  var remindersOpen = false
  var offsets = ScheduleReminders.defaults.toMutableSet()
  var notify = true
  var originalId: String? = null
  var originalRevision: Long? = null
  var chooseDate = false
  var fromChooser = false
  var dirty = false
}

internal class QuickEntryForm(
  private val host: QuickEntryActivity,
  val state: EntryState,
  private val onExit: () -> Unit,
  private val onSave: () -> Unit,
  private val onVoice: () -> Unit,
  private val onInput: () -> Unit
) {
  private val draft = state.draft
  val zone = ZoneId.of(state.zoneId)
  private val textColor = host.foregroundColor
  private val muted = host.secondary
  private val bg = if (host.isDark) 0xff121416.toInt() else 0xfff5f6f8.toInt()
  private val line = if (host.isDark) 0xff383e44.toInt() else 0xffd8dde3.toInt()
  private val dateFormat = DateTimeFormatter.ofPattern("M월 d일 (E)", Locale.KOREAN)
  private val timeFormat = DateTimeFormatter.ofPattern("a h:mm", Locale.KOREAN)
  private val isoClock = DateTimeFormatter.ofPattern("HH:mm")
  private val repeats = listOf("none", "daily", "weekly", "monthly", "yearly")
  private val repeatLabels = listOf("반복 없음", "매일", "매주", "매월", "매년")
  private val categories = ScheduleCategory.options
  private fun dp(n: Int) = (host.resources.displayMetrics.density * n + .5f).toInt()
  private fun View.show(visible: Boolean) { visibility = if (visible) View.VISIBLE else View.GONE }
  private fun column() = LinearLayout(host).apply { orientation = LinearLayout.VERTICAL }
  private fun row() = LinearLayout(host).apply { gravity = Gravity.CENTER_VERTICAL }
  private fun fill() = LinearLayout.LayoutParams(0, -2, 1f)
  private fun wrap() = LinearLayout.LayoutParams(-2, -2)
  private fun block(gap: Int = 0) = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(gap) }
  private fun shape(color: Int, radius: Int, outline: Boolean = false) = GradientDrawable().apply {
    setColor(color)
    cornerRadius = dp(radius).toFloat()
    if (outline) setStroke(dp(1), line)
  }
  private fun card() = column().apply {
    background = shape(host.surface, 12, true)
    setPadding(dp(12), dp(4), dp(12), dp(4))
  }
  private fun label(value: String, size: Float = 15f, strong: Boolean = false) = TextView(host).apply {
    text = value
    textSize = size
    setTextColor(if (strong) textColor else muted)
    if (strong) setTypeface(null, Typeface.BOLD)
  }
  private fun action(value: String, primary: Boolean = false, click: () -> Unit) = Button(host).apply {
    text = value
    isAllCaps = false
    stateListAnimator = null
    textSize = if (primary) 16f else 14f
    minWidth = 0
    minimumWidth = dp(48)
    minHeight = dp(48)
    minimumHeight = dp(48)
    setPadding(dp(8), dp(6), dp(8), dp(6))
    setTextColor(if (primary) host.onPrimary else textColor)
    if (primary) setTypeface(null, Typeface.BOLD)
    background = shape(if (primary) host.actionColor else host.surface, 9, !primary)
    val attrs = host.obtainStyledAttributes(intArrayOf(android.R.attr.selectableItemBackground))
    foreground = attrs.getDrawable(0)
    attrs.recycle()
    setOnClickListener { click() }
  }
  private fun icon(resource: Int, description: String, click: () -> Unit) = ImageButton(host).apply {
    contentDescription = description
    setImageResource(resource)
    setColorFilter(muted)
    scaleType = ImageView.ScaleType.FIT_CENTER
    setPadding(dp(12), dp(12), dp(12), dp(12))
    background = null
    setOnClickListener { click() }
  }
  private fun square() = LinearLayout.LayoutParams(dp(48), dp(48))
  private fun input(name: String, value: String, lines: Int, change: (String) -> Unit) = EditText(host).apply {
    contentDescription = name
    hint = name
    setText(value)
    setTextColor(textColor)
    setHintTextColor(muted)
    textSize = 16f
    minimumHeight = dp(48)
    setSingleLine(lines == 1)
    maxLines = lines
    imeOptions = imeOptions or EditorInfo.IME_FLAG_NO_EXTRACT_UI
    isSaveEnabled = false
    setPadding(dp(6), dp(8), dp(6), dp(8))
    background = null
    addTextChangedListener(object : TextWatcher {
      override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
      override fun afterTextChanged(s: Editable?) {}
      override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
        state.dirty = true
        this@QuickEntryForm.error.show(false)
        change(s?.toString().orEmpty())
      }
    })
  }

  private val frame = column().apply { setBackgroundColor(bg) }
  private val scroll = ScrollView(host)
  private val body = column().apply { setPadding(dp(16), dp(10), dp(16), dp(16)) }
  private val header = row().apply { setBackgroundColor(host.surface) }
  private val quickBar = row().apply { setBackgroundColor(host.surface) }
  private val footer = column().apply { setPadding(dp(16), dp(8), dp(16), dp(10)) }
  private val zoneLabel = label("저장 기준 시간대 · " + zone.id, 12f)
  private val error = label("", 14f).apply {
    setTextColor(host.dangerColor)
    accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_ASSERTIVE
    setPadding(dp(16), dp(4), dp(16), dp(4))
    show(false)
  }
  val status = label("", 13f).apply {
    accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
    show(false)
    addTextChangedListener(object : TextWatcher {
      override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
      override fun afterTextChanged(s: Editable?) { show(!s.isNullOrBlank()) }
      override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
    })
  }
  val transcript = input("일정 제목", state.input, 3) {
    state.input = it
    onInput()
    draft.input(it, ZonedDateTime.now(zone))
    update()
  }.apply {
    hint = "제목 또는 일정 문장"
    textSize = 21f
    setTypeface(null, Typeface.BOLD)
    filters = arrayOf(InputFilter.LengthFilter(4096))
    setSelection(length())
  }
  private val mic = icon(android.R.drawable.ic_btn_speak_now, "음성 입력 시작", onVoice)
  private val recognition = label("", 14f).apply {
    background = shape(host.fieldBackground, 7)
    setPadding(dp(10), dp(6), dp(10), dp(6))
    accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
  }
  private val allDay = Switch(host).apply {
    contentDescription = "종일"
    minimumHeight = dp(48)
    minimumWidth = dp(56)
  }
  private val dates = card()
  private val dayRow = row()
  private val startLabel = label("시작", 15f, true)
  private val startDate = action("") { pickDate(false) }
  private val startTime = action("") { pickTime(false) }
  private val endDate = action("") { pickDate(true) }
  private val endTime = action("") { pickTime(true) }
  private val endRow = row()
  private val options = card()
  private val extras = card()
  private val extraFields = column()
  private val reminderChoices = column()
  private val reminderSummary = action("") {
    state.remindersOpen = !state.remindersOpen
    reminderChoices.show(state.remindersOpen)
  }.apply { background = null; gravity = Gravity.END or Gravity.CENTER_VERTICAL }
  private val shortAlert = action("") {
    state.remindersOpen = true
    reminderChoices.show(true)
    hideKeyboard()
    options.post { scroll.smoothScrollTo(0, options.top) }
  }
  private val quickDay = action("종일") { allDay.toggle() }
  private val repeatChoice = spinner("반복 설정", repeatLabels, repeats.indexOf(draft.repeatType))
  private val categoryChoice = spinner("일정 카테고리 선택", categories.map { it.second },
    categories.indexOfFirst { it.first == state.category })
  private var imeVisible = false
  private var compact = false
  private fun changed() { state.dirty = true; error.show(false); update() }

  init {
    buildHeader()
    val title = row()
    title.addView(transcript, fill())
    title.addView(mic, square())
    body.addView(title)
    body.addView(recognition, wrap().apply { bottomMargin = dp(4) })
    body.addView(status, block(2))
    if (state.guidance.isNotBlank()) body.addView(label(state.guidance, 13f), block(4))
    buildTimes()
    buildOptions()
    buildExtras()
    body.addView(zoneLabel, block(10))
    scroll.addView(body)
    val content = FrameLayout(host)
    content.addView(scroll, FrameLayout.LayoutParams(-1, -1, Gravity.CENTER_HORIZONTAL))
    content.addOnLayoutChangeListener { _, left, _, right, _, _, _, _, _ ->
      val width = (right - left).coerceAtMost(dp(640))
      if (width > 0 && scroll.layoutParams.width != width) {
        scroll.layoutParams = FrameLayout.LayoutParams(width, -1, Gravity.CENTER_HORIZONTAL)
      }
    }
    frame.addView(header, block())
    frame.addView(content, LinearLayout.LayoutParams(-1, 0, 1f))
    frame.addView(error)
    buildToolbar()
    frame.addView(quickBar, block())
    val save = action("일정 저장", true, onSave)
    footer.addView(save, block())
    frame.addView(footer, block())
    quickBar.show(false)
    transcript.setOnFocusChangeListener { _, _ -> layoutForKeyboard(imeVisible) }
    ViewCompat.setOnApplyWindowInsetsListener(frame) { view, insets ->
      val system = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
      view.setPadding(system.left, system.top, system.right, maxOf(system.bottom, keyboard.bottom))
      layoutForKeyboard(insets.isVisible(WindowInsetsCompat.Type.ime()))
      insets
    }
    layoutForKeyboard(false)
    update()
  }

  fun install(focus: Boolean) {
    host.setContentView(frame)
    ViewCompat.requestApplyInsets(frame)
    if (focus) {
      transcript.requestFocus()
      androidx.core.view.WindowCompat.getInsetsController(host.window, transcript)
        .show(WindowInsetsCompat.Type.ime())
    }
  }

  private fun buildHeader() {
    header.setPadding(dp(6), dp(5), dp(10), dp(5))
    header.addView(icon(android.R.drawable.ic_menu_close_clear_cancel, "일정 입력 닫기", onExit),
      LinearLayout.LayoutParams(dp(72), dp(48)))
    header.addView(label(if (state.originalId == null) "일정 추가" else "일정 변경", 18f, true)
      .apply { gravity = Gravity.CENTER }, fill())
    header.addView(action("저장", true, onSave).apply {
      background = shape(host.actionColor, 24)
    }, LinearLayout.LayoutParams(dp(72), -2))
  }

  private fun buildTimes() {
    dayRow.addView(label("종일", 15f, true), fill())
    dayRow.addView(allDay)
    allDay.setOnCheckedChangeListener { _, enabled ->
      if (enabled != draft.allDay) { draft.setAllDay(enabled); changed() }
    }
    dates.addView(dayRow)
    fun addRow(container: LinearLayout, name: TextView, date: Button, time: Button) {
      container.addView(name, wrap().apply { marginEnd = dp(6) })
      container.addView(date, fill().apply { weight = 1.22f })
      container.addView(time, fill().apply { marginStart = dp(6) })
      dates.addView(container, block(5))
    }
    val startRow = row()
    addRow(startRow, startLabel, startDate, startTime)
    addRow(endRow, label("종료", 15f, true), endDate, endTime)
    body.addView(dates, block(8))
    startRow.addView(shortAlert, fill().apply { marginStart = dp(6); weight = 0.94f })
  }

  private fun spinner(name: String, items: List<String>, index: Int) = Spinner(host).apply {
    contentDescription = name
    minimumHeight = dp(48)
    adapter = object : ArrayAdapter<String>(host, android.R.layout.simple_spinner_item, items) {
      override fun getView(position: Int, convertView: View?, parent: ViewGroup) =
        label(items[position]).apply { gravity = Gravity.END or Gravity.CENTER_VERTICAL; minimumHeight = dp(48) }
      override fun getDropDownView(position: Int, convertView: View?, parent: ViewGroup) =
        label(items[position]).apply {
          setTextColor(textColor)
          setBackgroundColor(host.surface)
          setPadding(dp(16), dp(10), dp(16), dp(10))
          minimumHeight = dp(48)
        }
    }
    setSelection(index.coerceIn(items.indices))
  }

  private fun Spinner.selection(change: (Int) -> Unit) {
    onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
      override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
        if (position == selectedItemPosition) change(position)
      }
      override fun onNothingSelected(parent: AdapterView<*>?) = Unit
    }
  }

  private fun buildOptions() {
    fun option(title: String, control: View) {
      val line = row()
      line.addView(label(title, 15f, true), wrap().apply { marginEnd = dp(10) })
      line.addView(control, fill())
      line.setOnClickListener { control.performClick() }
      options.addView(line)
    }
    categoryChoice.selection { position ->
      val key = categories[position].first
      if (key != state.category) { state.category = key; changed() }
    }
    repeatChoice.selection { position ->
      if (repeats[position] != draft.repeatType) { draft.pickRepeat(repeats[position]); changed() }
    }
    option("카테고리", categoryChoice)
    option("반복", repeatChoice)
    option("알림", reminderSummary)
    reminderChoices.addView(label("시작 기준 1~4개 선택 · 지난 시점은 예약되지 않아요.", 13f))
    for (offset in ScheduleReminders.options) {
      reminderChoices.addView(CheckBox(host).apply {
        text = ScheduleReminders.label(offset)
        contentDescription = "알림 " + ScheduleReminders.label(offset)
        minimumHeight = dp(48)
        setTextColor(textColor)
        isChecked = offset in state.offsets
        setOnClickListener {
          val selected = state.offsets
          when {
            offset in selected && selected.size > 1 -> selected.remove(offset)
            offset !in selected && selected.size < ScheduleReminders.MAX_COUNT -> selected.add(offset)
            else -> Toast.makeText(host, "알림 시점을 1~4개 선택해 주세요.", Toast.LENGTH_SHORT).show()
          }
          isChecked = offset in selected
          changed()
        }
      })
    }
    options.addView(reminderChoices)
    reminderChoices.show(state.remindersOpen)
    body.addView(options, block(10))
  }

  private fun buildExtras() {
    state.expanded = state.expanded || listOf(state.location, state.meeting, state.notes).any { it.isNotEmpty() }
    val expand = action("장소 · 회의 링크 · 메모 추가") {
      state.expanded = !state.expanded
      extraFields.show(state.expanded)
      update()
      if (state.expanded) extras.post { scroll.smoothScrollTo(0, extras.top) }
    }.apply { background = null; gravity = Gravity.START or Gravity.CENTER_VERTICAL }
    extras.addView(expand)
    extraFields.addView(input("장소", state.location, 1) { state.location = it })
    extraFields.addView(input("회의 링크 (HTTPS)", state.meeting, 1) { state.meeting = it })
    extraFields.addView(input("메모", state.notes, 4) { state.notes = it })
    extraFields.show(state.expanded)
    extras.addView(extraFields)
    body.addView(extras, block(10))
  }

  private fun buildToolbar() {
    val rail = row()
    val viewport = HorizontalScrollView(host).apply { isHorizontalScrollBarEnabled = false }
    viewport.addView(rail)
    quickBar.addView(viewport, fill())
    quickBar.addView(icon(android.R.drawable.arrow_down_float, "키보드 내리기") { hideKeyboard() }, square())
    fun tool(button: Button) {
      button.background = InsetDrawable(shape(host.surface, 8, true), dp(3), dp(6), dp(3), dp(6))
      button.setPadding(dp(10), dp(5), dp(10), dp(5))
      rail.addView(button, wrap())
    }
    tool(quickDay)
    tool(action("오전 10시") { chooseTime(LocalTime.of(10, 0)) })
    tool(action("오후 2시") { chooseTime(LocalTime.of(14, 0)) })
    tool(action("반복") {
      AlertDialog.Builder(host).setTitle("반복").setItems(repeatLabels.toTypedArray()) { _, index ->
        draft.pickRepeat(repeats[index]); changed()
      }.show()
    })
  }

  private fun layoutForKeyboard(ime: Boolean) {
    imeVisible = ime
    compact = ime && transcript.hasFocus()
    quickBar.show(ime)
    footer.show(!ime)
    dayRow.show(!compact)
    endRow.show(!compact)
    startLabel.show(!compact)
    options.show(!compact)
    extras.show(!compact)
    zoneLabel.show(!compact)
    shortAlert.show(compact)
    if (compact) scroll.scrollTo(0, 0)
  }

  fun hideKeyboard() {
    host.getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(frame.windowToken, 0)
  }

  fun setRecording(active: Boolean) {
    mic.contentDescription = if (active) "음성 입력 중지" else "음성 입력 시작"
    mic.setColorFilter(if (active) host.dangerColor else muted)
  }

  fun pickDate(end: Boolean) {
    val date = if (end) draft.endDate else draft.date
    DatePickerDialog(host, { _, y, m, d ->
      val chosen = LocalDate.of(y, m + 1, d)
      if (end) draft.pickEndDate(chosen) else {
        state.chooseDate = false
        draft.pickDate(chosen)
      }
      changed()
    }, date.year, date.monthValue - 1, date.dayOfMonth).show()
  }

  private fun chooseTime(time: LocalTime) {
    if (draft.allDay) draft.setAllDay(false)
    draft.pickTime(time)
    changed()
  }

  fun pickTime(end: Boolean) {
    val initial = (if (end) draft.endTime else draft.time) ?: LocalTime.of(9, 0)
    TimePickerDialog(host, { _, h, m ->
      val selected = LocalTime.of(h, m)
      if (end) { draft.pickEndTime(selected); changed() } else chooseTime(selected)
    }, initial.hour, initial.minute, false).show()
  }

  fun report(message: String) {
    error.text = message
    error.show(true)
  }

  fun syncCategory() {
    state.category = categories[categoryChoice.selectedItemPosition].first
    val repeat = repeats[repeatChoice.selectedItemPosition]
    if (repeat != draft.repeatType) draft.pickRepeat(repeat)
  }

  fun startedAllDay() = draft.allDay && draft.repeatType == "none" && draft.date == LocalDate.now(zone)

  private fun update() {
    val clock = draft.time
    val startText = draft.date.format(dateFormat)
    startDate.text = if (state.chooseDate) "날짜 선택 필요" else startText
    startDate.contentDescription = if (state.chooseDate) "시작 날짜 선택 필요" else "시작 날짜 " + draft.date
    endDate.text = draft.endDate.format(dateFormat)
    endDate.contentDescription = "종료 날짜 " + draft.endDate
    startTime.show(!draft.allDay)
    endTime.show(!draft.allDay)
    startTime.text = clock?.format(timeFormat) ?: "시간 선택 필요"
    startTime.contentDescription = "시작 시간 " + (clock?.format(isoClock) ?: "선택 필요")
    startTime.setTextColor(if (clock == null) host.actionColor else textColor)
    startTime.background = shape(if (clock == null) host.fieldBackground else host.surface, 9, true)
    endTime.text = draft.endTime?.format(timeFormat) ?: "종료 미지정"
    endTime.contentDescription = "종료 시간 " + (draft.endTime?.format(isoClock) ?: "미지정")
    allDay.isChecked = draft.allDay
    quickDay.isSelected = draft.allDay
    quickDay.setTypeface(null, if (draft.allDay) Typeface.BOLD else Typeface.NORMAL)
    quickDay.contentDescription = if (draft.allDay) "종일 해제" else "종일 설정"
    recognition.text = when {
      draft.shiftMinutes != null -> "저장 시 변경할 일정을 선택해 주세요."
      draft.error != null -> draft.error
      draft.recognized -> "자동 인식 · " + startText + " " +
        (if (draft.allDay) "종일" else clock?.format(isoClock) ?: "시간 선택 필요")
      else -> ""
    }
    recognition.show(recognition.text.isNotEmpty())
    val labels = state.offsets.sorted().joinToString(", ") { ScheduleReminders.label(it) }
    val summary = when {
      !state.notify -> "알림 끔"
      startedAllDay() -> "시작 시각 지남 · 알림 없음"
      else -> labels
    }
    reminderSummary.text = summary + if (state.remindersOpen) "  ⌃" else "  ›"
    reminderSummary.contentDescription = "알림 시점 설정 · " + summary
    shortAlert.text = when {
      !state.notify || startedAllDay() -> "알림 끔"
      state.offsets.size == 1 -> labels
      else -> "알림 " + state.offsets.size + "개"
    }
    shortAlert.contentDescription = "알림 변경 · " + summary
    (extras.getChildAt(0) as Button).setCompoundDrawablesWithIntrinsicBounds(0, 0,
      if (state.expanded) android.R.drawable.arrow_up_float else android.R.drawable.arrow_down_float, 0)
    val repeatIndex = repeats.indexOf(draft.repeatType)
    if (repeatIndex >= 0 && repeatChoice.selectedItemPosition != repeatIndex) repeatChoice.setSelection(repeatIndex)
    (extras.getChildAt(0) as Button).text = if (state.expanded) "장소 · 회의 링크 · 메모 접기" else "장소 · 회의 링크 · 메모 추가"
  }
}
