import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const moduleRoot = 'modules/push-office-native/android';

for (const [workflow, runner] of [
  ['po-backup-pr-qa', 'run_po_backup_qa'],
  ['po-reminder-pr-qa', 'run_po_reminder_qa'],
  ['ui-native-instrumentation', 'run_mono_office_native_qa'],
  ['ui-12-08-android-matrix', 'run_mono_office_native_qa'],
]) {
  test(workflow + ' verifies XML coverage and keeps partial results on failure', () => {
    const yaml = read('.github/workflows/' + workflow + '.yml');
    const script = 'tools/ui/' + runner + '.sh';
    const targets = read(script).match(/testInstrumentationRunnerArguments\.class=([^\s]+)/)[1].split(',');
    const expected = new Set();
    for (const target of targets) {
      const [name, method] = target.split('#');
      const source = read(moduleRoot + '/src/androidTest/java/' + name.replaceAll('.', '/') + '.kt');
      const methods = [...source.matchAll(/@Test(?:\([^)]*\))?\s+fun\s+(\w+)\(/g)].map(match => match[1]);
      assert.ok(method ? methods.includes(method) : methods.length > 0, target);
      for (const testName of method ? [method] : methods) expected.add(name + '#' + testName);
    }
    const validation = yaml.indexOf('Require complete native instrumentation XML');
    assert.ok(yaml.includes('bash ' + script) && validation > yaml.indexOf('bash ' + script));
    const upload = yaml.slice(validation);
    const usesInventory = runner === 'run_mono_office_native_qa';
    const validator = usesInventory ? read('tools/ci/verify_native_xml.py') : upload;
    if (usesInventory) {
      assert.match(upload, /run: python3 tools\/ci\/verify_native_xml\.py\s/);
      const inventory = read('tools/ci/required_native_tests.txt').trim().split(/\r?\n/);
      assert.deepEqual(inventory.sort(), [...expected].sort(), 'Required methods differ from selected Kotlin tests');
      assert.match(validator, /missing = REQUIRED - names[\s\S]*if missing/);
    }
    assert.ok(validator.includes('len(names) < ' + expected.size), 'Expected test count changed for ' + runner);
    assert.match(validator, /root\.rglob\(['"]TEST-\*\.xml['"]\)/);
    assert.match(validator, /['"]failure['"], ['"]error['"], ['"]skipped['"][\s\S]*raise (?:SystemExit|ValueError)/);
    assert.match(upload, /if: always\(\)\s+uses: actions\/upload-artifact@v4/);
    for (const path of ['reports/androidTests/connected/**', 'outputs/androidTest-results/connected/**']) {
      assert.ok(upload.includes(moduleRoot + '/build/' + path));
      assert.ok(upload.includes('android/**/build/' + path));
    }
    assert.match(upload, /if-no-files-found: error/);
  });
}
