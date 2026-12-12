#!/usr/bin/env bash
set -euo pipefail
cd android
classes='expo.modules.pushoffice.ScheduleWidgetViewsTest,expo.modules.pushoffice.QuickEntryActivityUiTest,expo.modules.pushoffice.NotiAi01PersistenceTest,expo.modules.pushoffice.LocalBackupRestoreTest,expo.modules.pushoffice.DailyWeeklyPersistenceTest,expo.modules.pushoffice.ScheduleExtrasMigrationTest,expo.modules.pushoffice.ScheduleCategoryMigrationTest,expo.modules.pushoffice.ReminderSchedulerRecoveryTest,expo.modules.pushoffice.ScheduleRemindersDeviceTest,expo.modules.pushoffice.ScheduleOccurrencesDeviceTest,expo.modules.pushoffice.ShareTextDeviceTest,expo.modules.pushoffice.LocalBackupCryptoDeviceTest,expo.modules.pushoffice.NotificationDestinationTest,expo.modules.pushoffice.ScheduleImportAtomicityTest'
gradle_status=0
bash ../.github/ci/retry-gradle-resolution.sh ./gradlew -I ../.github/ci/kotlin-compiler-mirror.init.gradle \
  :push-office-native:connectedDebugAndroidTest \
  --no-daemon --max-workers=2 \
  '-Dorg.gradle.jvmargs=-Xmx3g -XX:MaxMetaspaceSize=1g' \
  -Pkotlin.compiler.execution.strategy=in-process \
  -PreactNativeArchitectures=x86_64 \
  "-Pandroid.testInstrumentationRunnerArguments.class=$classes" || gradle_status=$?
verification_status=0
python3 ../tools/ui/verify_instrumentation.py "$classes" || verification_status=$?
if (( gradle_status )); then exit "$gradle_status"; fi
exit "$verification_status"
