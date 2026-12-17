"""Exercise a fresh CI emulator. No accounts, permissions or live notification fixtures."""
import hashlib
import io
import json
import os
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

from PIL import Image

APP = "com.hebi96.pushOffice_app"
APK = Path("android/app/build/outputs/apk/release/app-release.apk")
OUT = Path("po2-preview")
CAPTURES = []


def adb(*args):
    return subprocess.check_output(["adb", *args], timeout=60)


def locate(label, bottom=False, timeout=20):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            adb("shell", "uiautomator", "dump", "/sdcard/po2.xml")
            tree = ET.fromstring(adb("exec-out", "cat", "/sdcard/po2.xml"))
        except (ET.ParseError, subprocess.CalledProcessError):
            time.sleep(1)
            continue
        matches = []
        for node in tree.iter("node"):
            if node.get("package") != APP:
                continue
            labels = (node.get("text", ""), node.get("content-desc", ""))
            if not any(label in value for value in labels):
                continue
            x, y, right, lower = map(int, re.findall(r"-?\d+", node.get("bounds")))
            if x < right and y < lower and (not bottom or y > 1280):
                matches.append((label in labels, node.get("clickable") == "true", (x + right) // 2, (y + lower) // 2))
        if matches:
            # Filter chips share names with badges on cards. Prefer the exact button.
            return max(matches, key=lambda m: (m[0], m[1], m[3]))[2:]
        time.sleep(0.5)
    raise RuntimeError("Missing app control: " + label)


def tap(label, bottom=False):
    x, y = locate(label, bottom)
    adb("shell", "input", "tap", str(x), str(y))
    time.sleep(1)


def capture(name, label):
    if label:
        locate(label, timeout=45 if not CAPTURES else 20)
    time.sleep(0.6)
    raw = adb("exec-out", "screencap", "-p")
    with Image.open(io.BytesIO(raw)) as image:
        if image.format != "PNG" or image.size != (900, 1600):
            raise RuntimeError("Unexpected Android capture size or format")
        image.verify()
    (OUT / (name + ".png")).write_bytes(raw)
    CAPTURES.append({"screen": name, "expected": label, "sha256": hashlib.sha256(raw).hexdigest()})
    print("Captured", name, flush=True)


def check_picker():
    picker = "알림을 읽을 앱 선택"
    tap(picker)
    capture("06a-picker-light", "전체 선택")
    tap("전체 선택")
    tap("닫기")
    tap("테마 설정")
    tap("어두운 테마")
    time.sleep(5)
    tap(picker)
    capture("06b-picker-dark", "총 0개 선택")
    tap("전체 선택")
    capture("06c-picker-all", "전체 해제")
    # locate() updates the hierarchy before every screenshot.
    tree = ET.fromstring(adb("exec-out", "cat", "/sdcard/po2.xml"))
    total = int(re.search(r"총 (\d+)개 선택", ET.tostring(tree, encoding="unicode"))[1])
    if total < 2:
        raise RuntimeError("Bulk selection did not include the installed apps")
    tap("앱 검색")
    adb("shell", "input", "text", "com.android.settings")
    locate("검색 결과 1개 중 1개 선택")
    tap("결과 해제")
    remaining = f"총 {total - 1}개 선택"
    capture("06d-picker-filtered", remaining)
    tree = ET.fromstring(adb("exec-out", "cat", "/sdcard/po2.xml"))
    if not any(node.get("package") == APP and node.get("class") == "android.widget.Switch"
               and node.get("checked") == "false" for node in tree.iter("node")):
        raise RuntimeError("The unchecked search result must be visible above the keyboard")
    tap("저장")
    tap(picker)
    locate(remaining)
    tap("전체 해제")
    locate("총 0개 선택")
    tap("저장")
    tap("테마 설정")
    tap("밝은 테마")
    time.sleep(5)


def main():
    sha = os.environ["PREVIEW_SHA"]
    if (os.environ.get("GITHUB_ACTIONS") != "true" or not re.fullmatch("[a-f0-9]{40}", sha)
            or adb("shell", "getprop", "ro.kernel.qemu").strip() != b"1"):
        raise RuntimeError("Use the isolated preview emulator only")
    OUT.mkdir(exist_ok=True)
    complete = False
    try:
        adb("install", str(APK))
        adb("shell", "wm", "size", "900x1600")
        adb("shell", "wm", "density", "360")
        adb("shell", "monkey", "-p", APP, "1")
        capture("01-home-empty", "알림 접근이 꺼져 있어요")
        tap("앱 구분", bottom=True)
        capture("02-apps", "보관 중인 알림이 없어요.")
        tap("예시 앱 보기")
        capture("02b-app-groups", "미정리 2")
        tap("예시 앱 닫기")
        tap("저장된 메모")
        capture("03-memos", "홈에서 메모로 저장한 내용")
        tap("달력", bottom=True)
        capture("04-calendar", "월간 일정")
        tap("마이", bottom=True)
        capture("05-my", "Google로 로그인")
        tap("Google로 로그인")
        capture("05b-login-consent", "동의하고 로그인")
        tap("기기에서만 사용")
        locate("Google로 로그인")
        tap("설정", bottom=True)
        capture("06-settings", "알림 수집 및 필터")
        check_picker()
        tap("홈", bottom=True)
        tap("예시로 체험")
        capture("07-home-example", "주간 미팅")
        tap("메모 후보")
        capture("07b-filtered", "메모 후보 2건 한 번에 정리")
        tap("전체")
        tap("예시 알림 5건 정리")
        capture("08-review-example", "알림 정리 미리보기")
        tap("항공편 탑승 수속 유형 변경")
        capture("09-review-time", "시간 (24시간제)")
        if len(CAPTURES) != 16 or len({row["sha256"] for row in CAPTURES}) != 16:
            raise RuntimeError("Each of the sixteen Android screens needs distinct evidence")
        complete = True
    except Exception:
        (OUT / "failure.png").write_bytes(adb("exec-out", "screencap", "-p"))
        raise
    finally:
        report = {"sha": sha, "complete": complete, "api": 29, "captures": CAPTURES}
        (OUT / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        if CAPTURES:
            sheet = Image.new("RGB", (1440, 640 * ((len(CAPTURES) + 3) // 4)), "#eeeeee")
            for index, record in enumerate(CAPTURES):
                with Image.open(OUT / (record["screen"] + ".png")) as original:
                    small = original.resize((360, 640), Image.Resampling.LANCZOS)
                    sheet.paste(small, ((index % 4) * 360, (index // 4) * 640))
            sheet.save(OUT / "comparison.png")


if __name__ == "__main__":
    main()
