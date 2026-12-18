#!/usr/bin/env bash
set -euo pipefail
cd android
# The hosted runner exposes a hardware keyboard. Exercise the real soft keyboard as well.
entry_options=()
if [[ "${GITHUB_ACTIONS:-}" == true && "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" == 1 ]]; then
  adb shell settings put secure show_ime_with_hard_keyboard 1
  entry_options+=(-Pandroid.testInstrumentationRunnerArguments.requireEntryKeyboard=true)
fi
bash ../.github/ci/retry-gradle-resolution.sh ./gradlew -I ../.github/ci/kotlin-compiler-mirror.init.gradle \
  "${entry_options[@]}" \
  :push-office-native:connectedDebugAndroidTest \
  --no-daemon --max-workers=2 \
  '-Dorg.gradle.jvmargs=-Xmx3g -XX:MaxMetaspaceSize=1g' \
  -Pkotlin.compiler.execution.strategy=in-process \
  -PreactNativeArchitectures=x86_64 \
  -Pandroid.testInstrumentationRunnerArguments.class=expo.modules.pushoffice.LocalBackupCryptoDeviceTest,expo.modules.pushoffice.LocalBackupRestoreTest,expo.modules.pushoffice.ScheduleImportAtomicityTest,expo.modules.pushoffice.ScheduleCategoryMigrationTest,expo.modules.pushoffice.ScheduleRemindersDeviceTest,expo.modules.pushoffice.ScheduleOccurrencesDeviceTest,expo.modules.pushoffice.QuickEntryActivityUiTest
