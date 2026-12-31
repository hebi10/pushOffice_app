#!/usr/bin/env bash
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_EVENT_NAME:-}" == pull_request ]]
[[ "${GITHUB_REPOSITORY:-}" == hebi10/pushOffice_app && "${PO7_HEAD_REPO:-}" == "$GITHUB_REPOSITORY" ]]
[[ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" == 1 ]]
[[ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" == 35 ]]

classes=(
  InboxAttachmentDeviceTest InboxRetentionDeviceTest InboxStoreDeviceTest
  InboxDestinationDeviceTest InboxRoomWindowDeviceTest InboxRoomDatesDeviceTest
)
printf -v selector 'expo.modules.pushoffice.%s,' "${classes[@]}"
instrumentation=0
xml=0
screen=0
(
  cd android || exit 1
  bash ../.github/ci/retry-gradle-resolution.sh ./gradlew -I ../.github/ci/kotlin-compiler-mirror.init.gradle \
    :push-office-native:connectedDebugAndroidTest --no-daemon --max-workers=2 \
    '-Dorg.gradle.jvmargs=-Xmx3g -XX:MaxMetaspaceSize=1g' \
    -Pkotlin.compiler.execution.strategy=in-process -PreactNativeArchitectures=x86_64 \
    "-Pandroid.testInstrumentationRunnerArguments.class=${selector%,}"
) || instrumentation=$?

# A successful Gradle exit alone does not prove every requested method ran.
python3 - "${classes[@]}" >po7-report/instrumentation.txt 2>&1 <<'PY' || xml=$?
from pathlib import Path
import re
import sys
from xml.etree import ElementTree

module = Path('modules/push-office-native/android')
source = module / 'src/androidTest/java/expo/modules/pushoffice'
expected = set()
for cls in sys.argv[1:]:
    code = (source / f'{cls}.kt').read_text(encoding='utf-8')
    methods = re.findall(r'^\s*@Test\s+fun\s+(\w+)\s*\(', code, re.M)
    if not methods or len(methods) != len(re.findall(r'^\s*@Test\b', code, re.M)):
        raise SystemExit(f'Incomplete test inventory for {cls}')
    expected.update((f'expo.modules.pushoffice.{cls}', name) for name in methods)

if len(expected) < 32:
    raise SystemExit(f'Selected test inventory fell below the PO7 baseline: {len(expected)} of 32.')

actual = set()
failed = set()
for report in (module / 'build/outputs/androidTest-results/connected').rglob('TEST-*.xml'):
    for case in ElementTree.parse(report).iter('testcase'):
        name = case.attrib['classname'], case.attrib['name']
        actual.add(name)
        if any(case.find(tag) is not None for tag in ('failure', 'error', 'skipped')):
            failed.add(name)
print(f'Expected {len(expected)} device tests, observed {len(actual)}.')
if actual != expected or failed:
    raise SystemExit(f'Missing: {sorted(expected-actual)}. Unexpected: {sorted(actual-expected)}. Failed or skipped: {sorted(failed)}.')
PY
cat po7-report/instrumentation.txt

# Preserve independent UI evidence if an instrumentation assertion failed.
python3 tools/ui/inspect_room.py || screen=$?
printf 'Gradle=%s XML=%s UI=%s\n' "$instrumentation" "$xml" "$screen" | tee po7-report/status.txt
python3 - <<'PY' 2>&1 | tee po7-report/images.txt
from pathlib import Path
from PIL import Image

images = list(Path('po7-screen').rglob('*.png'))
if len(images) != 20 or any(path.name == 'failure.png' for path in images):
    raise SystemExit(f'Incomplete chat screen evidence: {len(images)} files.')
for path in images:
    with Image.open(path, formats=['PNG']) as image:
        image.verify()
print(f'Checked {len(images)} PNG files.')
PY
(( instrumentation == 0 && xml == 0 && screen == 0 ))
