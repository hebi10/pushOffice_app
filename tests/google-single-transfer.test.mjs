import assert from 'node:assert/strict';
import test from 'node:test';
import * as calendar from '../src/features/google/calendar.ts';

const local = {
  id:'event-a', userId:'local', type:'schedule', repeatType:'none', title:'로컬에서만 보이는 제목',
  startAt:{toMillis:()=>1704067200000}, updatedAt:{toMillis:()=>13}, anchorZone:'Asia/Seoul',
  sourceText:'입력 내용', notes:'기기 메모', location:'장소', meetingUrl:'https://example.test',
};

test('a single transfer can only target the selected, saved device event',()=>{
  assert.equal(typeof calendar.singleDraft,'function');
  for (const item of [undefined, null, {...local,id:'different'}, {...local,googleReadOnly:true},
    {...local,type:'memo'}, {...local,repeatType:'weekly'}, {...local,excludedStarts:[1704067200000]}]) {
    assert.equal(calendar.singleDraft(local.id,item),null);
  }
  assert.equal(calendar.singleDraft(local.id,local).id,'event-a');
});

test('the single-event form starts blank and sends only the new title and saved times',()=>{
  assert.equal(typeof calendar.singleDraft,'function');
  for (const sourceText of ['', undefined, local.sourceText]) {
    const draft=calendar.singleDraft('event-a',{...local,sourceText});
    assert.equal(draft.title,'');
    assert.equal(draft.revision,13);
    assert.throws(()=>calendar.payloadFor(draft));
    assert.throws(()=>calendar.payloadFor({...draft,title:'인증번호 123456'}));
    assert.deepEqual(calendar.payloadFor({...draft,title:'  새 제목  '}),{
      summary:'새 제목',
      start:{dateTime:'2024-01-01T00:00:00.000Z',timeZone:'Asia/Seoul'},
      end:{dateTime:'2024-01-01T01:00:00.000Z',timeZone:'Asia/Seoul'},
    });
  }
  assert.equal(local.title,'로컬에서만 보이는 제목');
});

test('one tap can fill a generic event title without using any saved notification text',()=>{
  const draft=calendar.singleDraft(local.id,local);
  const approved={connected:true,writeAllowed:true};
  assert.deepEqual(calendar.quickTitles,['회의','약속','예약','마감']);
  for (const label of calendar.quickTitles) {
    const step=calendar.singleTransferStep(approved,draft,label);
    assert.equal(step.kind,'send');
    assert.equal(calendar.payloadFor(step.draft).summary,label);
  }
  assert.equal(draft.title,'');
});

test('partially saved reviews expose only confirmed schedule IDs in review order',()=>{
  assert.equal(typeof calendar.savedScheduleIds,'function');
  const rows=[
    {id:'a',kind:'schedule'},{id:'b',kind:'memo'},{id:'c',kind:'schedule'},
    {id:'d',kind:'ignore'},{id:'e',kind:'schedule'},{id:'f',kind:'schedule'},
  ];
  const result={saved:['e','d','b','a','f'],failed:['c'],reminderFailed:true,
    scheduleIds:{e:'event-e',d:'wrong-d',b:'wrong-b',c:'wrong-c',a:'event-a',other:'wrong-other'}};
  assert.deepEqual([...calendar.savedScheduleIds(rows,result)],[['a','event-a'],['e','event-e']]);
  assert.deepEqual([...calendar.savedScheduleIds(rows,{...result,scheduleIds:undefined})],[]);
  assert.deepEqual([...calendar.savedScheduleIds(rows,{...result,saved:[]})],[]);
});

test('login, read access and write consent each require their own user action',()=>{
  assert.equal(typeof calendar.singleTransferStep,'function');
  const draft=calendar.singleDraft(local.id,local);
  const disconnected={connected:false,writeAllowed:false};
  const readOnly={connected:true,writeAllowed:false};
  const approved={connected:true,writeAllowed:true};
  const step=(account,title,accepted=false)=>calendar.singleTransferStep(account,draft,title,accepted);
  assert.deepEqual(step(null,'회의',true),{kind:'login'});
  assert.deepEqual(step(disconnected,'회의',true),{kind:'read'});
  assert.equal(step(readOnly,'   ').kind,'invalid');
  assert.equal(step(approved,'인증번호 123456').kind,'invalid');
  assert.deepEqual(step(readOnly,'회의'),{kind:'write'});
  const direct=step(approved,'  회의  ');
  assert.equal(direct.kind,'send');
  assert.equal(direct.draft.title,'회의');
  assert.equal(direct.draft.id,'event-a');
  assert.deepEqual(step(readOnly,'회의',true),direct);
  assert.equal(draft.title,'');
  // A later attempt still needs explicit consent after declining or stopping writes.
  assert.deepEqual(step(readOnly,'회의'),{kind:'write'});
});

test('review and detail offer retries for pending IDs and updates only on the active calendar',()=>{
  assert.equal(typeof calendar.transferActions,'function');
  const registry={links:[{local:'a'},{local:'b'}],pending:['b','c']};
  assert.deepEqual([...calendar.transferActions(true,registry)],[['a','update'],['b','retry'],['c','retry']]);
  assert.deepEqual([...calendar.transferActions(false,registry)],[]);
  assert.deepEqual([...calendar.transferActions(true,{...registry,missing:true})],[['b','retry'],['c','retry']]);
});
