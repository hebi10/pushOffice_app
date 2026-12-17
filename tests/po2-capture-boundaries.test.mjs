import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('PO2 preview uses eight unique verified captures, excluding isolated examples', () => {
  const required = new Set([...read('tools/ui/verify_captures.py').matchAll(/^\s*"([^"]+\.png)",\s*$/gm)].map(m=>m[1]));
  const shots = [...read('tools/ui/build_store_refresh.py').matchAll(/^\s*\("([^"]+\.png)", "([^"]+\.png)"/gm)];
  assert.equal(shots.length, 8);
  assert.equal(new Set(shots.map(m=>m[1])).size, 8);
  assert.equal(new Set(shots.map(m=>m[2])).size, 8);
  assert.ok(required.size >= 70);
  for (const [,,name] of shots) {
    assert.ok(required.has(name), name);
    assert.doesNotMatch(name, /^(01-home|19)|inbox-preview|inbox-review|memo-editor/);
  }
  for (const name of ['19b-inbox-preview','19c-inbox-review','19d-inbox-time','19e-memo-editor']) {
    assert.ok(required.has(name+'.png'), name);
  }
});

test('PO2 existing approved Play file order remains bound to its dated manifest', () => {
  const approved=JSON.parse(read('store-assets/ko-KR/refresh-manifest-20261111.json'));
  const publisher=read('.github/ops/publish_play_store_refresh_20261111.py');
  const names=[...publisher.match(/EXPECTED_FILES = \(([^)]+)\)/)[1].matchAll(/"([^"]+\.png)"/g)].map(m=>m[1]);
  assert.equal(names.length, 8);
  assert.deepEqual(names,approved.screenshots.map(item=>item.name));
});

test('PO2 example mode is limited to screenshot QA and Google ID is passed to both builds', () => {
  const screenshots=read('.github/workflows/ui-screenshots.yml');
  const release=read('.github/workflows/android-release.yml');
  assert.match(screenshots,/EXPO_PUBLIC_INBOX_PREVIEW: '1'/);
  assert.doesNotMatch(release,/EXPO_PUBLIC_INBOX_PREVIEW/);
  for(const workflow of [screenshots,release]) {
    assert.match(workflow,/EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: \$\{\{ vars\.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID \}\}/);
  }
});

test('Expo Kotlin plugin markers can use the Central mirror without opening other marker groups',()=>{
  const script=read('.github/ci/kotlin-compiler-mirror.init.gradle');
  const blocked=new RegExp(script.match(/excludeModuleByRegex\('([^']+)', '.*gradle.*plugin'/)[1]);
  for (const id of ['compose','serialization']) {
    assert.equal(blocked.test('org.jetbrains.kotlin.plugin.'+id),false);
  }
  for (const group of ['com.android.application','expo','org.jetbrains.kotlin.plugin.compose.test','org.gradle']) {
    assert.equal(blocked.test(group),true);
  }
});
