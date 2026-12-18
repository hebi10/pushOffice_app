package expo.modules.pushoffice

import android.Manifest
import android.app.KeyguardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Rect
import android.os.PowerManager
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.Button
import android.widget.ScrollView
import android.widget.TextView
import android.view.WindowManager
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate

class QuickEntryActivityUiTest {
  private val context get() = ApplicationProvider.getApplicationContext<Context>()

  @Test fun tileAndChooserUseTheSameRecognizableAppName() {
    val service = context.packageManager.getServiceInfo(ComponentName(context, ScheduleTileService::class.java), 0)
    assertEquals("Push Office", service.loadLabel(context.packageManager).toString())
    launch().use { scenario ->
      scenario.onActivity { activity ->
        assertTrue(views(activity).filterIsInstance<TextView>().any { it.text.toString() == "Push Office" })
        assertTrue(views(activity).none { it is EditText })
      }
    }
  }

  @Test fun inputChoicesHaveAccessibleTouchTargetsAndStayInsideACompactScrollableWindow() {
    launch().use { scenario ->
      scenario.onActivity { activity ->
        val density = activity.resources.displayMetrics.density
        for (description in listOf(TEXT_CHOICE, VOICE_CHOICE)) {
          val choice = views(activity).single { it.contentDescription == description }
          assertTrue(choice.isClickable)
          assertTrue(choice.isFocusable)
          assertTrue("Input choice must remain at least 48dp high", choice.height >= 48 * density)
        }
        for (text in views(activity).filterIsInstance<TextView>()) {
          val layout = text.layout
          assertNotNull("Visible text must have a measured layout", layout)
          assertTrue("Text height must grow with the font size", layout.height <= text.height - text.compoundPaddingTop - text.compoundPaddingBottom)
          for (line in 0 until layout.lineCount) {
            assertEquals("Chooser text must not be truncated", 0, layout.getEllipsisCount(line))
            assertTrue("Chooser text must fit its row", layout.getLineWidth(line) <= layout.width + 1)
          }
        }
        val scroll = views(activity).filterIsInstance<ScrollView>().single()
        assertTrue("Chooser must not expand across a tablet", scroll.width <= 400 * density)
        val viewport = Rect()
        assertTrue(scroll.getGlobalVisibleRect(viewport))
        assertEquals("Chooser must fit the window", scroll.height, viewport.height())
        scroll.scrollTo(0, scroll.getChildAt(0).height)
        assertTrue("The last action must be reachable", control(activity, VOICE_CHOICE).getGlobalVisibleRect(Rect()))
        scroll.scrollTo(0, 0)
        val close = views(activity).filterIsInstance<TextView>().single { it.contentDescription == context.getString(R.string.quick_entry_close) }
        val visible = Rect()
        assertTrue("Close must remain reachable by scrolling", close.getGlobalVisibleRect(visible))
        assertTrue("The close touch target must remain visible", visible.height() >= 48 * density)
      }
    }
  }

  @Test fun textChoiceOpensTheExistingEditorAndReturningRestoresTheChooser() {
    launch().use { scenario ->
      scenario.onActivity { activity ->
        control(activity, TEXT_CHOICE).performClick()
        assertTrue(texts(activity).contains("일정 추가"))
        assertTrue(field(activity, "일정 제목").text.isEmpty())
        control(activity, "일정 입력 닫기").performClick()
        assertTrue(views(activity).any { it.contentDescription == TEXT_CHOICE })
        assertTrue(views(activity).none { it is EditText })
      }
    }
  }

