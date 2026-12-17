import test from 'node:test';
import assert from 'node:assert/strict';
import { draftFor, payloadFor, saveEvent, listEvents, eventTimes, forSelection, readCalendars } from '../src/features/google/calendar.ts';

const event = { id:'local-42',title:'회의',startAt:{toMillis:()=>1704067200000},updatedAt:{toMillis:()=>1},repeatType:'none',
  anchorZone:'Asia/Seoul',sourceText:'excluded text',notes:'excluded notes',location:'excluded location' };
const draft = draftFor(event);
const data = payloadFor(draft);

test('inbox titles and unknown origins are never prefilled for transfer',()=>{
  for (const sources of [null,{ 'local-42':'메시지' }]) {
    const selected=forSelection(draft,sources);
    assert.equal(selected.title,'');
    assert.throws(()=>payloadFor(selected));
    assert.equal(payloadFor({...selected,title:'직접 입력'}).summary,'직접 입력');
  }
  assert.equal(forSelection(draft,{}).title,'회의');
});

test('a restored notification without the optional source map requires an explicit transfer title',()=>{
  for (const sourceText of ['', '  ', undefined]) {
    const local=draftFor({...event,sourceText,title:'원문이 들어간 제목'});
    const selected=forSelection(local,{});
    assert.equal(local.title,'원문이 들어간 제목');
    assert.equal(selected.title,'');
    assert.throws(()=>payloadFor(selected));
    assert.equal(payloadFor({...selected,title:'직접 입력'}).summary,'직접 입력');
  }
});

test('missing app calendar retains primary events without sending or creating anything',async()=>{
  for (const status of [404,410]) {
    const result=await readCalendars(async(method,path)=>{
      assert.equal(method,'GET');
      return path.startsWith('/calendars/primary/')?{status:200,value:{items:[{id:'p'}]}}:{status};
    },'2026-12-17','deleted');
    assert.deepEqual(result,{rows:[{calendar:'primary',event:{id:'p'}}],missing:true});
  }
  await assert.rejects(readCalendars(async()=>({status:404}),'2026-12-17','deleted'));
  await assert.rejects(readCalendars(async(_,path)=>path.includes('/primary/')
    ? {status:200,value:{}}:{status:503},'2026-12-17','temporary'));
});

test('calendar writes use only the approved title, times and zone',()=>{
  assert.deepEqual(data,{summary:'회의',start:{dateTime:'2024-01-01T00:00:00.000Z',timeZone:'Asia/Seoul'},
    end:{dateTime:'2024-01-01T01:00:00.000Z',timeZone:'Asia/Seoul'}});
  assert.equal(draftFor({...event,repeatType:'monthly'}),null);
  assert.throws(()=>payloadFor({...draft,title:'OTP 123456'}));
  assert.throws(()=>payloadFor({...draft,title:'출입 비밀번호'}));
  assert.equal(payloadFor({...draft,title:'회의 수정'}).summary,'회의 수정');
});

test('lost insert response and lost update response resolve to the same event',async()=>{
  const calls=[];
  const request=async(method,path)=>{
    calls.push([method,path]);
    if(method==='POST')return {status:409};
    return {status:200,value:{...data,id:'abcde',etag:'v2'}};
  };
  assert.equal(await saveEvent(request,'test','abcde',data), 'v2');
  assert.deepEqual(calls.map(c=>c[0]),['POST','GET']);
  assert.equal(await saveEvent(request,'test','abcde',data,'v1'),'v2');
  assert.deepEqual(calls.map(c=>c[0]),['POST','GET','GET']);
});

test('remote edits and deletions cannot be overwritten by retry',async()=>{
  for(const status of [200,404,410]){
    const request=async(method)=>{
      assert.equal(method,'GET');
      return {status,value:{...data,id:'abcde',summary:'other',etag:'v2'}};
    };
    await assert.rejects(saveEvent(request,'test','abcde',data,'v1'),/충돌/);
  }
});
test('updates pin the prior etag, never replace event details',async()=>{
  const request=async(method,path,payload,etag)=>{
    if(method==='GET')return {status:200,value:{...data,id:'abcde',summary:'old',etag:'v1'}};
    assert.equal(method,'PATCH');
    assert.equal(etag,'v1');
    assert.deepEqual(payload,data);
    return {status:200,value:{...data,id:'abcde',etag:'v2'}};
  };
  assert.equal(await saveEvent(request,'test','abcde',data,'v1'),'v2');
});

test('a remote edit during the patch is a conflict, not a successful sync',async()=>{
  const request=async(method)=>method==='GET'
    ? {status:200,value:{...data,id:'abcde',summary:'old',etag:'v1'}}
    : {status:412};
  await assert.rejects(saveEvent(request,'test','abcde',data,'v1'),/충돌/);
});

test('a week across month boundaries loads every page and reads all-day dates in device time',async()=>{
  const pages=[];
  const rows=await listEvents(async(method,path)=>{
    const query=new URL('https://example.com'+path).searchParams;
    pages.push(query);
    return {status:200,value:{items:[{id:String(pages.length)}],nextPageToken:pages.length===1?'next':undefined}};
  },'primary','2026-12-31');
  assert.equal(rows.length,2);
  assert.equal(pages[1].get('pageToken'),'next');
  assert.ok(Date.parse(pages[0].get('timeMax'))>new Date(2027,0,6).getTime());
  assert.ok(Date.parse(pages[0].get('timeMin'))<new Date(2026,10,25).getTime());
  assert.deepEqual(eventTimes({start:{date:'2026-12-31'},end:{date:'2027-01-01'}}),
    {start:new Date(2026,11,31).getTime(),end:new Date(2027,0,1).getTime(),allDay:true});
});
