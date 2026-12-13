package expo.modules.pushoffice

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.res.Configuration
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.speech.*
import android.text.Editable
import android.text.TextWatcher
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
  private var confirmationFooter: LinearLayout?=null
  private lateinit var transcript: EditText
  private lateinit var status: TextView
  private var recognizer: SpeechRecognizer?=null
  private var voiceRequested=false
  private val session=CaptureSession()
  private var applyingSpeech=false
  private var modelJob: Job?=null
  private var chooserVisible = false
  private var fullHeightEntry = false
  private val calendarDate: LocalDate? by lazy {
    runCatching { CalendarQuickEntryDate.parse(intent.getStringExtra(CalendarQuickEntryDate.EXTRA_DATE)) }.getOrNull()
  }
  private val isDark: Boolean get() = when(
    getSharedPreferences("push_office_ui", MODE_PRIVATE).getString("themeMode","system")
  ) {
    "dark" -> true
    "light" -> false
    else -> (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
  }
  private val actionColor: Int get() = if(isDark) Color.rgb(231,233,236) else Color.rgb(35,38,43)
  private val onPrimary: Int get() = if(isDark) Color.rgb(17,19,21) else Color.WHITE
  private val surface: Int get() = if(isDark) Color.rgb(28,31,34) else Color.WHITE
  private val foregroundColor: Int get() = if(isDark) Color.rgb(245,246,247) else Color.rgb(28,30,33)
  private val secondary: Int get() = if(isDark) Color.rgb(177,182,189) else Color.rgb(93,98,105)
  private val fieldBackground: Int get() = if(isDark) Color.rgb(41,45,49) else Color.rgb(236,238,241)
  private val inputBorder: Int get() = if(isDark) Color.rgb(119,127,136) else Color.rgb(129,136,145)
  private val dangerColor: Int get() = if(isDark) Color.rgb(255,120,120) else Color.rgb(180,35,24)
  private val zone get()=ScheduleZone.fallback(ReminderSettings.load(this).timezone,ZoneId.systemDefault())
  private fun eventZone(record: ScheduleRecord)=record.anchorZone?.let(ZoneId::of) ?: zone
  override fun onCreate(state: Bundle?) {
    when(getSharedPreferences("push_office_ui",MODE_PRIVATE).getString("themeMode","system")) {
      "dark" -> setTheme(R.style.PushOfficeDialogDark)
      "light" -> setTheme(R.style.PushOfficeDialogLight)
    }
    super.onCreate(state)
    window.setBackgroundDrawableResource(android.R.color.transparent)
    window.setLayout(boundedEntryWidth(), WindowManager.LayoutParams.WRAP_CONTENT)
    when(intent.getStringExtra("entryMode")) {
      "text" -> editor(false)
      "sharedText" -> {
        val shared = SharedScheduleText.accept(Intent.ACTION_SEND, "text/plain", intent.getStringExtra(SharedScheduleText.EXTRA))
        if (shared == null) chooser() else {
          editor(false)
          transcript.setText(shared)
          status.text = "공유한 텍스트를 확인하고 내용을 수정한 뒤 직접 저장해 주세요."
        }
      }
      "voice" -> editor(true)
      "notificationSuggestion" -> {
        val suggestion = intent.getStringExtra("suggestionId")?.let { NotificationSuggestionStore.get(this, it) }
        if (suggestion == null) chooser()
        else {
          val date = suggestion.startAt?.let { Instant.ofEpochMilli(it).atZone(zone) }
          val guidance = if (suggestion.triage == "needs_confirmation")
            "날짜·시간이 확정되지 않은 알림입니다. 날짜와 시각을 직접 선택한 뒤 확인해 주세요."
            else "분석 결과를 수정하거나 확인한 뒤 직접 저장해 주세요."
          form(suggestion.title, date, "none", suggestion.excerpt, null,
            "알림 출처: ${suggestion.sourceApp}\n내용: ${suggestion.excerpt}\n${guidance}")
        }
      }
      else -> chooser()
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
    // The existing views and unsaved input survive window resizing/folding.
    window.setGravity(if (chooserVisible) Gravity.BOTTOM else Gravity.CENTER)
    window.setLayout(
      boundedEntryWidth(full = chooserVisible),
      if (fullHeightEntry) WindowManager.LayoutParams.MATCH_PARENT else WindowManager.LayoutParams.WRAP_CONTENT
    )
    if (::root.isInitialized) root.requestLayout()
  }
  private fun page(title: String, subtitle: String) {
    chooserVisible = false
    exitEditor()
    confirmationFooter=null
    window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    root=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL; setPadding(dp(18),dp(14),dp(18),dp(16)); background=GradientDrawable().apply { setColor(surface); cornerRadius=dp(10).toFloat() } }
    val confirmationPage=title=="일정 확인 및 저장" || title=="변경 내용 확인" || title=="일정 입력"
    fullHeightEntry = confirmationPage
    val scroll=object: ScrollView(this) {
      override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val viewport = availableViewport().second
        val limit=QuickEntryViewport.scrollHeight(viewport, dp(if(confirmationPage) 200 else 80), dp(48))
        val height=if(MeasureSpec.getMode(heightMeasureSpec)==MeasureSpec.UNSPECIFIED) limit
          else MeasureSpec.getSize(heightMeasureSpec).coerceAtMost(limit)
        super.onMeasure(widthMeasureSpec,MeasureSpec.makeMeasureSpec(height,MeasureSpec.AT_MOST))
      }
    }.apply { addView(root); isFillViewport=false }
    val frame=LinearLayout(this).apply {
      orientation=LinearLayout.VERTICAL
      background=GradientDrawable().apply { setColor(surface); cornerRadius=dp(10).toFloat() }
    }
    frame.addView(scroll,if(confirmationPage) LinearLayout.LayoutParams(-1,0,1f) else LinearLayout.LayoutParams(-1,-2))
    confirmationFooter=LinearLayout(this).apply {
      orientation=LinearLayout.VERTICAL
      setPadding(dp(18),0,dp(18),dp(12))
      visibility=View.GONE
    }.also { frame.addView(it,LinearLayout.LayoutParams(-1,-2)) }
    setContentView(frame)
    root.addView(TextView(this).apply { text="PUSH OFFICE"; setTextColor(actionColor); textSize=11f; setTypeface(null,Typeface.BOLD) })
    root.addView(TextView(this).apply { text=title; textSize=22f; setTextColor(foregroundColor); setTypeface(null,Typeface.BOLD); setPadding(0,dp(6),0,dp(4)) })
    root.addView(TextView(this).apply { text=subtitle; textSize=13f; setTextColor(secondary); setPadding(0,0,0,dp(10)) })
    window.setGravity(Gravity.CENTER)
    window.setLayout(
      boundedEntryWidth(),
      if(confirmationPage) WindowManager.LayoutParams.MATCH_PARENT else WindowManager.LayoutParams.WRAP_CONTENT
    )
  }
  private fun chooser() {
    confirmationFooter=null
    chooserVisible=true
    fullHeightEntry=false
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
    setContentView(scroll)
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
    stepHint(1,"입력 방식 선택")
    calendarDate?.let { selected ->
      root.addView(TextView(this).apply {
        text="캘린더 선택일: ${selected.format(DateTimeFormatter.ofPattern("yyyy년 M월 d일", Locale.KOREAN))}"
        textSize=13f
        setTextColor(secondary)
        setPadding(dp(2),0,dp(2),dp(6))
      })
    }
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
    window.setGravity(Gravity.BOTTOM)
    window.setLayout(boundedEntryWidth(full = true),WindowManager.LayoutParams.WRAP_CONTENT)
  }
  private fun stepHint(step: Int, name: String) {
    root.addView(TextView(this).apply {
      text="$step / 3 · $name"
      contentDescription="전체 3단계 중 ${step}단계 · $name"
      textSize=12f
      setTypeface(null,Typeface.BOLD)
      setTextColor(secondary)
      setPadding(dp(2),dp(4),dp(2),dp(8))
    })
  }
  private fun sectionLabel(title: String, detail: String?=null) {
    root.addView(TextView(this).apply {
      text=title
      textSize=14f
      setTypeface(null,Typeface.BOLD)
      setTextColor(foregroundColor)
      setPadding(dp(2),dp(11),dp(2),dp(3))
    })
    if(!detail.isNullOrBlank()) root.addView(TextView(this).apply {
      text=detail
      textSize=12f
      setTextColor(secondary)
      setPadding(dp(2),0,dp(2),dp(2))
    })
  }
  private fun editor(voice: Boolean) {
    page("일정 입력", "텍스트나 음성으로 기록하고 저장 전에 확인하세요.")
    stepHint(2,"일정 내용 작성")
    calendarDate?.let { selected ->
      root.addView(TextView(this).apply {
        text="선택한 ${selected.format(DateTimeFormatter.ofPattern("yyyy년 M월 d일", Locale.KOREAN))}을 기본 날짜로 사용합니다. 문장에 날짜가 있다면 문장 날짜가 우선입니다."
        contentDescription=text
        textSize=13f
        setTextColor(secondary)
        setPadding(dp(2),0,dp(2),dp(6))
      })
    }
    root.addView(TextView(this).apply {
      text="예: 내일 오후 3시 고객 미팅 · 고객 미팅 1시간 늦춰"
      textSize=13f
      setTextColor(secondary)
      setPadding(dp(2),0,dp(2),dp(6))
    })
    session.enterEditor()
    transcript=field("일정 내용", "날짜, 시간, 일정 제목을 입력하세요", "", true)
    transcript.filters = arrayOf(android.text.InputFilter.LengthFilter(4096))
    val inputCount = TextView(this).apply {
      text = "0 / 4096자"
      textSize = 12f
      setTextColor(secondary)
      gravity = Gravity.END
    }
    root.addView(inputCount)
    transcript.addTextChangedListener(object: TextWatcher {
      override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
      override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
        inputCount.text = "${s?.length ?: 0} / 4096자"
        session.inputChanged(); cancelModel()
        if(!applyingSpeech) stopSpeech()
      }
      override fun afterTextChanged(s: Editable?) {}
    })
    status=TextView(this).apply {
      text="모든 입력은 기기에서 처리합니다."
      setTextColor(secondary)
      textSize=13f
      minimumHeight=dp(40)
      setPadding(dp(10),dp(8),dp(10),dp(8))
      gravity=Gravity.CENTER_VERTICAL
      background=GradientDrawable().apply {
        setColor(fieldBackground)
        cornerRadius=dp(6).toFloat()
      }
      accessibilityLiveRegion=View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    root.addView(status,LinearLayout.LayoutParams(-1,-2).apply { topMargin=dp(8) })
    val optionalToolsStart=root.childCount
    sectionLabel("음성 입력", "시작 버튼을 누른 후에만 녹음합니다.")
    pairedButtons(
      "음성 입력 시작", { beginSpeech() },
      "음성 입력 중지", { stopSpeech() }
    )
    sectionLabel("기기 AI", "지원하는 기기에서만 로컬 해석을 사용합니다.")
    pairedButtons("기기 AI로 해석", {
      stopSpeech(); cancelModel()
      val request=session.startModel(transcript.text.toString())
      if(request!=null) modelJob=scope.launch {
        fun current()=session.accepts(request,transcript.text.toString())
        status.text="기기 AI 상태 확인 중…"
        try {
          val selectedModel=AiModelDownloadStore.selected(this@QuickEntryActivity)
          val availability=if(selectedModel=="gemini-nano") NanoClient.status()
            else mapOf("status" to "available", "message" to ("선택한 AI 모델: " + AiModelCatalog.get(selectedModel).title))
          ensureActive(); if(!current()) return@launch
          status.text=(availability["message"] as? String) ?: "기기 AI 상태를 확인할 수 없습니다."
          if(availability["status"]=="available") {
            val now=ZonedDateTime.now(zone)
            val basic=ScheduleParser.parse(request.source,now,calendarDate)
            val parsed=if(basic.shiftMinutes!=null || basic.error!=null || basic.start==null) basic else AiModelRunner.parse(
              this@QuickEntryActivity,selectedModel,request.source,now,calendarDate=calendarDate)
            ensureActive(); if(current()) preview(parsed,request.source)
          }
        } catch(e: CancellationException) { throw e } catch(e: Exception) {
          if(current()) status.text="${e.message}\n기본 해석 또는 직접 입력을 이용해 주세요."
        }
      }
    }, "AI 해석 취소", { session.inputChanged(); cancelModel(); status.text="기기 AI 해석을 취소했습니다." })
    val optionalTools=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL }
    while(root.childCount>optionalToolsStart) {
      val item=root.getChildAt(optionalToolsStart)
      root.removeViewAt(optionalToolsStart)
      optionalTools.addView(item)
    }
    val toolsToggle=Button(this).apply {
      text=if(voice) "음성·AI 도구 접기" else "음성·AI 도구 펼치기"
      isAllCaps=false
      contentDescription=text
      minimumHeight=dp(48)
      setTextColor(foregroundColor)
      stateListAnimator=null
      background=GradientDrawable().apply {
        setColor(fieldBackground)
        cornerRadius=dp(8).toFloat()
        setStroke(dp(1),inputBorder)
      }
      setOnClickListener {
        optionalTools.visibility=if(optionalTools.visibility==View.VISIBLE) View.GONE else View.VISIBLE
        text=if(optionalTools.visibility==View.VISIBLE) "음성·AI 도구 접기" else "음성·AI 도구 펼치기"
        contentDescription=text
      }
    }
    root.addView(toolsToggle)
    optionalTools.visibility=if(voice) View.VISIBLE else View.GONE
    root.addView(optionalTools)
    sectionLabel("직접 지정", "문장에서 날짜나 시간을 찾기 어려울 때 선택하세요.")
    button("직접 날짜와 시간 지정") { val source=transcript.text.toString(); preview(ParsedSchedule(title=source),source) }
    button("뒤로") { chooser() }
    button("내용 확인") { val source=transcript.text.toString(); preview(ScheduleParser.parse(source,ZonedDateTime.now(zone),calendarDate),source) }
    if(voice) status.text="음성 입력 시작을 누르면 기기 내 한국어 인식을 확인합니다."
  }
  private fun preview(parsed: ParsedSchedule, source: String) {
    stopSpeech(); cancelModel()
    if (parsed.error != null && ScheduleLanguage.isChange(source)) {
      status.text=parsed.error
      return
    }
    if(parsed.shiftMinutes != null && parsed.error==null) {
      val candidates=ScheduleStore(this).use { ScheduleParser.targets(parsed,it.all()) }
      if(candidates.isEmpty()) { status.text="일치하는 일정이 없습니다. 제목을 확인해 주세요."; return }
      fun selected(record: ScheduleRecord) {
        val before=Instant.ofEpochMilli(record.startAt).atZone(eventZone(record))
        val after=before.plusMinutes(parsed.shiftMinutes.toLong())
        form(record.title,after,record.repeatType,source,record,"변경 전: ${record.title}\n${before.format(FORMAT)}\n변경 후: ${after.format(FORMAT)}")
      }
      exitEditor()
      fun returnToEditor() { editor(false); transcript.setText(source) }
      val options: List<Pair<String, () -> Unit>> = candidates.map { record ->
        val text="${record.title} · ${Instant.ofEpochMilli(record.startAt).atZone(eventZone(record)).format(FORMAT)} (${eventZone(record).id})"
        text to { selected(record) }
      }
      showBrandedDialog("변경할 일정을 선택해 주세요",null,options,"취소") { returnToEditor() }
    } else form(parsed.title,parsed.start,parsed.repeatType,source,null,parsed.error ?: "날짜와 시간을 확인한 뒤 저장해 주세요.")
  }
  private fun form(title: String, dateTime: ZonedDateTime?, repeat: String, source: String, original: ScheduleRecord?, message: String) {
    val formZone=original?.let(::eventZone) ?: dateTime?.zone ?: zone
    val preferredDate=if(original == null && dateTime == null && !ScheduleParser.mentionsDate(source)) calendarDate else null
    page(
      if(original==null) "일정 확인 및 저장" else "변경 내용 확인",
      "제목, 날짜, 시간, 반복을 확인한 뒤 저장하세요."
    )
    stepHint(3,"저장 전 확인")
    val note=LinearLayout(this).apply {
      orientation=LinearLayout.VERTICAL
      setPadding(dp(12),dp(9),dp(12),dp(9))
      background=GradientDrawable().apply {
        setColor(fieldBackground)
        cornerRadius=dp(6).toFloat()
      }
    }
    val needsTimeSelectionHint=original==null && dateTime==null &&
      message=="날짜와 시간을 확인한 뒤 저장해 주세요."
    val noteMessage=TextView(this).apply {
      text=if(original==null) message else "기존 일정에서 변경되는 내용을 확인해 주세요."
      textSize=14f
      setTextColor(if(original==null && dateTime==null) dangerColor else foregroundColor)
      accessibilityLiveRegion=View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    note.addView(noteMessage)
    note.addView(TextView(this).apply {
      text="저장 기준 시간대: ${formZone.id}"
      textSize=12f
      setTextColor(secondary)
      setPadding(0,dp(6),0,0)
    })
    root.addView(note)
    if(original!=null && dateTime!=null) {
      val originalValue=Instant.ofEpochMilli(original.startAt).atZone(formZone).format(FORMAT)
      val updatedValue=dateTime.format(FORMAT)
      val summary=LinearLayout(this).apply {
        orientation=LinearLayout.VERTICAL
        setPadding(dp(14),dp(12),dp(14),dp(12))
        background=GradientDrawable().apply {
          setColor(fieldBackground); cornerRadius=dp(6).toFloat()
          setStroke(dp(1),inputBorder)
        }
      }
      summary.addView(TextView(this).apply {
        text=original.title
        textSize=16f
        setTypeface(null,Typeface.BOLD)
        setTextColor(foregroundColor)
        setPadding(0,0,0,dp(8))
      })
      summary.addView(TextView(this).apply {
        text="변경 전"
        textSize=12f
        setTextColor(secondary)
      })
      summary.addView(TextView(this).apply {
        text=originalValue
        textSize=14f
        setTextColor(foregroundColor)
      })
      summary.addView(TextView(this).apply {
        text="변경 후"
        textSize=12f
        setTextColor(secondary)
        setPadding(0,dp(10),0,0)
      })
      summary.addView(TextView(this).apply {
        text=updatedValue
        textSize=17f
        setTypeface(null,Typeface.BOLD)
        setTextColor(actionColor)
      })
      root.addView(summary,LinearLayout.LayoutParams(-1,-2).apply { topMargin=dp(12) })
    }
    sectionLabel("일정 정보")
    val localizedSummary=TextView(this).apply {
      text=dateTime?.format(DateTimeFormatter.ofPattern("yyyy년 M월 d일 (E) · HH:mm",Locale.KOREAN))
        ?: preferredDate?.format(DateTimeFormatter.ofPattern("yyyy년 M월 d일 (E)",Locale.KOREAN))?.plus(" · 시간 선택 필요")
        ?: "날짜와 시간을 선택해 주세요."
      textSize=15f
      setTextColor(foregroundColor)
      setTypeface(null,Typeface.BOLD)
      setPadding(dp(3),dp(4),dp(3),dp(8))
      accessibilityLiveRegion=View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    root.addView(localizedSummary)
    val optionsSummary = TextView(this).apply {
      textSize=13f
      setTextColor(secondary)
      setPadding(dp(3),0,dp(3),dp(6))
      accessibilityLiveRegion=View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    root.addView(optionsSummary)
    val titleField=field("일정 제목","일정 제목",title,compact=true)
    sectionLabel("일정 카테고리", "선택 사항 · 기존 일정은 미분류로 유지됩니다.")
    val categories = ScheduleCategory.options
    val categorySpinner = Spinner(this).apply {
      contentDescription = "일정 카테고리 선택"
      adapter = object : ArrayAdapter<String>(
        this@QuickEntryActivity, android.R.layout.simple_spinner_item, categories.map { it.second }
      ) {
        override fun getView(position: Int, convertView: View?, parent: android.view.ViewGroup): View =
          (super.getView(position, convertView, parent) as TextView).apply {
            setTextColor(foregroundColor)
            textSize = 15f
          }
        override fun getDropDownView(position: Int, convertView: View?, parent: android.view.ViewGroup): View =
          (super.getDropDownView(position, convertView, parent) as TextView).apply {
            setTextColor(foregroundColor)
            setBackgroundColor(surface)
            textSize = 15f
            setPadding(dp(14), dp(12), dp(14), dp(12))
          }
      }
      setSelection(categories.indexOfFirst { it.first == original?.category }.coerceAtLeast(0))
      minimumHeight = dp(50)
      setPadding(dp(10), 0, dp(10), 0)
      background = GradientDrawable().apply {
        setColor(fieldBackground)
        cornerRadius = dp(6).toFloat()
        setStroke(dp(1), inputBorder)
      }
    }
    root.addView(categorySpinner, LinearLayout.LayoutParams(-1, -2))
    val dateField=field("날짜 (YYYY-MM-DD)","날짜 YYYY-MM-DD",dateTime?.toLocalDate()?.toString() ?: preferredDate?.toString().orEmpty(),compact=true)
    val timeField=field("시간 (HH:mm)","시간 HH:mm",dateTime?.toLocalTime()?.format(DateTimeFormatter.ofPattern("HH:mm")).orEmpty(),compact=true)
    val manualDateCard=dateField.parent as View
    val manualTimeCard=timeField.parent as View
    root.removeView(manualDateCard)
    root.removeView(manualTimeCard)
    fun updateLocalizedSummary() {
      val date=runCatching { LocalDate.parse(dateField.text.toString().trim()) }.getOrNull()
      val time=runCatching { LocalTime.parse(timeField.text.toString().trim()) }.getOrNull()
      val selectedDateTime=if(date!=null && time!=null) date.atTime(time) else null
      localizedSummary.text=selectedDateTime?.format(DateTimeFormatter.ofPattern("yyyy년 M월 d일 (E) · HH:mm",Locale.KOREAN)) ?: "날짜와 시간을 확인해 주세요."
      if(needsTimeSelectionHint) {
        noteMessage.text=if(selectedDateTime!=null) "입력한 날짜와 시간을 확인한 뒤 저장하세요." else message
        noteMessage.setTextColor(if(selectedDateTime!=null) foregroundColor else dangerColor)
      }
    }
    val summaryWatcher=object: TextWatcher {
      override fun beforeTextChanged(s: CharSequence?,start: Int,count: Int,after: Int) {}
      override fun onTextChanged(s: CharSequence?,start: Int,before: Int,count: Int) { updateLocalizedSummary() }
      override fun afterTextChanged(s: Editable?) {}
    }
    dateField.addTextChangedListener(summaryWatcher)
    timeField.addTextChangedListener(summaryWatcher)
    val pickerRow=LinearLayout(this).apply {
      orientation=LinearLayout.HORIZONTAL
      setPadding(0,dp(6),0,dp(2))
    }
    fun pickerButton(label: String, action: ()->Unit) {
      pickerRow.addView(TextView(this).apply {
        text=label
        contentDescription=label
        textSize=14f
        setTypeface(null,Typeface.BOLD)
        setTextColor(actionColor)
        gravity=Gravity.CENTER
        minimumHeight=dp(48)
        isClickable=true
        isFocusable=true
        background=GradientDrawable().apply {
          setColor(surface)
          cornerRadius=dp(8).toFloat()
          setStroke(dp(1),inputBorder)
        }
        setOnClickListener { action() }
      },LinearLayout.LayoutParams(0,-2,1f).apply {
        val margin=dp(4)
        setMargins(margin,0,margin,0)
      })
    }
    pickerButton("날짜 선택") {
      val initial=runCatching { LocalDate.parse(dateField.text.toString().trim()) }
        .getOrDefault(dateTime?.toLocalDate() ?: preferredDate ?: LocalDate.now(formZone))
      DatePickerDialog(this@QuickEntryActivity, { _,year,month,day ->
        dateField.setText(LocalDate.of(year,month+1,day).toString())
      },initial.year,initial.monthValue-1,initial.dayOfMonth).show()
    }
    pickerButton("시간 선택") {
      val initial=runCatching { LocalTime.parse(timeField.text.toString().trim()) }
        .getOrDefault(dateTime?.toLocalTime() ?: LocalTime.of(9,0))
      TimePickerDialog(this@QuickEntryActivity, { _,hour,minute ->
        timeField.setText(String.format(java.util.Locale.ROOT,"%02d:%02d",hour,minute))
      },initial.hour,initial.minute,true).show()
    }
    root.addView(pickerRow)
    val manualFields=LinearLayout(this).apply {
      orientation=LinearLayout.VERTICAL
      visibility=View.GONE
    }
    manualFields.addView(manualDateCard)
    manualFields.addView(manualTimeCard)
    root.addView(Button(this).apply {
      text="날짜·시간 직접 입력"
      contentDescription=text
      textSize=14f
      isAllCaps=false
      minimumHeight=dp(48)
      setTextColor(actionColor)
      stateListAnimator=null
      background=GradientDrawable().apply {
        setColor(surface)
        cornerRadius=dp(8).toFloat()
        setStroke(dp(1),inputBorder)
      }
      setOnClickListener {
        manualFields.visibility=if(manualFields.visibility==View.VISIBLE) View.GONE else View.VISIBLE
        text=if(manualFields.visibility==View.VISIBLE) "직접 입력 접기" else "날짜·시간 직접 입력"
        contentDescription=text
      }
    },LinearLayout.LayoutParams(-1,-2).apply { topMargin=dp(6) })
    root.addView(manualFields)

    val initialEnd = original?.endAt?.let { end ->
      val shift = (dateTime?.toInstant()?.toEpochMilli() ?: original.startAt) - original.startAt
      Instant.ofEpochMilli(end + shift).atZone(formZone)
    }
    var endEdited = false
    val endDateField = field("종료 날짜 (YYYY-MM-DD)", "비우면 시작 날짜", initialEnd?.toLocalDate()?.toString().orEmpty(), compact=true)
    val endTimeField = field("종료 시간 (HH:mm)", "종료 시각을 선택하세요", initialEnd?.toLocalTime()?.format(DateTimeFormatter.ofPattern("HH:mm")).orEmpty(), compact=true)
    val endDateCard = endDateField.parent as View
    val endTimeCard = endTimeField.parent as View
    root.removeView(endDateCard)
    root.removeView(endTimeCard)
    val endFields = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      visibility = if (initialEnd == null) View.GONE else View.VISIBLE
      addView(endDateCard)
      addView(endTimeCard)
    }
    val endWatcher = object: TextWatcher {
      override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
      override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) { endEdited = true }
      override fun afterTextChanged(s: Editable?) {}
    }
    endDateField.addTextChangedListener(endWatcher)
    endTimeField.addTextChangedListener(endWatcher)
    sectionLabel("종료 시간 (선택)", "종료 시각이 필요하면 지정하세요. 비워 두면 시작 시각만 저장됩니다.")
    root.addView(Button(this).apply {
      text = if (initialEnd == null) "종료 시간 지정" else "종료 시간 제거"
      contentDescription = text
      isAllCaps = false
      minimumHeight = dp(48)
      setTextColor(actionColor)
      stateListAnimator = null
      background = GradientDrawable().apply {
        setColor(surface)
        cornerRadius = dp(8).toFloat()
        setStroke(dp(1), inputBorder)
      }
      setOnClickListener {
        if (endFields.visibility == View.VISIBLE) {
          endTimeField.setText("")
          endDateField.setText("")
          endFields.visibility = View.GONE
          text = "종료 시간 지정"
        } else {
          endFields.visibility = View.VISIBLE
          text = "종료 시간 제거"
        }
        contentDescription = text
      }
    }, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(6) })
    val endPickerRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
    fun endPickerButton(label: String, action: () -> Unit) {
      endPickerRow.addView(Button(this).apply {
        text = label
        contentDescription = label
        isAllCaps = false
        minimumHeight = dp(48)
        setTextColor(actionColor)
        stateListAnimator = null
        background = GradientDrawable().apply {
          setColor(surface)
          cornerRadius = dp(8).toFloat()
          setStroke(dp(1), inputBorder)
        }
        setOnClickListener { action() }
      }, LinearLayout.LayoutParams(0, -2, 1f).apply { setMargins(dp(4), dp(6), dp(4), 0) })
    }
    endPickerButton("종료 날짜 선택") {
      val selectedDate = runCatching { LocalDate.parse(endDateField.text.toString().trim()) }
        .getOrElse { runCatching { LocalDate.parse(dateField.text.toString().trim()) }.getOrDefault(LocalDate.now(formZone)) }
      DatePickerDialog(this@QuickEntryActivity, { _, year, month, day ->
        endDateField.setText(LocalDate.of(year, month + 1, day).toString())
      }, selectedDate.year, selectedDate.monthValue - 1, selectedDate.dayOfMonth).show()
    }
    endPickerButton("종료 시간 선택") {
      val fallback = runCatching { LocalTime.parse(timeField.text.toString().trim()).plusHours(1) }.getOrDefault(LocalTime.of(10, 0))
      val selectedTime = runCatching { LocalTime.parse(endTimeField.text.toString().trim()) }.getOrDefault(fallback)
      TimePickerDialog(this@QuickEntryActivity, { _, hour, minute ->
        endTimeField.setText(String.format(Locale.ROOT, "%02d:%02d", hour, minute))
      }, selectedTime.hour, selectedTime.minute, true).show()
    }
    endFields.addView(endPickerRow)
    root.addView(endFields)

    sectionLabel("장소·회의 링크·메모", "선택 입력이며 기기에만 저장됩니다.")
    val extrasStart = root.childCount
    val locationField = field("장소", "장소 (선택)", original?.location.orEmpty(), compact=true)
    val meetingUrlField = field("회의 링크 (HTTPS)", "https://…", original?.meetingUrl.orEmpty(), compact=true)
    val notesField = field("메모", "추가 내용을 입력하세요", original?.notes.orEmpty(), multi=true, compact=true)
    val extrasGroup = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    while (root.childCount > extrasStart) {
      val item = root.getChildAt(extrasStart)
      root.removeViewAt(extrasStart)
      extrasGroup.addView(item)
    }
    val hasSavedExtras = original?.let { !it.location.isNullOrBlank() || !it.meetingUrl.isNullOrBlank() || !it.notes.isNullOrBlank() } == true
    extrasGroup.visibility = if (hasSavedExtras) View.VISIBLE else View.GONE
    root.addView(Button(this).apply {
      text = if (hasSavedExtras) "추가 정보 접기" else "장소·링크·메모 입력"
      contentDescription = text
      isAllCaps = false
      minimumHeight = dp(48)
      setTextColor(actionColor)
      stateListAnimator = null
      background = GradientDrawable().apply {
        setColor(surface)
        cornerRadius = dp(8).toFloat()
        setStroke(dp(1), inputBorder)
      }
      setOnClickListener {
        extrasGroup.visibility = if (extrasGroup.visibility == View.VISIBLE) View.GONE else View.VISIBLE
        text = if (extrasGroup.visibility == View.VISIBLE) "추가 정보 접기" else "장소·링크·메모 입력"
        contentDescription = text
      }
    }, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(6) })
    root.addView(extrasGroup)
    val repeatCard=LinearLayout(this).apply {
      orientation=LinearLayout.VERTICAL
      setPadding(dp(10),dp(8),dp(10),dp(10))
      background=GradientDrawable().apply {
        setColor(surface)
        cornerRadius=dp(8).toFloat()
          setStroke(dp(1),inputBorder)
      }
    }
    repeatCard.addView(TextView(this).apply {
      text="반복"
      textSize=13f
      setTypeface(null,Typeface.BOLD)
      setTextColor(foregroundColor)
      setPadding(dp(2),0,0,dp(5))
    })
    val repeats=listOf("none","daily","weekly","monthly","yearly")
    val repeatLabels=listOf("반복 없음","매일","매주","매월","매년")
    val spinner=Spinner(this).apply {
      contentDescription="반복 설정"
      adapter=object: ArrayAdapter<String>(
        this@QuickEntryActivity,
        android.R.layout.simple_spinner_item,
        repeatLabels
      ) {
        override fun getView(position: Int, convertView: View?, parent: android.view.ViewGroup): View =
          (super.getView(position,convertView,parent) as TextView).apply {
            setTextColor(foregroundColor)
            textSize=15f
          }
        override fun getDropDownView(position: Int, convertView: View?, parent: android.view.ViewGroup): View =
          (super.getDropDownView(position,convertView,parent) as TextView).apply {
            setTextColor(foregroundColor)
            setBackgroundColor(surface)
            textSize=15f
            setPadding(dp(14),dp(12),dp(14),dp(12))
          }
      }
      setSelection(repeats.indexOf(repeat).coerceAtLeast(0))
      minimumHeight=dp(50)
      setPadding(dp(10),0,dp(10),0)
      background=GradientDrawable().apply {
        setColor(fieldBackground)
        cornerRadius=dp(6).toFloat()
        setStroke(dp(1),inputBorder)
      }
    }
    repeatCard.addView(spinner,LinearLayout.LayoutParams(-1,-2))
    root.addView(repeatCard,LinearLayout.LayoutParams(-1,-2).apply { topMargin=dp(6) })
    val selectedOffsets = (original?.reminderOffsets ?: ScheduleReminders.defaults).toMutableSet()
    val reminderChoices = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      visibility = View.GONE
    }
    val reminderSummary = Button(this).apply {
      isAllCaps = false
      minimumHeight = dp(48)
      setTextColor(actionColor)
      stateListAnimator = null
      background = GradientDrawable().apply {
        setColor(surface); cornerRadius = dp(8).toFloat(); setStroke(dp(1), inputBorder)
      }
    }
    fun updateReminderSummary() {
      val labels = selectedOffsets.sorted().joinToString(", ") { ScheduleReminders.label(it) }
      val selectedRepeat = repeatLabels.getOrNull(spinner.selectedItemPosition) ?: repeatLabels.first()
      val alerts = if (original?.notificationEnabled == false) "알림 끔" else "알림 " + labels
      optionsSummary.text = "$selectedRepeat · $alerts"
      reminderSummary.text = "알림 시점 · " + labels
      reminderSummary.contentDescription = "알림 시점 설정 · " + labels
    }
    spinner.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
      override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) = updateReminderSummary()
      override fun onNothingSelected(parent: AdapterView<*>?) = Unit
    }
    updateReminderSummary()
    reminderSummary.setOnClickListener {
      reminderChoices.visibility = if (reminderChoices.visibility == View.VISIBLE) View.GONE else View.VISIBLE
    }
    root.addView(reminderSummary, LinearLayout.LayoutParams(-1,-2).apply { topMargin = dp(6) })
    reminderChoices.addView(TextView(this).apply {
      text = "시작 기준 1~4개 선택 · 이미 지난 알림 시점은 새로 예약하지 않습니다."
      textSize = 13f; setTextColor(secondary)
    })
    for (offset in ScheduleReminders.options) {
      reminderChoices.addView(CheckBox(this).apply {
        text = ScheduleReminders.label(offset)
        contentDescription = "알림 " + ScheduleReminders.label(offset)
        setTextColor(foregroundColor)
        buttonTintList = android.content.res.ColorStateList.valueOf(actionColor)
        minimumHeight = dp(48)
        isChecked = offset in selectedOffsets
        setOnClickListener {
          val wasSelected = offset in selectedOffsets
          when {
            wasSelected && selectedOffsets.size > 1 -> selectedOffsets.remove(offset)
            !wasSelected && selectedOffsets.size < ScheduleReminders.MAX_COUNT -> selectedOffsets.add(offset)
            else -> Toast.makeText(this@QuickEntryActivity, "알림 시점을 1~4개 선택해 주세요.", Toast.LENGTH_SHORT).show()
          }
          isChecked = offset in selectedOffsets
          updateReminderSummary()
        }
      }, LinearLayout.LayoutParams(-1, -2))
    }
    root.addView(reminderChoices)
    val error=TextView(this).apply {
      setTextColor(dangerColor)
      textSize=13f
      setPadding(dp(2),dp(8),dp(2),0)
      visibility=View.GONE
      accessibilityLiveRegion=View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    (confirmationFooter ?: root).addView(error)
    val clearErrorOnEdit=object: TextWatcher {
      override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
      override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
        error.text=""
        error.visibility=View.GONE
      }
      override fun afterTextChanged(s: Editable?) {}
    }
    titleField.addTextChangedListener(clearErrorOnEdit)
    dateField.addTextChangedListener(clearErrorOnEdit)
    timeField.addTextChangedListener(clearErrorOnEdit)
    endDateField.addTextChangedListener(clearErrorOnEdit)
    endTimeField.addTextChangedListener(clearErrorOnEdit)
    locationField.addTextChangedListener(clearErrorOnEdit)
    meetingUrlField.addTextChangedListener(clearErrorOnEdit)
    notesField.addTextChangedListener(clearErrorOnEdit)
    button("입력으로 돌아가기") { editor(false); transcript.setText(source) }
    var saving=false
    button(if(original==null) "일정 저장" else "변경 내용 저장") {
      if(saving) return@button
      saving=true
      try {
        val startDate=LocalDate.parse(dateField.text.toString().trim())
        val start=startDate.atTime(LocalTime.parse(timeField.text.toString().trim())).atZone(formZone).toInstant().toEpochMilli()
        val endDateText = endDateField.text.toString().trim()
        val endTimeText = endTimeField.text.toString().trim()
        val endAt = if (!endEdited && original?.endAt != null) {
          original.endAt + (start - original.startAt)
        } else if (endDateText.isBlank() && endTimeText.isBlank()) {
          null
        } else {
          require(endTimeText.isNotBlank()) { "종료 시간을 선택해 주세요." }
          val finishDate = if (endDateText.isBlank()) startDate else LocalDate.parse(endDateText)
          finishDate.atTime(LocalTime.parse(endTimeText)).atZone(formZone).toInstant().toEpochMilli()
        }
        require(endAt == null || endAt > start) { "종료 시간은 시작 시간 이후여야 합니다. 다시 확인해 주세요." }
        val location=ScheduleExtras.location(locationField.text.toString())
        val meetingUrl=ScheduleExtras.meetingUrl(meetingUrlField.text.toString())
        val notes=ScheduleExtras.notes(notesField.text.toString())
        val category=categories[categorySpinner.selectedItemPosition.coerceIn(categories.indices)].first
        val now=System.currentTimeMillis()
        val draft=original?.copy(title=titleField.text.toString().trim(), startAt=start,
          endAt=endAt,repeatType=repeats[spinner.selectedItemPosition],sourceText=source,updatedAt=now,
          location=location,meetingUrl=meetingUrl,notes=notes,category=category,reminderOffsets=ScheduleReminders.validate(selectedOffsets.toList()))
          ?: ScheduleRecord(UUID.randomUUID().toString(),"local","event",titleField.text.toString().trim(),start,endAt=endAt,repeatType=repeats[spinner.selectedItemPosition],sourceText=source,createdAt=now,updatedAt=now,anchorZone=formZone.id,
            location=location,meetingUrl=meetingUrl,notes=notes,category=category,reminderOffsets=ScheduleReminders.validate(selectedOffsets.toList()))
        require(start>now || original!=null && draft.repeatType!="none") { "미래 날짜와 시간을 지정해 주세요." }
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
            val message = when {
              !result.first.alarmsReady -> "일정은 저장했습니다. 알림 예약을 확인하지 못했습니다. 설정에서 다시 예약해 주세요."
              !result.first.widgetsReady -> "일정은 저장했습니다. 위젯 갱신을 다시 확인해 주세요."
              !result.second -> "일정은 저장했습니다. 일정 후보 삭제는 다시 확인해 주세요."
              else -> "일정을 저장했습니다."
            }
            // A permission UI failure must never send a committed draft through the save path twice.
            runCatching { afterScheduleSave(draft,message) }.onFailure {
              Toast.makeText(this,"$message 알림 설정을 확인해 주세요.",Toast.LENGTH_LONG).show()
              finish()
            }
          } catch (e: Exception) {
            saving=false
            error.text=e.message?.takeIf { it.contains("주세요") || it.contains("일정") }
              ?: "일정을 저장하지 못했습니다. 다시 확인해 주세요."
            error.visibility=View.VISIBLE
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
        error.text=e.message?.takeIf { it.contains("주세요") || it.contains("일정") }
          ?: "날짜와 시간을 다시 확인해 주세요. 직접 입력에서 수정할 수 있습니다."
        error.visibility=View.VISIBLE
      }
    }
  }
  private fun field(label: String, hintText: String, value: String, multi: Boolean=false, compact: Boolean=false): EditText {
    val card=LinearLayout(this).apply {
      orientation=LinearLayout.VERTICAL
      setPadding(dp(if(compact) 10 else 12),dp(if(compact) 8 else 10),dp(if(compact) 10 else 12),dp(if(compact) 9 else 12))
      background=GradientDrawable().apply {
        setColor(surface)
        cornerRadius=dp(8).toFloat()
          setStroke(dp(1),inputBorder)
      }
    }
    card.addView(TextView(this).apply {
      text=label
      textSize=13f
      setTypeface(null,Typeface.BOLD)
      setTextColor(foregroundColor)
      setPadding(dp(2),0,0,dp(if(compact) 5 else 8))
    })
    return EditText(this).apply {
      hint=hintText
      contentDescription=label
      setText(value)
      textSize=16f
      setTextColor(foregroundColor)
      setHintTextColor(secondary)
      setSingleLine(!multi)
      imeOptions = imeOptions or android.view.inputmethod.EditorInfo.IME_FLAG_NO_EXTRACT_UI
      if(multi) { minLines=3; maxLines=5; gravity=Gravity.TOP }
      minimumHeight=dp(if(multi)104 else 48)
      setPadding(dp(12),dp(10),dp(12),dp(10))
      background=GradientDrawable().apply {
        setColor(fieldBackground)
        cornerRadius=dp(6).toFloat()
        setStroke(dp(1),inputBorder)
      }
      card.addView(this,LinearLayout.LayoutParams(-1,-2))
      root.addView(card,LinearLayout.LayoutParams(-1,-2).apply { topMargin=dp(if(compact) 6 else 10) })
    }
  }
  private fun button(label: String, description: String=label, action: ()->Unit) {
    val primary=label=="내용 확인" || label=="일정 저장" || label=="변경 내용 저장"
    val color=if(primary) (onPrimary) else actionColor
    val target=if(label=="일정 저장" || label=="변경 내용 저장" || label=="입력으로 돌아가기" || label=="뒤로" || label=="내용 확인") confirmationFooter ?: root else root
    if(target !== root) target.visibility=View.VISIBLE
    target.addView(Button(this).apply {
      text=label
      contentDescription=description
      textSize=15f
      isAllCaps=false
      setTypeface(null,Typeface.BOLD)
      setTextColor(color)
      stateListAnimator=null
      background=GradientDrawable().apply {
        setColor(if(primary) actionColor else surface)
        cornerRadius=dp(8).toFloat()
        setStroke(dp(1),if(primary) actionColor else inputBorder)
      }
      minHeight=dp(50)
      setSingleLine(false)
      setPadding(dp(12),dp(10),dp(12),dp(10))
      setOnClickListener { action() }
    },LinearLayout.LayoutParams(-1,-2).apply { topMargin=dp(if(primary)12 else 6) })
  }
  private fun pairedButtons(
    leftLabel: String, leftAction: () -> Unit,
    rightLabel: String, rightAction: () -> Unit
  ) {
    val container=LinearLayout(this).apply {
      orientation=LinearLayout.HORIZONTAL
      gravity=Gravity.CENTER_VERTICAL
    }
    fun add(label: String, action: () -> Unit) {
      container.addView(Button(this).apply {
        text=label
        contentDescription=label
        textSize=14f
        isAllCaps=false
        setSingleLine(false)
        setTextColor(actionColor)
        setTypeface(null,Typeface.BOLD)
        stateListAnimator=null
        setPadding(dp(8),dp(8),dp(8),dp(8))
        minHeight=dp(50)
        background=GradientDrawable().apply {
          setColor(surface)
          cornerRadius=dp(8).toFloat()
          setStroke(dp(1),inputBorder)
        }
        setOnClickListener { action() }
      },LinearLayout.LayoutParams(0,-2,1f).apply {
        setMargins(dp(4),0,dp(4),0)
      })
    }
    add(leftLabel,leftAction)
    add(rightLabel,rightAction)
    root.addView(container,LinearLayout.LayoutParams(-1,-2).apply { topMargin=dp(8) })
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
    val recognizer=SpeechRecognizer.createOnDeviceSpeechRecognizer(this); this.recognizer=recognizer
    recognizer.setRecognitionListener(object: RecognitionListener {
      override fun onResults(results: Bundle?) {
        if(!session.accepts(token)) return
        applySpeech(results); stopSpeech()
        status.text="인식 결과를 수정한 뒤 내용을 확인해 주세요."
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
        Toast.makeText(this, "일정은 저장했습니다. 기기 알림은 꺼져 있습니다.", Toast.LENGTH_LONG).show()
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
    val old=recognizer; recognizer=null
    old?.cancel(); old?.destroy()
  }
  /** All internal screen changes pass here; leaving the editor is as strict as leaving the activity. */
  private fun exitEditor() { session.leaveEditor(); stopSpeech(); cancelModel() }
  override fun onResume() { super.onResume(); session.resume() }
  override fun onPause() { session.pause(); stopSpeech(); cancelModel(); super.onPause() }
  override fun onDestroy() { exitEditor(); scope.cancel(); super.onDestroy() }
  private fun dp(value: Int)=(resources.displayMetrics.density*value).toInt()
  companion object { private const val REMINDER_PERMISSION = 81; private val FORMAT=DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm") }
}
