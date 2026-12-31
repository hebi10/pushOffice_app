"""Drive the installed debug APK on a fresh hosted emulator with a synthetic inbox only."""

import hashlib
import io
import json
import os
import re
import sqlite3
import subprocess
import time
import urllib.request
import xml.etree.ElementTree as ET
from contextlib import closing, contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

from PIL import Image

APP = "com.hebi96.pushOffice_app"
LISTENER = APP + "/expo.modules.pushoffice.ScheduleNotificationListener"
APK = Path("android/app/build/outputs/apk/debug/app-debug.apk")
OUT = Path("po7-screen")
DB = "databases/push_office_local.db"
SOURCE = "연습 메신저"
ROOM = "주간 회의방"
ROOM_ROWS = 151
ARCHIVE_ROWS = 100000
COUNT_LABEL = f"전체 {ROOM_ROWS}건"
WIDTH, HEIGHT, DENSITY = 900, 2100, 420  # 343 dp, narrow layout
REPORT = {"complete": False, "synthetic": True, "captures": [], "scroll": [], "scrollJumps": []}


class CheckFailed(Exception):
    """Only fixed test diagnostics are suitable for an uploaded artifact."""


def require(condition, message):
    if not condition:
        raise CheckFailed(message)


def adb(*args, data=None):
    return subprocess.run(["adb", "-s", REPORT["device"], *map(str, args)], input=data,
                          capture_output=True, check=True, timeout=75).stdout


def verify_runner():
    for key, expected in (("GITHUB_ACTIONS", "true"), ("RUNNER_OS", "Linux"),
                          ("GITHUB_EVENT_NAME", "pull_request"),
                          ("GITHUB_REPOSITORY", "hebi10/pushOffice_app"), ("PO7_HEAD_REPO", "hebi10/pushOffice_app")):
        require(os.environ.get(key) == expected, "Restricted to hosted PO7 verification")
    require(os.getenv("RUNNER_ENVIRONMENT", os.getenv("PO7_RUNNER_ENVIRONMENT")) == "github-hosted",
            "Hosted runner required")


