#!/usr/bin/env python3
"""Capture actual screens from a fresh isolated Android emulator."""
from __future__ import annotations

import json
import os
import re
import struct
import zlib
import subprocess
import time
from datetime import date, datetime, timedelta
import xml.etree.ElementTree as ET
from pathlib import Path
from calendar_capture_target import (
    agenda_jump_label, day_label, exact_clickable_center, native_extras_visible, native_scroll_swipe, week_shift,
)

SOURCE_COMMIT = os.environ.get("GITHUB_SHA") or subprocess.check_output(
    ["git", "rev-parse", "HEAD"], text=True
).strip()
if not re.fullmatch(r"[0-9a-f]{40}", SOURCE_COMMIT):
    raise RuntimeError("Invalid source commit for Android capture evidence")

APP = "com.hebi96.pushOffice_app"
OUT = Path("ui-captures")
OUT.mkdir(exist_ok=True)
REPORT: list[dict[str, str]] = []


def adb(*args: str, timeout: int = 45) -> bytes:
    return subprocess.run(["adb", *args], check=True, capture_output=True, timeout=timeout).stdout


def screenshot(name: str, note: str) -> None:
    raw = adb("exec-out", "screencap", "-p")
    if not raw.startswith(b"\x89PNG\r\n\x1a\n"):
        raise RuntimeError(f"{name}: emulator did not return a PNG")
    path = OUT / f"{name}.png"
    path.write_bytes(raw)
    REPORT.append({"file": path.name, "expected": note})
    print(f"Captured {path} ({len(raw)} bytes)")