  @Test fun editorHasFixedActionsAndStepFeedback() {
    val permission = context.checkSelfPermission(Manifest.permission.RECORD_AUDIO)
    launch().use { scenario ->
      scenario.onActivity { activity -> control(activity, TEXT_CHOICE).performClick() }
      InstrumentationRegistry.getInstrumentation().waitForIdleSync()
      scenario.onActivity { activity ->
        assertEquals(WindowManager.LayoutParams.MATCH_PARENT, activity.window.attributes.width)
        assertEquals(WindowManager.LayoutParams.MATCH_PARENT, activity.window.attributes.height)
        assertEquals(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE,
          activity.window.attributes.softInputMode and WindowManager.LayoutParams.SOFT_INPUT_MASK_ADJUST)
        val labels = texts(activity)
        assertTrue(labels.contains("일정 추가"))
        val zone = ScheduleZone.fallback(ReminderSettings.load(activity).timezone, java.time.ZoneId.systemDefault())
        assertTrue(labels.contains("저장 기준 시간대 · " + zone.id))
        assertFalse(labels.any { it.contains("2 / 3") || it.contains("3 / 3") || it == "내용 확인" })
        assertTrue(control(activity, "일정 입력 닫기").getGlobalVisibleRect(Rect()))
        assertTrue(action(activity, "저장").getGlobalVisibleRect(Rect()))
        assertTrue(control(activity, "음성 입력 시작").isClickable)
        assertTrue(field(activity, "일정 제목").getGlobalVisibleRect(Rect()))
        assertEquals(permission, activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO))
      }
    }
  }

  @Test fun sizeConfigurationCallbackPreservesEditorViewsAndUnsavedText() {
    val before = count()
    val date = LocalDate.now().plusDays(7)
    launchEditor(date).use { scenario ->
      scenario.onActivity { activity ->
        val input = field(activity, "일정 제목")
        input.setText("FoldResizeQA")
        action(activity, "오후 2시").performClick()
        action(activity, "장소 · 회의 링크 · 메모 추가").performClick()
        field(activity, "메모").setText("복귀 후 이어 쓰기")
        val configuration = android.content.res.Configuration(activity.resources.configuration)
        activity.onConfigurationChanged(configuration)
        assertSame(input, field(activity, "일정 제목"))
        assertEquals("FoldResizeQA", input.text.toString())
        assertEquals(WindowManager.LayoutParams.MATCH_PARENT, activity.window.attributes.width)
      }
      scenario.recreate()
      scenario.onActivity { activity ->
        assertEquals("FoldResizeQA", field(activity, "일정 제목").text.toString())
        assertStart(activity, date, "14:00")
        val notes = field(activity, "메모")
        assertEquals("복귀 후 이어 쓰기", notes.text.toString())
        assertEquals(View.VISIBLE, (notes.parent as View).visibility)
        assertEquals(before, count())
      }
    }
  }

  @Test fun calendarPreviewIsEditableAndNeverAutoSaves() {
    val before = count()
    val date = LocalDate.now().plusDays(4)
    val source = "${date.year}년 ${date.monthValue}월 ${date.dayOfMonth}일 오후 3시에 치과 예약"
    launchEditor().use { scenario ->
      scenario.onActivity { activity ->
        val input = field(activity, "일정 제목")
        input.setText(source)
        assertEquals(source, input.text.toString())
        assertTrue(texts(activity).any { it.startsWith("자동 인식") && it.contains("15:00") })
        assertStart(activity, date, "15:00")
        assertTrue(control(activity, "종료 날짜 $date").isClickable)
        assertTrue(control(activity, "종료 시간 16:00").isClickable)
        input.setText(source.replace("3시", "4시"))
        assertStart(activity, date, "16:00")
        assertTrue(control(activity, "종료 시간 17:00").isClickable)
        assertEquals(before, count())
      }
    }
    assertEquals(before, count())
  }

  @Test fun manualDateAndTimeClearInitialWarningButDoNotAutoSave() {
    val before = count()
    val date = LocalDate.now().plusDays(7)
    launchEditor().use { scenario ->
      scenario.onActivity { activity ->
        val input = field(activity, "일정 제목")
        input.setText("$date 팀 면담")
        assertTrue(control(activity, "시작 날짜 $date").isClickable)
        assertTrue(control(activity, "시작 시간 선택 필요").isClickable)
        action(activity, "오전 10시").performClick()
        assertStart(activity, date, "10:00")
        action(activity, "오후 2시").performClick()
        input.append(" 장소 확인")
        assertStart(activity, date, "14:00")
        assertTrue(control(activity, "종료 시간 15:00").isClickable)
        val allDay = views(activity).filterIsInstance<android.widget.CompoundButton>()
          .single { it.contentDescription == "종일" }
        assertFalse(allDay.isChecked)
        allDay.performClick()
        assertTrue(allDay.isChecked)
        assertFalse(views(activity).any { it.contentDescription?.toString()?.startsWith("시작 시간 ") == true && it.isShown })
        allDay.performClick()
        assertStart(activity, date, "14:00")
        assertEquals(before, count())
      }
    }
  }

  @Test fun confirmationKeepsBackAndSaveFixedWhileDirectIsoEditingRemainsOptional() {
    val required = InstrumentationRegistry.getArguments().getString("requireEntryKeyboard") == "true"
    checkEntryActions(required, "system")
    if (required) {
      val prefs = context.getSharedPreferences("push_office_ui", Context.MODE_PRIVATE)
      val prior = prefs.getString("themeMode", null)
      try {
        prefs.edit().putString("themeMode", "dark").commit()
        checkEntryActions(true, "dark")
      } finally {
        prefs.edit().putString("themeMode", prior).commit()
      }
    }
  }

  private fun awaitKeyboard(scenario: ActivityScenario<QuickEntryActivity>, visible: Boolean) {
    val until = android.os.SystemClock.uptimeMillis() + 8000
    do {
      InstrumentationRegistry.getInstrumentation().waitForIdleSync()
      var matched = false
      scenario.onActivity { activity ->
        val hide = control(activity, "키보드 내리기")
        val footer = action(activity, "일정 저장")
        matched = hide.isShown == visible && footer.isShown != visible &&
          (if (visible) hide else footer).getGlobalVisibleRect(Rect())
      }
      if (matched) return
      android.os.SystemClock.sleep(100)
    } while (android.os.SystemClock.uptimeMillis() < until)
    fail("IME and bottom actions did not transition, expected keyboard visible=$visible")
  }

  private fun checkEntryActions(required: Boolean, theme: String) {
    val before = count()
    launchEditor().use { scenario ->
      scenario.onActivity { activity ->
        val input = field(activity, "일정 제목")
        input.setText("내일 오후 3시 고객 미팅")
        input.setSelection(input.length())
      }
      if (required) awaitKeyboard(scenario, true)
      InstrumentationRegistry.getInstrumentation().waitForIdleSync()
      scenario.onActivity { activity ->
        val scroll = views(activity).filterIsInstance<ScrollView>().single()
        val children = descendants(scroll)
        val close = control(activity, "일정 입력 닫기")
        val save = action(activity, "저장")
        val footer = action(activity, "일정 저장")
        val keyboard = control(activity, "키보드 내리기")
        assertFalse("Header and IME actions must stay outside the scrolling form",
          listOf(close, save, footer, keyboard).any { it in children })
        assertTrue("Only one bottom action bar may be visible", keyboard.isShown xor footer.isShown)
        scroll.scrollTo(0, scroll.getChildAt(0).height)
        assertTrue(close.getGlobalVisibleRect(Rect()))
        assertTrue(save.getGlobalVisibleRect(Rect()))
        assertTrue((if (keyboard.isShown) keyboard else footer).getGlobalVisibleRect(Rect()))
        scroll.scrollTo(0, 0)
        if (keyboard.isShown) recordEditor(activity, "$theme-keyboard")
        if (keyboard.isShown) {
          assertTrue(action(activity, "종일").isShown)
          assertTrue(action(activity, "오전 10시").isShown)
          assertTrue(action(activity, "오후 2시").isShown)
          assertTrue(action(activity, "반복").isShown)
          keyboard.performClick()
        }
        assertEquals(before, count())
      }
      if (required) awaitKeyboard(scenario, false)
      InstrumentationRegistry.getInstrumentation().waitForIdleSync()
      scenario.onActivity { activity ->
        if (action(activity, "일정 저장").isShown) recordEditor(activity, "$theme-details")
      }
    }
  }

  @Test fun calendarTimeOnlyInputPrefillsSelectedDayAndDoesNotSaveUntilApproved() {
    val selected = LocalDate.now().plusDays(12)
    val before = count()
    launchEditor(selected).use { scenario ->
      scenario.onActivity { activity ->
        field(activity, "일정 제목").setText("오후 3시 치과 예약")
        assertStart(activity, selected, "15:00")
        assertEquals(before, count())
      }
    }
    assertEquals(before, count())
  }

  @Test fun explicitDateInTextOverridesSelectedCalendarDay() {
    val selected = LocalDate.now().plusDays(12)
    val explicit = selected.plusDays(5)
    val before = count()
    launchEditor(selected).use { scenario ->
      scenario.onActivity { activity ->
        val source = "${explicit.year}년 ${explicit.monthValue}월 ${explicit.dayOfMonth}일 오후 2시 치과 예약"
        field(activity, "일정 제목").setText(source)
        assertStart(activity, explicit, "14:00")
        assertEquals(before, count())
      }
    }
  }

  @Test fun manualCalendarEntryPresetsOnlyDateAndNeverGuessesTime() {
    val selected = LocalDate.now().plusDays(14)
    val before = count()
    launchEditor(selected).use { scenario ->
      scenario.onActivity { activity ->
        assertFalse(views(activity).any { it.contentDescription == TEXT_CHOICE })
        field(activity, "일정 제목").setText("선택한 날의 약속")
        assertTrue(control(activity, "시작 날짜 $selected").isClickable)
        assertTrue(control(activity, "시작 시간 선택 필요").isClickable)
        action(activity, "저장").performClick()
        assertEquals(before, count())
      }
      chooseTime(scenario, 14, 30)
      scenario.onActivity { activity ->
        assertStart(activity, selected, "14:30")
        assertTrue(control(activity, "종료 시간 15:30").isClickable)
        assertEquals(before, count())
      }
    }
    assertEquals(before, count())
  }

  @Test fun optionalEndTimeAndFiveRecurrencesRequireUserSaveAndRejectInvalidRange() {
    val before = count()
    val date = LocalDate.now().plusDays(8)
    launchEditor().use { scenario ->
      scenario.onActivity { activity ->
        field(activity, "일정 제목").setText("$date 15:00 회의")
        assertStart(activity, date, "15:00")
        val repeat = control(activity, "반복 설정") as android.widget.Spinner
        assertEquals(5, repeat.adapter.count)
        repeat.setSelection(1)
        assertEquals("매일", repeat.selectedItem.toString())
        control(activity, "종료 시간 16:00").performClick()
      }
      chooseTime(scenario, 14, 0)
      scenario.onActivity { activity ->
        assertTrue(control(activity, "종료 시간 14:00").isClickable)
        action(activity, "저장").performClick()
        assertTrue(texts(activity).any { it.contains("종료 시간은 시작 시간 이후") })
        assertEquals(before, count())
        val repeat = control(activity, "반복 설정") as android.widget.Spinner
        repeat.setSelection(2)
        assertEquals("매주", repeat.selectedItem.toString())
      }
    }
    assertEquals(before, count())
  }

  @Test fun optionalExtrasAreEditableAndOnlySaveAfterValidUserConfirmation() {
    val title = "ExtrasQA-" + java.util.UUID.randomUUID().toString().take(8)
    val date = LocalDate.now().plusDays(9)
    val baseline = count()
    var savedId: String? = null
    try {
      ActivityScenario.launch<QuickEntryActivity>(
        Intent(context, QuickEntryActivity::class.java).putExtra("entryMode", "text")
      ).use { scenario ->
        scenario.onActivity { activity ->
          val input = field(activity, "일정 제목")
          input.setText("${date.year}년 ${date.monthValue}월 ${date.dayOfMonth}일 오후 3시 $title")
          assertStart(activity, date, "15:00")

          val fields = views(activity).filterIsInstance<EditText>()
          val category = views(activity).filterIsInstance<android.widget.Spinner>()
            .single { it.contentDescription == "일정 카테고리 선택" }
          assertEquals("미분류", category.selectedItem.toString())
          category.setSelection(ScheduleCategory.options.indexOfFirst { it.first == "work" })
          assertEquals("업무", category.selectedItem.toString())
          views(activity).filterIsInstance<Button>().single {
            it.contentDescription?.toString()?.startsWith("알림 시점 설정 · ") == true
          }.performClick()
          val advance = views(activity).filterIsInstance<android.widget.CheckBox>()
            .single { it.contentDescription == "알림 30분 전" }
          advance.performClick()
          assertTrue(advance.isChecked)
          val location = fields.single { it.contentDescription == "장소" }
          val meeting = fields.single { it.contentDescription == "회의 링크 (HTTPS)" }
          val notes = fields.single { it.contentDescription == "메모" }
          assertEquals(View.GONE, (location.parent as View).visibility)
          action(activity, "장소 · 회의 링크 · 메모 추가").performClick()
          assertEquals(View.VISIBLE, (location.parent as View).visibility)
          location.setText("회의실 A")
          meeting.setText("javascript:alert(1)")
          notes.setText("준비물\n노트북")
          val save = action(activity, "저장")
          assertEquals(baseline, count())
          save.performClick()
          assertTrue(texts(activity).any { it.contains("회의 링크는 계정 정보") })
          assertEquals(baseline, count())
          meeting.setText("https://meet.example.org/room")
        }
        InstrumentationRegistry.getInstrumentation().waitForIdleSync()
        scenario.onActivity { activity ->
          val footer = action(activity, "일정 저장")
          (if (footer.isShown) footer else action(activity, "저장")).performClick()
        }
      }
      val saved = ScheduleStore(context).use { store -> store.all().single { it.title == title } }
      savedId = saved.id
      assertEquals(saved.startAt + 3_600_000L, requireNotNull(saved.endAt))
      assertEquals("work", saved.category)
      assertEquals(listOf(0, 30), saved.reminderOffsets)
      assertEquals("회의실 A", saved.location)
      assertEquals("https://meet.example.org/room", saved.meetingUrl)
      assertEquals("준비물\n노트북", saved.notes)
      assertEquals("none", saved.repeatType)
    } finally {
      savedId?.let { id -> ScheduleStore(context).use { it.delete(id) } }
    }
  }

  @Test fun voiceChoiceOnlyOpensTheEditorAndWaitsForAnExplicitRecordingStart() {
    val permission = context.checkSelfPermission(Manifest.permission.RECORD_AUDIO)
    launch().use { scenario ->
      scenario.onActivity { activity ->
        views(activity).single { it.contentDescription == VOICE_CHOICE }.performClick()
        assertTrue(control(activity, "음성 입력 시작").isClickable)
        assertTrue(views(activity).any { it is EditText })
        assertTrue(texts(activity).contains("음성 입력 시작을 누르면 기기 내 한국어 인식을 확인합니다."))
        assertFalse(texts(activity).any { it.contains("듣고 있습니다") || it.contains("마이크 권한을 허용") })
      }
      val instrumentation = InstrumentationRegistry.getInstrumentation()
      instrumentation.waitForIdleSync()
      val automation = instrumentation.uiAutomation
      automation.waitForIdle(100, 5_000)
      assertTrue("Voice UI check requires an interactive test device", context.getSystemService(PowerManager::class.java).isInteractive)
      assertFalse("Voice UI check requires an unlocked test device", context.getSystemService(KeyguardManager::class.java).isKeyguardLocked)
      val activeRoot = automation.rootInActiveWindow
        ?: throw AssertionError("Active window must be observable after choosing voice")
      try {
        val activePackage = activeRoot.packageName?.toString().orEmpty()
        assertTrue("Active window must identify its package", activePackage.isNotBlank())
        Log.i("QuickEntryActivityUiTest", "Voice choice active window package=$activePackage")
        assertFalse("Choosing voice must not open a microphone permission dialog; active=$activePackage",
          activePackage.endsWith(".permissioncontroller") || activePackage.endsWith(".packageinstaller"))
        val inputMethodPackages = context.getSystemService(InputMethodManager::class.java).enabledInputMethodList.map { it.packageName }
        assertTrue("Voice editor or its keyboard must be the active window; active=$activePackage",
          activePackage == context.packageName || activePackage in inputMethodPackages)
      } finally {
        activeRoot.recycle()
      }
      scenario.onActivity { activity ->
        Log.i("QuickEntryActivityUiTest", "Voice editor hasWindowFocus=${activity.hasWindowFocus()}")
        assertTrue(views(activity).any { it is EditText })
        assertTrue(texts(activity).contains("음성 입력 시작을 누르면 기기 내 한국어 인식을 확인합니다."))
        assertFalse(texts(activity).any { it.contains("듣고 있습니다") || it.contains("마이크 권한을 허용") })
        assertEquals(permission, activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO))
      }
    }
  }

  @Test fun closeDismissesTheChooserWithoutOpeningAnEditor() {
    launch().use { scenario ->
      scenario.onActivity { activity ->
        views(activity).filterIsInstance<TextView>().single { it.contentDescription == context.getString(R.string.quick_entry_close) }.performClick()
        assertTrue(activity.isFinishing)
      }
    }
  }

  private fun launchEditor(date: LocalDate? = null): ActivityScenario<QuickEntryActivity> {
    val intent = Intent(context, QuickEntryActivity::class.java)
    if (date == null) intent.putExtra("entryMode", "text")
    else intent.putExtra(CalendarQuickEntryDate.EXTRA_DATE, date.toString())
    return ActivityScenario.launch(intent)
  }

  private fun count() = ScheduleStore(context).use { it.all().size }

  // Capture only this synthetic draft's own window. Do not capture other apps or the IME.
  private fun recordEditor(activity: QuickEntryActivity, mode: String) {
    val dir = InstrumentationRegistry.getArguments().getString("additionalTestOutputDir") ?: return
    val output = java.io.File(dir)
    if (!output.isDirectory || !output.canWrite()) return
    val view = activity.window.decorView
    val bitmap = android.graphics.Bitmap.createBitmap(view.width, view.height, android.graphics.Bitmap.Config.ARGB_8888)
    try {
      view.draw(android.graphics.Canvas(bitmap))
      java.io.File(output, "quick-entry-$mode.png").outputStream().use {
        check(bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it))
      }
    } finally {
      bitmap.recycle()
    }
  }

  private fun field(activity: QuickEntryActivity, label: String) =
    views(activity).filterIsInstance<EditText>().single { it.contentDescription == label }

  private fun action(activity: QuickEntryActivity, label: String) =
    views(activity).filterIsInstance<TextView>().single { it.isClickable && it.text.toString() == label }

  private fun control(activity: QuickEntryActivity, label: String) =
    views(activity).single { it.contentDescription == label }

  private fun assertStart(activity: QuickEntryActivity, date: LocalDate, time: String) {
    assertTrue(control(activity, "시작 날짜 $date").isClickable)
    assertTrue(control(activity, "시작 시간 $time").isClickable)
  }

  // Drive the actual platform dialog, including its confirmation action.
  private fun chooseTime(scenario: ActivityScenario<QuickEntryActivity>, hour: Int, minute: Int) {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    instrumentation.waitForIdleSync()
    scenario.onActivity {
      check(android.os.Build.VERSION.SDK_INT >= 29)
      val dialog = android.view.inspector.WindowInspector.getGlobalWindowViews().single { root ->
        descendants(root).any { child -> child is android.widget.TimePicker }
      }
      val picker = descendants(dialog).filterIsInstance<android.widget.TimePicker>().single()
      picker.hour = hour
      picker.minute = minute
      requireNotNull(dialog.findViewById<Button>(android.R.id.button1)).performClick()
    }
    instrumentation.waitForIdleSync()
  }

  private fun launch(): ActivityScenario<QuickEntryActivity> =
    ActivityScenario.launch(Intent(context, QuickEntryActivity::class.java))

  private fun views(activity: QuickEntryActivity) = descendants(activity.findViewById(android.R.id.content))
  private fun texts(activity: QuickEntryActivity) = views(activity).filterIsInstance<TextView>().map { it.text.toString() }
  private fun descendants(view: View): List<View> = listOf(view) +
    if (view is ViewGroup) (0 until view.childCount).flatMap { descendants(view.getChildAt(it)) } else emptyList()

  companion object {
    private const val TEXT_CHOICE = "텍스트로 일정 입력"
    private const val VOICE_CHOICE = "음성 입력 화면 열기. 녹음은 시작 버튼을 눌러야 시작됩니다."
  }
}
