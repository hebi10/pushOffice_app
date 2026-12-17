import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { profileFor } from '../src/features/google/identity.ts';

const read = p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const provider={providerId:'google.com',uid:'google-42',email:'person@example.test',displayName:'테스트'};
const user={uid:'firebase-1',isAnonymous:false,emailVerified:true,providerData:[provider]};

test('final Android QA forwards only the Firebase web key and blocks an unconfigured capture build',()=>{
  const caller=read('.github/workflows/final-device-qa.yml');
  const captures=read('.github/workflows/ui-screenshots.yml');
  const key='EXPO_PUBLIC_FIREBASE_API_KEY';
  assert.doesNotMatch(caller,/secrets:\s*inherit/);
  assert.deepEqual(caller.match(/secrets\.\w+/g),['secrets.'+key]);
  assert.match(caller,/uses: \.\/\.github\/workflows\/ui-screenshots\.yml\s+secrets:\s+EXPO_PUBLIC_FIREBASE_API_KEY: \$\{\{ secrets\.EXPO_PUBLIC_FIREBASE_API_KEY \}\}/);
  assert.match(captures,/workflow_call:\s+secrets:\s+EXPO_PUBLIC_FIREBASE_API_KEY:\s+required: true/);
  const beforeBuild=captures.split('npx --no-install expo prebuild')[0];
  assert.match(beforeBuild,/for name in EXPO_PUBLIC_FIREBASE_API_KEY[^\n]*\n\s+test -n "\$\{!name:-\}" \|\| \{ echo "::error::Missing build setting \$name"; exit 1; \}/);
});

test('PO2 obtains the OpenID subject from Firebase’s Google provider only',()=>{
  const other={...provider,uid:'other',providerId:'password'};
  const profile=profileFor({...user,providerData:[other,provider]});
  assert.deepEqual(profile,{uid:'firebase-1',subject:'google-42',email:provider.email,name:'테스트'});
  assert.equal(profileFor({...user,providerData:[other]}),null);
});

test('PO2 never treats anonymous, signed-out or unverified Firebase users as Google accounts',()=>{
  for(const candidate of [null,{...user,isAnonymous:true},{...user,emailVerified:false},
    {...user,providerData:[{...provider,uid:''}]},{...user,providerData:[{...provider,email:null}]}]){
    assert.equal(profileFor(candidate),null);
  }
});

test('PO2 account restoration is gated on Firebase and does not replace legacy recovery',()=>{
  const service=read('src/features/google/session.ts');
  const lib=read('src/lib/firebase.ts');
  const legacy=read('src/features/storage/legacyRecovery.ts');
  assert.ok(lib.includes("app.name === '[DEFAULT]'"));
  assert.ok(lib.includes("const name = 'push-office-sign-in'"));
  assert.ok(lib.includes('initializeApp(config, name)'));
  assert.ok(legacy.includes('getFirebaseAuth()'));
  assert.ok(!legacy.includes('getSignInAuth'));
  assert.ok(service.includes('signInWithCredential(auth,GoogleAuthProvider.credential(idToken))'));
  assert.ok(service.includes('profileFor(auth.currentUser)'));
  assert.ok(service.includes('profile.uid!==consent.uid'));
  assert.ok(service.includes('await signOut(getSignInAuth())'));
  assert.doesNotMatch(service,/signInAnonymously|linkWithCredential|getFirebaseDb|PROFILE_KEY|JSON.stringify\(account\)/);
  for (const workflow of ['android-release','ui-screenshots','ui-validation']) {
    const source=read('.github/workflows/'+workflow+'.yml');
    assert.ok(source.includes('secrets.EXPO_PUBLIC_FIREBASE_API_KEY'));
    assert.ok(!source.includes('vars.EXPO_PUBLIC_FIREBASE_API_KEY'));
    if (workflow==='ui-validation') {
      const keyLines=source.split('\n').filter(line=>line.includes('secrets.EXPO_PUBLIC_FIREBASE_API_KEY'));
      assert.ok(keyLines.every(line=>line.includes("github.event_name == 'push' && github.ref == 'refs/heads/main' && secrets.")));
    }
    if (workflow==='android-release') assert.match(source,/if: inputs.mode == 'build'[\s\S]*Missing build setting/);
    for (const name of ['AUTH_DOMAIN','APP_ID','PROJECT_ID']) {
      assert.ok(source.includes('vars.EXPO_PUBLIC_FIREBASE_'+name));
    }
  }
});