def verify_device():
    sha = os.environ["PREVIEW_SHA"]
    require(re.fullmatch("[0-9a-f]{40}", sha) and subprocess.check_output(
        ["git", "rev-parse", "HEAD"], text=True).strip() == sha, "Unexpected revision")
    devices = subprocess.check_output(["adb", "devices"], text=True, timeout=20).strip().splitlines()[1:]
    require(len(devices) == 1 and re.fullmatch(r"emulator-\d+\s+device", devices[0]),
            "One isolated emulator is required")
    REPORT.update(sha=sha, device=devices[0].split()[0], api=35, widthDp=WIDTH * 160 // DENSITY)
    for key, value in (("ro.kernel.qemu", b"1"), ("ro.build.version.sdk", b"35"),
                       ("ro.product.cpu.abi", b"x86_64")):
        require(adb("shell", "getprop", key).strip() == value, "Unexpected emulator configuration")
    require(adb("shell", "date", "+%z").strip() == b"+0900", "Expected the Seoul timezone")
    require(APK.is_file() and not adb("shell", "pm", "list", "packages", APP).strip(),
            "Only a new debug installation may be seeded")


@contextmanager
def metro():
    # Expo SDK 54 rejects --offline and --localhost together. Its offline switch sets EXPO_OFFLINE.
    env = dict(os.environ, EXPO_OFFLINE="1", EXPO_NO_DOTENV="1", EXPO_NO_TELEMETRY="1", CI="1")
    with subprocess.Popen(["node", "--dns-result-order=ipv4first", "node_modules/expo/bin/cli",
                           "start", "--dev-client", "--localhost",
                           "--no-dev", "--port", "8081", "--max-workers", "2"], env=env,
                          stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT) as server:
        try:
            for _ in range(60):
                require(server.poll() is None, "Metro exited during startup")
                try:
                    with urllib.request.urlopen("http://127.0.0.1:8081/status", timeout=2) as response:
                        if b"packager-status:running" in response.read():
                            break
                except OSError:
                    pass
                time.sleep(1)
            else:
                raise CheckFailed("Metro did not become ready")
            adb("reverse", "tcp:8081", "tcp:8081")
            try:
                yield
            finally:
                adb("reverse", "--remove", "tcp:8081")
        finally:
            if server.poll() is None:
                server.terminate()


def launch():
    # A bare MainActivity intent opens the Expo development launcher on a fresh debug install.
    # Close only the SDK's developer menu, leaving the app's own dialogs untouched.
    adb("shell", "am", "start", "-W", "-n", APP + "/.MainActivity", "-a", "android.intent.action.VIEW",
        "-d", "pushofficeapp://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081",
        "--ez", "EXDevMenuDisableAutoLaunch", "true")


def write_private(path, data):
    # run-as is Android's own debuggable-app interface, scoped to this fresh install.
    echoed = adb("shell", "-T", "run-as", APP, "tee", path, data=data)
    require(echoed == data, "Test fixture write was incomplete")


def seed():
    # The first launch created the production schema. Never operate on an existing user's DB.
    adb("shell", "am", "force-stop", APP)
    files = adb("shell", "run-as", APP, "ls", "databases").split()
    if b"push_office_local.db-wal" in files:
        require(not adb("exec-out", "run-as", APP, "cat", DB + "-wal"), "Pending writes to the new database")
    local = Path(os.environ["RUNNER_TEMP"]) / "po7-room.db"
    with local.open("xb") as target:
        target.write(adb("exec-out", "run-as", APP, "cat", DB))
    today = datetime.fromtimestamp(int(adb("shell", "date", "+%s")), timezone(timedelta(hours=9)))
    # Use only synthetic dates within the displayed month.
    first = today.replace(day=max(1, min(15, today.day - 5)), hour=10, minute=0, second=0, microsecond=0)
    with closing(sqlite3.connect(local)) as db:
        for table in ("schedules", "inbox_items", "inbox_photos", "inbox_memos"):
            require(db.execute(f"SELECT count(*) FROM {table}").fetchone()[0] == 0, "Expected empty app tables")
        db.execute("PRAGMA journal_mode=DELETE")
        for n in range(1, ROOM_ROWS + 1):
            received = first + timedelta(days=(n - 1) // 30, minutes=n)
            body = f"자료 확인 R{n:03}" + (" meeting" if n in (3, 31, 89) else "")
            db.execute("""INSERT INTO inbox_items
                (id,fingerprint,sourceApp,packageName,title,body,receivedAt,kind,suggestedTitle,
                 state,roomKey,roomName) VALUES(?,?,?,'kr.example.roomdemo','테스트',?,?,'memo','',?,'demo',?)""",
                (f"item-{n}", f"synthetic-{n}", SOURCE, body, int(received.timestamp() * 1000),
                 "pending" if n == 46 else "ignore", ROOM))
            if n in (31, 89):
                asset = "calendar" if n == 31 else "home"
                photo = Path(f"assets/images/illustration-{asset}.jpg").read_bytes()
                db.execute("INSERT INTO inbox_photos(id,jpeg) VALUES(?,?)", (f"item-{n}", photo))
        # Keep the target room deterministic while exercising the app with 100,000 archived rows.
        db.execute("""WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<?)
            INSERT INTO inbox_items(id,fingerprint,sourceApp,packageName,title,body,receivedAt,kind,
              suggestedTitle,state)
            SELECT 'old-'||i, 'archive-'||i, '연습 일반 앱', 'kr.example.archive', '기록',
              '이전 기록 '||i, ?-i, 'memo', '', 'ignore' FROM seq""",
                   (ARCHIVE_ROWS - ROOM_ROWS, int(first.timestamp() * 1000)))
        db.commit()
        require(db.execute("SELECT count(*),sum(hasImage) FROM inbox_items").fetchone() == (ARCHIVE_ROWS, 2),
                "Archive triggers or test data missing")
    write_private(DB, local.read_bytes())
    adb("shell", "run-as", APP, "mkdir", "-p", "shared_prefs")
    # This fixture tests reading a previously configured archive, not the consent flow.
    write_private("shared_prefs/push_office_inbox_v1.xml", b"""<map>
        <string name="session">po7-test</string>
        <set name="packages"><string>kr.example.roomdemo</string><string>kr.example.archive</string></set>
        <long name="since" value="0"/><int name="days" value="90"/>
        <boolean name="optionsConfirmed" value="true"/>
        <boolean name="preferredImages" value="true"/><boolean name="preferredConversations" value="true"/>
        </map>""")
    REPORT.update(archiveRows=ARCHIVE_ROWS, rows=ROOM_ROWS, photos=2, firstDate=first.date().isoformat())
    return first.date()


def screen():
    try:
        result = adb("shell", "uiautomator", "dump", "/sdcard/po7-room.xml")
        if b"dumped" not in result.lower():
            return []  # uiautomator may return success on timeout while leaving a stale file.
        root = ET.fromstring(adb("exec-out", "cat", "/sdcard/po7-room.xml"))
    except (subprocess.CalledProcessError, ET.ParseError):
        return []
    return [node for node in root.iter("node") if node.get("package") == APP]


def labels(node):
    return (node.get("text", "").strip(), node.get("content-desc", "").strip())


def find(nodes, label, *, part=False, bottom=False, edit=False, day=None):
    matches = []
    for node in nodes:
        if edit and node.get("class") != "android.widget.EditText":
            continue
        values = labels(node)
        exact = label in values
        if day:
            # PeriodDay exposes a full weekday/date description and an ISO test ID.
            match = node.get("resource-id", "").endswith("day_" + day.isoformat()) or any(
                re.search(rf"(?<!\d){day.day}\s+{day.month}월\s+{day.year}\b", value) for value in values)
        elif edit:
            match = "제목 또는 내용" in values or node.get("hint") == "제목 또는 내용"
        else:
            match = part and any(label in value for value in values)
        if not (exact or match):
            continue
        x, y, right, lower = map(int, re.findall(r"-?\d+", node.get("bounds")))
        if x >= right or y >= lower or (bottom and y < HEIGHT * 0.8):
            continue
        matches.append((exact, node.get("clickable") == "true", (x + right) // 2, (y + lower) // 2))
    return max(matches)[2:] if matches else None


def locate(label, timeout=18, **options):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        point = find(screen(), label, **options)
        if point:
            return point
        time.sleep(0.4)
    raise CheckFailed("Missing app control: " + label)


def tap(label, **options):
    adb("shell", "input", "tap", *locate(label, **options))
    time.sleep(0.45)


def capture(name, expected, **options):
    locate(expected, **options)
    time.sleep(0.35)
    raw = adb("exec-out", "screencap", "-p")
    with Image.open(io.BytesIO(raw), formats=["PNG"]) as image:
        require(image.size == (WIDTH, HEIGHT), "Unexpected capture dimensions")
        image.verify()
    (OUT / f"{name}.png").write_bytes(raw)
    REPORT["captures"].append({"name": name, "expected": expected, "size": [WIDTH, HEIGHT],
                               "sha256": hashlib.sha256(raw).hexdigest()})
    print("Verified", name, flush=True)


def scroll_to_row(older, target, evidence):
    action = "older" if older else "newer"
    REPORT["stage"] = evidence
    swipes = 0
    previous = []
    for _ in range(48):
        nodes = screen()
        if not nodes:
            time.sleep(0.4)
            continue
        require(find(nodes, "사진 모아보기"), "Lost the chat while scrolling")
        contents = [value for node in nodes for value in labels(node)]
        require(not any(label in value for label in ("이전 대화 보기", "더 최근 대화 보기", "대화 다시 시도")
                        for value in contents), "Manual loading or retry appeared")
        rows = sorted({int(n) for value in contents for n in re.findall(r"R(\d{3})", value)
                       if find(nodes, "R" + n, part=True)})
        if not rows:
            # Re-read the same position so each comparison spans exactly one swipe.
            time.sleep(0.4)
            continue
        sample = {"stage": evidence, "direction": action, "swipes": swipes, "visible": rows}
        REPORT["scroll"].append(sample)
        if previous:
            # Count only unseen rows strictly between the two visible ranges, in either direction.
            skipped = max(0, previous[0] - rows[-1] - 1, rows[0] - previous[-1] - 1)
            limit = max(8, len(previous), len(rows))
            sample.update(skippedRows=skipped, allowedRows=limit)
            if skipped > limit:
                REPORT["scrollJumps"].append({**sample, "previousVisible": previous})
        previous = rows
        if swipes and ((older and rows[0] <= target) or (not older and rows[-1] >= target)):
            require(find(nodes, COUNT_LABEL), "The room count changed while scrolling")
            row = rows[0] if older else rows[-1]
            capture(evidence, f"R{row:03}", part=True)
            return
        start, end = (550, 1650) if older else (1650, 550)
        adb("shell", "input", "swipe", 500, start, 500, end, 350)
        swipes += 1
        time.sleep(0.65)
    raise CheckFailed("Did not reach the expected row: " + action)


def memory_kb():
    output = adb("shell", "dumpsys", "meminfo", APP).decode(errors="replace")
    total = re.search(r"TOTAL PSS:\s*([\d,]+)", output)
    require(total is not None, "No app memory measurement")
    return int(total[1].replace(",", ""))


def inspect(first):
    REPORT["stage"] = "app and room"
    locate("R046", part=True, timeout=90)
    tap("앱 구분", bottom=True, part=True)
    tap(SOURCE, part=True)
    capture("01-rooms", ROOM, part=True)
    REPORT["initialPssKb"] = memory_kb()
    start = time.monotonic()
    tap(ROOM, part=True)
    locate(f"R{ROOM_ROWS:03}", part=True)
    REPORT["roomOpenWithAutomationMs"] = round((time.monotonic() - start) * 1000)
    capture("02-latest", COUNT_LABEL)
    # Go one full page past the 100-row memory limit, then reload the discarded end.
    scroll_to_row(True, 25, "03-older")
    scroll_to_row(False, 145, "03b-return-to-latest")

    REPORT["stage"] = "jump from home"
    tap("홈", bottom=True, part=True)
    tap("R046", part=True)
    locate("사진 모아보기")
    capture("04-middle", "R046", part=True)
    scroll_to_row(False, 65, "05-newer")

    REPORT["stage"] = "single day"
    tap("검색")
    tap("날짜 선택")
    locate("알림 수신일")
    tap(str(first.day), day=first)
    selected = f"{first.year}년 {first.month}월 {first.day}일"
    capture("06-day", selected)
    tap("적용")
    locate("R030", part=True)
    capture("07-day-results", "검색 결과 30건")

    REPORT["stage"] = "date range"
    tap("수신일 변경, " + selected)
    tap("기간")
    tap(str(first.day), day=first)
    end = first + timedelta(days=1)
    tap(str(end.day), day=end)
    period = selected + f" ~ {end.month}월 {end.day}일"
    capture("08-period", period)
    tap("적용")
    locate("R060", part=True)
    capture("09-period-results", "검색 결과 60건")

    REPORT["stage"] = "keyword and photos"
    tap("알림 검색", edit=True)
    adb("shell", "input", "text", "meeting")
    adb("shell", "input", "keyevent", "KEYCODE_ENTER")
    locate("R031 meeting", part=True)
    capture("10-keyword", "검색 결과 2건")
    tap("사진 모아보기")
    locate("알림 사진 확대")
    capture("11-photos", "사진 검색 결과 1건")
    tap("알림 사진 확대")
    capture("12-viewer", "갤러리에 저장")
    tap("사진 닫기")
    REPORT["stage"] = "no matching photo and clearing only the dates"
    tap("수신일 변경, " + period)
    tap("하루")
    tap(str(first.day), day=first)
    tap("적용")
    locate("사진 검색 결과 0건")
    capture("12b-empty", "선택한 날짜에 조건과 맞는 알림이 없어요.", part=True)
    tap("날짜 해제")
    locate("날짜 선택")
    locate("R089 meeting", part=True)
    capture("13-remove-date", "사진 검색 결과 2건")
    tap("사진 모아보기")
    capture("14-keyword-only", "검색 결과 3건")
    tap("검색 닫기")
    locate(COUNT_LABEL)
    REPORT["finalPssKb"] = memory_kb()
    REPORT["scenarioWithAutomationMs"] = round((time.monotonic() - start) * 1000)
    tap("홈", bottom=True, part=True)
    locate("R046", part=True)
    tap("앱 구분", bottom=True, part=True)
    locate(COUNT_LABEL)

    REPORT["stage"] = "dark theme"
    tap("설정", bottom=True, part=True)
    tap("테마 설정", part=True)
    tap("어두운 테마", part=True)
    locate("어둡게", part=True)
    tap("앱 구분", bottom=True, part=True)
    capture("15-room-dark", COUNT_LABEL)
    tap("검색")
    tap("날짜 선택")
    capture("16-picker-dark", "알림 수신일")
    tap("취소")
    locate("날짜 선택")

    REPORT["stage"] = "large font"
    before = adb("shell", "settings", "get", "system", "font_scale").strip().decode()
    if before == "null":  # An unset scale on a fresh emulator uses the system default.
        before = "1.0"
    require(re.fullmatch(r"\d+(\.\d+)?", before), "Expected an initial font scale")
    try:
        adb("shell", "settings", "put", "system", "font_scale", "1.3")
        require(adb("shell", "settings", "get", "system", "font_scale").strip() == b"1.3",
                "Large system font was not applied")
        adb("shell", "am", "force-stop", APP)
        launch()
        locate("R046", part=True, timeout=90)
        tap("R046", part=True)
        locate("사진 모아보기")
        tap("검색")
        capture("17-search-large-font", "날짜 선택")
        tap("날짜 선택")
        capture("18-picker-large-font", "알림 수신일")
        tap("닫기")
        locate("날짜 선택")
    finally:
        adb("shell", "settings", "put", "system", "font_scale", before)


def main():
    verify_runner()
    OUT.mkdir(exist_ok=True)
    try:
        REPORT["stage"] = "revision and isolated emulator"
        verify_device()
        REPORT["stage"] = "debug installation"
        adb("install", "-t", APK)
        adb("shell", "run-as", APP, "id", "-u")
        adb("shell", "wm", "size", f"{WIDTH}x{HEIGHT}")
        adb("shell", "wm", "density", DENSITY)
        REPORT["stage"] = "Metro and schema initialization"
        with metro():
            launch()
            locate("알림 접근이 꺼져 있어요", timeout=120, part=True)
            REPORT["stage"] = "seed empty test archive"
            first = seed()
            REPORT["stage"] = "standard listener access"
            adb("shell", "cmd", "notification", "allow_listener", LISTENER)
            try:
                launch()
                inspect(first)
            finally:
                adb("shell", "cmd", "notification", "disallow_listener", LISTENER)
        # Finish the independent screen checks and cleanup before rejecting a jump.
        REPORT["stage"] = "scroll continuity"
        require(not REPORT["scrollJumps"], "Skipped more than one screen in a swipe. See scrollJumps.")
        REPORT.update(complete=True, stage="done")
    except Exception as exc:
        # Never upload raw logs, the database, configuration or a different app's screen.
        REPORT["failure"] = str(exc) if isinstance(exc, CheckFailed) else type(exc).__name__
        print("Failed", REPORT["stage"], REPORT["failure"], flush=True)
        try:
            if REPORT["stage"] not in ("revision and isolated emulator", "scroll continuity") and screen():
                (OUT / "failure.png").write_bytes(adb("exec-out", "screencap", "-p"))
        except (subprocess.SubprocessError, OSError):
            pass
        raise SystemExit(1) from None
    finally:
        (OUT / "report.json").write_text(json.dumps(REPORT, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