def pixel_rgb(path: Path, x: int, y: int) -> tuple[int, int, int]:
    """Read an RGB pixel from an Android PNG without optional Python packages."""
    raw = path.read_bytes()
    if raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise RuntimeError(f"{path.name}: invalid PNG")
    offset, width, height, depth, kind, pieces = 8, 0, 0, 0, 0, []
    while offset < len(raw):
        length = struct.unpack_from(">I", raw, offset)[0]
        tag = raw[offset + 4:offset + 8]
        payload = raw[offset + 8:offset + 8 + length]
        offset += length + 12
        if tag == b"IHDR":
            width, height, depth, kind, _, _, interlace = struct.unpack(">IIBBBBB", payload)
            if depth != 8 or kind not in (2, 6) or interlace:
                raise RuntimeError(f"{path.name}: unsupported PNG mode")
        elif tag == b"IDAT":
            pieces.append(payload)
        elif tag == b"IEND":
            break
    if not 0 <= x < width or not 0 <= y < height:
        raise RuntimeError(f"{path.name}: sample coordinate outside screenshot")
    bpp = 3 if kind == 2 else 4
    stride = width * bpp
    inflated = zlib.decompress(b"".join(pieces))
    pointer = 0
    previous = bytearray(stride)
    for _ in range(y + 1):
        filter_kind = inflated[pointer]
        pointer += 1
        row = bytearray(inflated[pointer:pointer + stride])
        pointer += stride
        for i in range(stride):
            left = row[i - bpp] if i >= bpp else 0
            up = previous[i]
            upper_left = previous[i - bpp] if i >= bpp else 0
            if filter_kind == 1:
                row[i] = (row[i] + left) & 255
            elif filter_kind == 2:
                row[i] = (row[i] + up) & 255
            elif filter_kind == 3:
                row[i] = (row[i] + (left + up) // 2) & 255
            elif filter_kind == 4:
                candidate = left + up - upper_left
                da, db, dc = abs(candidate - left), abs(candidate - up), abs(candidate - upper_left)
                predictor = left if da <= db and da <= dc else up if db <= dc else upper_left
                row[i] = (row[i] + predictor) & 255
            elif filter_kind != 0:
                raise RuntimeError(f"{path.name}: unknown PNG filter {filter_kind}")
        previous = row
    return tuple(previous[x*bpp:x*bpp + 3])


def assert_dark_surface(name: str, x: int, y: int) -> None:
    rgb = pixel_rgb(OUT / f"{name}.png", x, y)
    if max(rgb) > 115:
        raise RuntimeError(f"{name}: expected a dark surface at ({x},{y}), got RGB {rgb}")
    print(f"Verified real dark-mode surface in {name}: RGB {rgb}")


def assert_native_mono_surface(name: str, x: int, y: int) -> None:
    rgb = pixel_rgb(OUT / f"{name}.png", x, y)
    expected = (28, 31, 34)
    if any(abs(a - b) > 2 for a, b in zip(rgb, expected)):
        raise RuntimeError(
            f"{name}: native dark surface did not match Mono Office #1C1F22 "
            f"at ({x},{y}); got RGB {rgb}"
        )
    print(f"Verified native Mono Office dark surface in {name}: RGB {rgb}")


def ui_tree() -> ET.Element:
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml", timeout=45)
    content = adb("exec-out", "cat", "/sdcard/ui.xml")
    return ET.fromstring(content.decode("utf-8", errors="replace"))


def find(label: str, bottom: bool = False, class_name: str | None = None) -> tuple[int, int] | None:
    try:
        root = ui_tree()
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired, ET.ParseError):
        return None
    matches = []
    for node in root.iter("node"):
        if class_name and node.get("class") != class_name:
            continue
        text = node.get("text", "")
        desc = node.get("content-desc", "")
        if label not in text and label not in desc:
            continue
        bounds = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
        if bounds is None:
            continue
        x1, y1, x2, y2 = map(int, bounds.groups())
        if x2 <= x1 or y2 <= y1:
            continue
        matches.append(((x1 + x2) // 2, (y1 + y2) // 2))
    if not matches:
        return None
    if bottom:
        return max(matches, key=lambda center: center[1])
    return min(matches, key=lambda center: center[1])


def tap(label: str, bottom: bool = False, scroll: bool = False) -> None:
    target = None
    for attempt in range(5 if scroll else 3):
        target = find(label, bottom=bottom)
        if target:
            break
        if scroll and attempt > 0:
            adb("shell", "input", "swipe", "360", "1200", "360", "440", "420")
        time.sleep(2)
    if not target:
        raise RuntimeError(f"Could not locate accessible action: {label}")
    adb("shell", "input", "tap", str(target[0]), str(target[1]))
    time.sleep(4)
    print(f"Tapped {label}: {target}")


def scroll_native_confirmation(root: ET.Element) -> None:
    swipe = tuple(map(str, native_scroll_swipe(root, APP)))
    adb("shell", "input", "swipe", *swipe, "420")


def reveal_native_extras(*, compact: bool = False) -> None:
    tap("장소 · 회의 링크 · 메모 추가", scroll=True)
    root = ui_tree()
    if compact or not native_extras_visible(root, APP):
        scroll_native_confirmation(root)
        time.sleep(2)
        root = ui_tree()
    if not native_extras_visible(root, APP):
        raise RuntimeError("Expanded location, meeting link and memo fields must all be visible")
    if find("일정 저장") is None or find("일정 입력 닫기") is None:
        raise RuntimeError("Expanded schedule editor must keep save and close actions visible")


def tap_exact(label: str, *, class_name: str | None = None, scroll_native: bool = False) -> None:
    for attempt in range(4):
        root = ui_tree()
        target = exact_clickable_center(root, label, APP, class_name=class_name)
        if target is not None:
            adb("shell", "input", "tap", str(target[0]), str(target[1]))
            time.sleep(4)
            print(f"Tapped exact app action {label}: {target}")
            return
        if scroll_native and attempt < 3:
            scroll_native_confirmation(root)
        time.sleep(2)
    raise RuntimeError(f"Could not locate exact app action: {label}")


def focus_field(label: str, scroll: bool = False) -> None:
    target = None
    for _ in range(7 if scroll else 1):
        target = find(label, class_name="android.widget.EditText")
        if target:
            break
        if scroll:
            adb("shell", "input", "swipe", "360", "1150", "360", "440", "420")
            time.sleep(2)
    if not target:
        raise RuntimeError(f"Missing editable field: {label}")
    adb("shell", "input", "tap", str(target[0]), str(target[1]))
    time.sleep(2)


def type_field(label: str, value: str, scroll: bool = False) -> None:
    focus_field(label, scroll)
    adb("shell", "input", "text", value)
    adb("shell", "input", "keyevent", "4")
    time.sleep(2)


def require_screen(label: str) -> None:
    if find(label) is None:
        raise RuntimeError(f"Missing expected screen content: {label}")


def back() -> None:
    adb("shell", "input", "keyevent", "4")
    time.sleep(2)


def return_from_native_save() -> None:
    if find("기기 알림이 꺼져 있어요"):
        tap("나중에")
    require_screen("일정 빠르게 추가")


def reveal_month_summary() -> None:
    # In a six-row month the selected-day toolbar may be below the fold.
    adb("shell", "input", "swipe", "360", "1210", "360", "900", "550")
    time.sleep(2)


def open_fixture_detail(fixture_day: date) -> None:
    # Home contains the inbox. Resolve the saved appointment from the dated agenda.
    tap_exact("오늘")
    tap_exact("주간 일정")
    current_day = date.fromisoformat(adb("shell", "date", "+%Y-%m-%d").decode().strip())
    shift = week_shift(current_day, fixture_day)
    if abs(shift) > 1:
        raise RuntimeError("Unexpected date drift for the disposable tomorrow fixture")
    if shift:
        tap_exact("다음 주" if shift > 0 else "이전 주")
    tap_exact(day_label(fixture_day, 1))
    if find("하루 일정 닫기") is not None:
        tap_exact("목록으로 보기")
    tap_exact(agenda_jump_label(fixture_day))
    tap("UITest", bottom=True, scroll=True)
    require_screen("일정 제목 수정")


adb("shell", "wm", "size", "720x1600")
adb("shell", "wm", "density", "280")
adb("shell", "monkey", "-p", APP, "1")
time.sleep(22)
require_screen("알림 접근이 꺼져 있어요")
screenshot("01-home", "home screen without notification access")
# Exercise the isolated in-memory examples without granting access or saving records.
tap("예시로 체험", scroll=True)
require_screen("예시 알림 5건 정리")
require_screen("주간 미팅")
screenshot("19b-inbox-preview", "QA only: five example notifications")
tap_exact("예시 알림 5건 정리")
require_screen("예시 · 알림 정리 미리보기")
require_screen("3건 저장 · 1건 무시")
screenshot("19c-inbox-review", "QA only: rule-based review with an incomplete schedule")
tap_exact("항공편 탑승 수속 유형 변경")
require_screen("예시 · 정리 유형과 내용")
require_screen("시간 (24시간제)")
screenshot("19d-inbox-time", "QA only: schedule requiring a time")
back()
require_screen("예시 · 알림 정리 미리보기")
back()
tap_exact("예시 메모 편집")
require_screen("예시 · 메모 편집")
screenshot("19e-memo-editor", "QA only: example memo editor")
back()
tap_exact("체험 종료")
require_screen("일정 빠르게 추가")
tap("앱 구분", bottom=True)
require_screen("보관 중인 알림이 없어요.")
screenshot("01a-inbox-apps", "app groups without collected notifications")
tap("저장된 메모")
require_screen("홈에서 메모로 저장한 내용")
screenshot("01b-memos", "saved memos without records")
tap("앱별 알림")
tap("마이", bottom=True)
require_screen("Google로 로그인")
require_screen("등록 일정")
screenshot("01c-my", "account and usage while signed out")
tap("달력", bottom=True)
require_screen("월간 일정")
screenshot("02-calendar", "monthly calendar")
tap("설정", bottom=True)
require_screen("화면 및 접근성")
require_screen("알림 수집 및 필터")
screenshot("03-settings", "appearance and notification collection")
tap("제외 키워드 관리", scroll=True)
require_screen("한 줄에 하나씩 또는 쉼표로 구분")
screenshot("04a-settings-keywords", "excluded keyword editor")
back()
tap("일반 알림 보관", scroll=True)
require_screen("30일")
screenshot("04-settings-retention", "notification retention controls")
back()
tap("아침 안내 시간", scroll=True)
if not find("안내 시간 저장"):
    adb("shell", "input", "swipe", "360", "1200", "360", "580", "420")
    time.sleep(2)
require_screen("안내 시간 저장")
screenshot("03c-settings-time-expanded", "compact settings time editor")
tap("안내 시간 저장", scroll=True)
if find("안내 시간을 저장했습니다.") is None:
    raise RuntimeError("Inline settings save feedback was not shown")
screenshot("03d-settings-save-notice", "inline feedback after saving settings")
adb("shell", "input", "swipe", "360", "380", "360", "1400", "500")
adb("shell", "input", "swipe", "360", "380", "360", "1400", "500")
time.sleep(2)
require_screen("화면 및 접근성")
screenshot("03a-settings-basic-return", "appearance after returning from notification controls")
tap("홈", bottom=True)


def check_keyboard_entry() -> None:
    focus_field("일정 제목")
    for label in ("음성 입력 시작", "키보드 내리기", "오전 10시", "오후 2시"):
        require_screen(label)
    if find("일정 저장") is not None or exact_clickable_center(ui_tree(), "저장", APP) is None:
        raise RuntimeError("Expected a single reachable app-bar save action with the IME open")


if os.environ.get("GITHUB_ACTIONS") == "true" and adb("shell", "getprop", "ro.kernel.qemu").strip() == b"1":
    adb("shell", "settings", "put", "secure", "show_ime_with_hard_keyboard", "1")
tap("일정 빠르게 추가")
check_keyboard_entry()
screenshot("05-quick-entry", "direct full-screen entry with keyboard shortcuts")
tap("키보드 내리기")
require_screen("음성 입력 시작")
screenshot("05a-voice-editor", "inline microphone before explicit activation")
tap_exact("일정 입력 닫기")
require_screen("일정 빠르게 추가")
screenshot("05b-quick-entry-return", "return to home after closing a blank draft")
tap("일정 빠르게 추가")
check_keyboard_entry()
screenshot("06-native-editor", "native text entry editor")

WARNINGS: list[str] = []
EMULATOR_TIMEZONE = adb("shell", "getprop", "persist.sys.timezone").decode().strip()
EMULATOR_UTC_OFFSET = adb("shell", "date", "+%z").decode().strip()
if EMULATOR_TIMEZONE != "Asia/Seoul" or EMULATOR_UTC_OFFSET != "+0900":
    WARNINGS.append(
        f"Asia/Seoul capture environment not verified: timezone={EMULATOR_TIMEZONE}, offset={EMULATOR_UTC_OFFSET}"
    )

try:
    tap("키보드 내리기")
    require_screen("시간 선택 필요")
    screenshot("07-native-save-preview", "inline date and time settings")
    tap("일정 저장")
    screenshot("07d-native-confirmation-invalid", "missing time opens the Android time picker")
    back()
    try:
        tap("시작 날짜")
        screenshot("08-native-date-picker", "native calendar picker")
        back()
        tap("시작 시간 선택 필요")
        screenshot("09-native-time-picker", "native time picker")
        back()
        reveal_native_extras()
        screenshot("07b-native-confirmation-actions", "expanded extras, header close and bottom save")
        adb("shell", "input", "swipe", "360", "440", "360", "1400", "420")
        time.sleep(2)
    except (RuntimeError, subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
        WARNINGS.append(f"Date/time picker capture: {exc}")
except (RuntimeError, subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
    WARNINGS.append(f"Native save-preview capture: {exc}")

# A disposable emulator-only appointment exercises the real RN detail and
# confirmation views; it is never written to the user's phone or Play app.
try:
    emulator_date = adb("shell", "date", "+%Y-%m-%d").decode().strip()
    tomorrow = (date.fromisoformat(emulator_date) + timedelta(days=1)).isoformat()
    type_field("일정 제목", f"{tomorrow}%s09:00%sUITest")
    require_screen("자동 인식")
    require_screen("시작 시간 09:00")
    require_screen("종료 시간 10:00")
    screenshot("07c-native-confirmation-populated", "real filled schedule with localized datetime summary and footer action")
    tap("일정 저장", scroll=True)
    time.sleep(10)
    return_from_native_save()
    screenshot("10-home-with-fixture", "inbox after creating an isolated appointment")
    tap("달력", bottom=True)
    require_screen("월간 일정")
    screenshot("02a-calendar-with-schedule", "monthly calendar with real isolated appointment dot")
    open_fixture_detail(date.fromisoformat(tomorrow))
    screenshot("11-schedule-detail", "React Native schedule detail screen")
    tap("일정 날짜 선택", scroll=True)
    screenshot("12-schedule-date-modal", "branded calendar date picker")
    adb("shell", "input", "keyevent", "4")
    time.sleep(2)
    tap("시작 시간 선택", scroll=True)
    screenshot("13-schedule-time-modal", "branded time editor")
    adb("shell", "input", "keyevent", "4")
    time.sleep(2)
    tap("종료 날짜 선택", scroll=True)
    screenshot("12a-schedule-end-date-modal", "shared end-date picker")
    adb("shell", "input", "keyevent", "4")
    time.sleep(2)
    tap("종료 시간 선택", scroll=True)
    screenshot("13a-schedule-end-time-modal", "shared end-time picker")
    adb("shell", "input", "keyevent", "4")
    time.sleep(2)
    tap("매월 반복", scroll=True)
    tap("변경 사항 저장", scroll=True)
    screenshot("14a-schedule-repeat-dialog", "full recurrence update confirmation")
    adb("shell", "input", "keyevent", "4")
    time.sleep(2)
    tap("일정 삭제", scroll=True)
    screenshot("14-schedule-delete-dialog", "themed destructive confirmation dialog")
    adb("shell", "input", "keyevent", "4")
except (RuntimeError, subprocess.CalledProcessError, subprocess.TimeoutExpired, ValueError) as exc:
    WARNINGS.append(f"Sample schedule and detail-modal capture: {exc}")

# Check the real in-app "dark" setting, not just the emulator system
# preference: cmd uimode alone did not change the prior captured app surfaces.
adb("shell", "input", "keyevent", "4")
time.sleep(3)
# Return to a known main-tab state after native detail and confirmation dialogs.
adb("shell", "am", "force-stop", APP)
adb("shell", "monkey", "-p", APP, "1")
time.sleep(12)
if find("일정 빠르게 추가") is None:
    raise RuntimeError("Home tab was not restored before dark-mode capture")
tap("설정", bottom=True)
tap("테마 설정", scroll=True)
tap("어두운 테마", scroll=True)
time.sleep(6)
tap("알림 접근 권한", scroll=True)
require_screen("시스템 설정 열기")
screenshot("04b-settings-collection-dark", "notification access explanation with dark app theme")
back()
adb("shell", "input", "swipe", "360", "380", "360", "1400", "500")
adb("shell", "input", "swipe", "360", "380", "360", "1400", "500")
time.sleep(2)
require_screen("화면 및 접근성")
screenshot("03b-settings-basic-dark", "basic settings with explicit dark app theme")
tap("홈", bottom=True)
screenshot("10-home-dark", "home with explicit dark app theme")
assert_dark_surface("10-home-dark", 4, 400)
tap("달력", bottom=True)
require_screen("월간 일정")
screenshot("02b-calendar-dark", "monthly calendar with explicit dark app theme")
try:
    open_fixture_detail(date.fromisoformat(tomorrow))
    screenshot("11a-schedule-detail-dark", "schedule detail with explicit dark app theme")
    assert_dark_surface("11a-schedule-detail-dark", 4, 400)
    adb("shell", "input", "keyevent", "4")
    time.sleep(3)
except (RuntimeError, subprocess.CalledProcessError, subprocess.TimeoutExpired, ValueError) as exc:
    WARNINGS.append(f"Dark schedule detail capture: {exc}")
tap("홈", bottom=True)
tap("일정 빠르게 추가")
check_keyboard_entry()
screenshot("11-quick-entry-dark", "dark full-screen editor with keyboard")
assert_dark_surface("11-quick-entry-dark", 10, 90)
assert_native_mono_surface("11-quick-entry-dark", 10, 90)
tap("키보드 내리기")
screenshot("12-native-editor-dark", "expanded dark editor with inline controls")
assert_dark_surface("12-native-editor-dark", 10, 90)
assert_native_mono_surface("12-native-editor-dark", 10, 90)

(OUT / "capture-manifest.json").write_text(
    json.dumps(
        {
            "source": "Android 29 emulator, new local installation",
            "source_commit": SOURCE_COMMIT,
            "timezone": EMULATOR_TIMEZONE,
            "utc_offset": EMULATOR_UTC_OFFSET,
            "screens": REPORT,
            "warnings": WARNINGS,
        },
        ensure_ascii=False,
        indent=2,
    ),
    encoding="utf-8",
)
for note in WARNINGS:
    print(f"Capture limitation: {note}")

# Small portrait screen layout regression: run with an equivalent 360dp-ish
# viewport and preserve the default emulator dimensions after taking evidence.
try:
    adb("shell", "input", "keyevent", "4")
    adb("shell", "wm", "size", "640x1360")
    adb("shell", "wm", "density", "280")
    adb("shell", "am", "force-stop", APP)
    adb("shell", "monkey", "-p", APP, "1")
    time.sleep(10)
    tap("달력", bottom=True)
    screenshot("02c-calendar-compact", "monthly calendar on compact portrait screen")
    try:
        open_fixture_detail(date.fromisoformat(tomorrow))
        screenshot("17a-schedule-detail-compact", "schedule detail on compact portrait screen")
        adb("shell", "input", "keyevent", "4")
        time.sleep(3)
    except (RuntimeError, subprocess.CalledProcessError, subprocess.TimeoutExpired, ET.ParseError, ValueError) as exc:
        WARNINGS.append(f"Compact schedule detail capture: {exc}")
    # Restore a reliable main-tab state even if compact detail evidence failed.
    adb("shell", "am", "force-stop", APP)
    adb("shell", "monkey", "-p", APP, "1")
    time.sleep(11)
    if find("일정 빠르게 추가") is None:
        raise RuntimeError("Compact home was not restored before quick-entry capture")
    tap("일정 빠르게 추가")
    check_keyboard_entry()
    screenshot("15-compact-chooser", "compact full-screen entry with microphone")
    tap("오후 2시")
    require_screen("시작 시간 14:00")
    screenshot("16-compact-editor", "compact keyboard preset assigned")
    tap("키보드 내리기")
    require_screen("종료 시간 15:00")
    screenshot("17-compact-confirmation", "details on compact portrait screen")
    reveal_native_extras(compact=True)
    screenshot("17b-compact-confirmation-actions", "native save button accessible on narrow screen")
    focus_field("장소", scroll=True)
    require_screen("키보드 내리기")
    if find("일정 저장") is not None or exact_clickable_center(ui_tree(), "저장", APP) is None:
        raise RuntimeError("Compact keyboard mode must keep only the header save action")
    screenshot("17c-compact-confirmation-keyboard", "focused optional field and single top action")
    back()
except (RuntimeError, subprocess.CalledProcessError, subprocess.TimeoutExpired, ET.ParseError) as exc:
    WARNINGS.append(f"Compact-screen capture: {exc}")
finally:
    adb("shell", "wm", "size", "720x1600")

# Old deep links must redirect to their corresponding five-tab destinations.
def capture_preserved_route(page: str, expected_label: str, screenshot_name: str) -> None:
    adb("shell", "am", "force-stop", APP)
    urls = [
        f"pushofficeapp://{page}",
        f"pushofficeapp:///{page}",
        f"pushofficeapp:///(tabs)/{page}",
    ]
    for url in urls:
        try:
            adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW",
                "-d", url, "-p", APP, timeout=60)
            time.sleep(7)
            if find(expected_label):
                screenshot(screenshot_name, f"legacy {page} deep link redirected to {expected_label}")
                return
        except (RuntimeError, subprocess.CalledProcessError, subprocess.TimeoutExpired):
            continue
    raise RuntimeError(f"Preserved route {page} could not be opened on Android")


capture_preserved_route("briefing", "월간 일정", "18-legacy-briefing")
capture_preserved_route("chatHistory", "앱별 알림", "19-legacy-chat-history")
capture_preserved_route("ai-models", "화면 및 접근성", "19a-settings-redirect")


# Final QA matrix: system font enlargement and a tablet-class portrait viewport.
# This uses the installed production app; the test emulator contains disposable data.
QA_PROFILES = {
    "large_font": {
        "font_scale": 1.3,
        "viewport": "720x1600",
        "screens": [
            "20a-large-font-home.png",
            "20b-large-font-calendar.png",
            "20c-large-font-settings.png",
            "20d-large-font-chooser.png",
            "20e-large-font-editor.png",
            "20f-large-font-confirmation.png",
        ],
    },
    "tablet_viewport": {
        "font_scale": 1.0,
        "viewport": "1440x2160",
        "screens": [
            "21a-tablet-home.png",
            "21b-tablet-calendar.png",
            "21c-tablet-settings.png",
            "21d-tablet-chooser.png",
            "21e-tablet-editor.png",
            "24a-wide-calendar-week.png",
            "24b-resize-wide-draft.png",
        ],
    },
    "resized_viewport": {
        "font_scale": 1.0,
        "viewport": "720x1600",
        "screens": ["24c-resize-narrow-draft.png"],
        "draft_preserved": False,
    },
}
widget_providers = {"small": False, "agenda": False}
try:
    widget_dump = adb("shell", "dumpsys", "appwidget", timeout=60).decode(
        "utf-8", errors="replace"
    )
    widget_providers["small"] = (
        "ScheduleWidgetProvider" in widget_dump
        and "com.hebi96.pushOffice_app" in widget_dump
    )
    widget_providers["agenda"] = (
        "ScheduleAgendaWidgetProvider" in widget_dump
        and "com.hebi96.pushOffice_app" in widget_dump
    )
    if not all(widget_providers.values()):
        WARNINGS.append("Installed Android app does not register both widget providers")
except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
    WARNINGS.append(f"Android widget provider registry inspection: {exc}")

try:
    adb("shell", "settings", "put", "system", "font_scale", "1.3")
    if adb("shell", "settings", "get", "system", "font_scale").decode().strip() != "1.3":
        raise RuntimeError("Android did not apply 130% system font scaling")
    adb("shell", "am", "force-stop", APP)
    adb("shell", "monkey", "-p", APP, "1")
    time.sleep(11)
    if not find("일정 빠르게 추가"):
        raise RuntimeError("Large-font home is missing its quick-add action")
    screenshot("20a-large-font-home", "130% font scale: home")
    tap("달력", bottom=True)
    screenshot("20b-large-font-calendar", "130% font scale: calendar")
    tap("설정", bottom=True)
    screenshot("20c-large-font-settings", "130% font scale: settings")
    tap("홈", bottom=True)
    tap("일정 빠르게 추가")
    check_keyboard_entry()
    screenshot("20d-large-font-chooser", "130% font scale: direct entry and inline microphone")
    tap("오전 10시")
    require_screen("시작 시간 10:00")
    screenshot("20e-large-font-editor", "130% font scale: keyboard shortcut selected")
    tap("키보드 내리기")
    if find("일정 저장") is None or find("일정 입력 닫기") is None:
        raise RuntimeError("130% font confirmation actions are unreachable")
    screenshot("20f-large-font-confirmation", "130% font scale: inline date and time and fixed save")
except (RuntimeError, subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
    WARNINGS.append(f"130% Android font-scale QA: {exc}")
finally:
    adb("shell", "settings", "put", "system", "font_scale", "1.0")

try:
    adb("shell", "wm", "size", "1440x2160")
    adb("shell", "wm", "density", "280")
    adb("shell", "am", "force-stop", APP)
    adb("shell", "monkey", "-p", APP, "1")
    time.sleep(11)
    if not find("일정 빠르게 추가"):
        raise RuntimeError("Tablet-size home is missing its quick-add action")
    screenshot("21a-tablet-home", "1440x2160 tablet-class viewport: home")
    tap("달력", bottom=True)
    screenshot("21b-tablet-calendar", "1440x2160 tablet-class viewport: calendar")
    tap("주간 일정")
    if find("이전 주") is None or find("다음 주") is None:
        raise RuntimeError("Wide weekly calendar navigation is missing")
    screenshot("24a-wide-calendar-week", "wide tablet-class viewport: week controls and selected agenda")
    tap("월간 일정")
    tap("설정", bottom=True)
    screenshot("21c-tablet-settings", "1440x2160 tablet-class viewport: settings")
    tap("홈", bottom=True)
    tap("일정 빠르게 추가")
    check_keyboard_entry()
    screenshot("21d-tablet-chooser", "1440x2160 tablet-class viewport: input and toolbar")
    tap("키보드 내리기")
    screenshot("21e-tablet-editor", "1440x2160 tablet-class viewport: full editor")
    type_field("일정 제목", "FoldResizeQA")
    if find("FoldResizeQA", class_name="android.widget.EditText") is None:
        raise RuntimeError("Could not enter disposable resize-test text")
    screenshot("24b-resize-wide-draft", "wide native text editor with unsaved synthetic draft")
    # Same density, change the real emulator window while the editor is active.
    adb("shell", "wm", "size", "720x1600")
    time.sleep(6)
    if find("FoldResizeQA", class_name="android.widget.EditText") is None:
        raise RuntimeError("Unsaved native draft was lost after same-density resize")
    if find("일정 저장") is None or find("일정 입력 닫기") is None:
        raise RuntimeError("Native actions are unreachable after resize")
    screenshot("24c-resize-narrow-draft", "narrow viewport after live resize; same unsaved text and footer")
    QA_PROFILES["resized_viewport"]["draft_preserved"] = True
except (RuntimeError, subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
    WARNINGS.append(f"Tablet-class viewport QA: {exc}")
finally:
    adb("shell", "wm", "size", "720x1600")
    adb("shell", "wm", "density", "280")
    adb("shell", "settings", "put", "system", "font_scale", "1.0")

(OUT / "device-matrix.json").write_text(
    json.dumps({
        "profiles": QA_PROFILES,
        "widget_providers_registered": widget_providers,
        "not_verified": [
            "Physical phone and real tablet hardware",
            "Physical fold hinge and density changes; same-density emulator resizing is checked separately",
            "Launcher widget placement, resize and click on third-party launchers",
            "Microphone-based speech recognition (emulator uses -noaudio)",
            "Google Calendar authorization on a real account",
            "Play Store install/update on a tester account",
            "Korean date/time picker preserves the configured recurrence anchor timezone",
        ],
    }, ensure_ascii=False, indent=2),
    encoding="utf-8",
)

# Compare one and three real appointments in both week and month mode.
# Run after all previous emulator scenarios; clear only this isolated test installation.
try:
    adb("shell", "pm", "clear", APP)
    adb("shell", "monkey", "-p", APP, "1")
    time.sleep(22)
    device_clock = datetime.strptime(
        adb("shell", "date", "+%Y-%m-%dT%H:%M").decode().strip(), "%Y-%m-%dT%H:%M"
    )
    next_midnight = datetime.combine(device_clock.date() + timedelta(days=1), datetime.min.time())
    minutes_left = int((next_midnight - device_clock).total_seconds() // 60)
    if minutes_left < 16:
        raise RuntimeError("Too near device midnight to capture three future appointments")
    fixture_gap = max(5, min(40, (minutes_left - 8) // 4))
    for sample in (1, 2, 3):
        fixture = device_clock + timedelta(minutes=fixture_gap * sample)
        tap("일정 빠르게 추가")
        type_field("일정 제목", fixture.strftime("%Y-%m-%d") + "%s" + fixture.strftime("%H:%M") + f"%sTodayQA{sample}")
        require_screen("자동 인식")
        tap("일정 저장")
        if find("그대로 저장") is not None:
            tap("그대로 저장")
        time.sleep(4)
        return_from_native_save()
        if sample == 1:
            tap("달력", bottom=True)
            if find("일정 1건") is None:
                reveal_month_summary()
            require_screen("일정 1건")
            screenshot("23a-calendar-today-one", "selected today's calendar with one actual local event")
            if find("주간 일정") is None:
                adb("shell", "input", "swipe", "360", "380", "360", "1400", "500")
                time.sleep(2)
            tap_exact("주간 일정")
            tap_exact(day_label(device_clock.date(), 1))
            require_screen("하루 일정 닫기")
            require_screen("달력 일정 빠른 입력")
            require_screen("TodayQA1")
            tap_exact("목록으로 보기")
            require_screen("팝업으로 보기")
            tap_exact("팝업으로 보기")
            require_screen("하루 일정 닫기")
            require_screen("TodayQA1")
            tap_exact("목록으로 보기")
            require_screen("TodayQA1")
            screenshot("22a-calendar-week-one", "week with one real local appointment today")
            tap("홈", bottom=True)
    tap("달력", bottom=True)
    tap_exact("주간 일정")
    tap_exact(day_label(device_clock.date(), 3))
    require_screen("TodayQA1")
    screenshot("22b-calendar-week-three", "week with three real local appointments today")
    tap_exact("월간 일정")
    if find("선택 날짜 일정 목록으로 이동") is None:
        reveal_month_summary()
    for _ in range(4):
        if find("일정 3건") is not None:
            break
        time.sleep(2)
    if find("일정 3건") is None:
        raise RuntimeError("Calendar selected day does not show three real events")
    screenshot("23b-calendar-today-three", "selected today's calendar with three local appointments")
    # Exercise the new explicitly labelled selected-date jump, not an arbitrary swipe.
    tap("선택 날짜 일정 목록으로 이동")
    if find("TodayQA1") is None:
        raise RuntimeError("Selected-day agenda jump did not expose the first actual schedule")
    screenshot("23c-calendar-today-three-list", "three-item calendar agenda after the selected-day jump")

    # Stay in this disposable fixture. Two days ahead avoids today's overnight events.
    tap_exact("팝업으로 보기")
    tap_exact("다음 날짜")
    tap_exact("다음 날짜")
    require_screen("일정 0건")
    type_field("달력 일정 빠른 입력", "15:00%sInlineQA")
    require_screen("InlineQA")
    tap_exact("목록으로 보기")
    require_screen("InlineQA")
    tap_exact("팝업으로 보기")
    require_screen("InlineQA")
    tap_exact("저장")
    require_screen("일정 1건")
    require_screen("InlineQA")
    if find("입력 지우기") is not None:
        raise RuntimeError("Calendar saved row is still an uncommitted draft")
    tap_exact("하루 일정 닫기")
except (RuntimeError, subprocess.CalledProcessError, subprocess.TimeoutExpired, ValueError) as exc:
    WARNINGS.append(f"Populated calendar fixture: {exc}")


(OUT / "capture-manifest.json").write_text(
    json.dumps({
        "source": "Android 29 emulator, 720x1600 default and 640x1360 compact mode",
        "source_commit": SOURCE_COMMIT,
        "timezone": EMULATOR_TIMEZONE,
        "utc_offset": EMULATOR_UTC_OFFSET,
        "screens": REPORT,
        "warnings": WARNINGS,
    }, ensure_ascii=False, indent=2),
    encoding="utf-8",
)
for note in WARNINGS:
    print(f"Capture limitation: {note}")
