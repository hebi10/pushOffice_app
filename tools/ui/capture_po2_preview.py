"""Read only the fresh CI emulator. No accounts, permissions or live notification fixtures."""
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
            if not any(label in node.get(k, "") for k in ("text", "content-desc")):
                continue
            x, y, right, lower = map(int, re.findall(r"-?\d+", node.get("bounds")))
            if x < right and y < lower and (not bottom or y > 1280):
                matches.append(((x + right) // 2, (y + lower) // 2))
        if matches:
            return max(matches, key=lambda point: point[1])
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
        tap("저장된 메모")
        capture("03-memos", "홈에서 메모로 저장한 내용")
        tap("달력", bottom=True)
        capture("04-calendar", "월간 일정")
        tap("마이", bottom=True)
        capture("05-my", "Google로 로그인")
        tap("설정", bottom=True)
        capture("06-settings", "알림 수집 및 필터")
        tap("홈", bottom=True)
        tap("예시로 체험")
        capture("07-home-example", "주간 미팅")
        tap("예시 알림 5건 정리")
        capture("08-review-example", "알림 정리 미리보기")
        complete = True
    except Exception:
        (OUT / "failure.png").write_bytes(adb("exec-out", "screencap", "-p"))
        raise
    finally:
        report = {"sha": sha, "complete": complete, "api": 29, "captures": CAPTURES}
        (OUT / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        if CAPTURES:
            sheet = Image.new("RGB", (1440, 1280), "#eeeeee")
            for index, record in enumerate(CAPTURES):
                with Image.open(OUT / (record["screen"] + ".png")) as original:
                    small = original.resize((360, 640), Image.Resampling.LANCZOS)
                    sheet.paste(small, ((index % 4) * 360, (index // 4) * 640))
            sheet.save(OUT / "comparison.png")


if __name__ == "__main__":
    main()
