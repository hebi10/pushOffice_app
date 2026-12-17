import test from 'node:test';
import assert from 'node:assert/strict';
import { consentRecord, restoreConsent, writePrompt } from '../src/features/google/identity.ts';

const account={uid:'firebase-A',subject:'google-A',email:'private@example.test',connected:true,writeAllowed:true};
test('older calendar connections restore only read access',()=>{
  assert.deepEqual(restoreConsent(account,{...account}),{connected:true,writeAllowed:false});
  assert.deepEqual(restoreConsent(account,{...account,connected:false,writeConsentVersion:1}),
    {connected:false,writeAllowed:false});
});
test('write consent is account-specific and cannot survive read disconnection',()=>{
  const record=consentRecord(account);
  assert.equal(restoreConsent(account,record).writeAllowed,true);
  assert.equal(Object.hasOwn(record,'email'),false);
  for(const other of [{...account,uid:'firebase-B'},{...account,subject:'google-B'}])
    assert.deepEqual(restoreConsent(other,record),{connected:false,writeAllowed:false});
  for(const disabled of [{...account,connected:false},{...account,writeAllowed:false}])
    assert.equal(restoreConsent(account,consentRecord(disabled)).writeAllowed,false);
});
test('first write needs explicit permission, later writes recheck OAuth silently',()=>{
  const readOnly={...account,writeAllowed:false};
  assert.equal(writePrompt(readOnly,false),'blocked');
  assert.equal(writePrompt(readOnly,true),'interactive');
  assert.equal(writePrompt(account,false),'silent');
  assert.equal(writePrompt({...account,connected:false},true),'blocked');
});
