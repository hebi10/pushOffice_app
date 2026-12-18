import assert from 'node:assert/strict';
import test from 'node:test';
import * as inboxReview from '../src/features/inbox/review.ts';
import { draftFor, selectedChoices, parseStart, groupByPackage } from '../src/features/inbox/review.ts';

const now = new Date(2026,11,17,10).getTime();

test('home removes only the visible app prefix, never the accessible name or original title',()=>{
  assert.equal(typeof inboxReview.homeCardHeader,'function');
  const item={sourceApp:'메신저',title:'기획팀 회의',icon:null,hasImage:false};
  assert.deepEqual(inboxReview.homeCardHeader(item),
    {title:'기획팀 회의', initial:'메', label:'메신저, 기획팀 회의'});
  assert.equal(inboxReview.homeCardHeader({...item,title:'   '}).title,'제목 없는 알림');
  assert.equal(inboxReview.homeCardHeader({...item,title:'',hasImage:true}).title,'사진');
  assert.equal(inboxReview.homeCardHeader({...item,title:'메신저 행사'}).title,'메신저 행사');
});
const meeting = {id:'meeting', title:'회의', body:'내일 3시', kind:'schedule', startAt:now+3600000, state:'pending'};
const flight = {...meeting,id:'flight',title:'탑승',startAt:null};
const link = {...flight,id:'link',kind:'memo'};
const hello = {...link,id:'hi',kind:'ignore'};
const later = {...link,id:'notice'};

test('home restores supported page sizes only, clamps shrinking pages, and exposes the last partial page',()=>{
  for (const value of [null, '', '0', '40', '1.5', 'invalid']) assert.equal(inboxReview.readPageSize(value),30);
  for (const size of [10,30,50,100,200]) {
    assert.equal(inboxReview.readPageSize(String(size)),size);
    assert.deepEqual(inboxReview.pageRange(2*size+1,9,size),{page:3,pages:3,start:2*size+1,end:2*size+1});
    assert.deepEqual(inboxReview.pageRange(size,2,size),{page:1,pages:1,start:1,end:size});
  }
  assert.deepEqual(inboxReview.pageRange(0,1,30),{page:1,pages:1,start:0,end:0});
});

test('review holds incomplete dates, separates explicit ignore from deferred rows and never picks up later arrivals',()=>{
  const drafts = [meeting,flight,link,hello,later].map(item=>draftFor(item,now));
  assert.deepEqual(selectedChoices(drafts,now).map(x=>x.id),['meeting','link','hi','notice']);
  drafts[1].startAt=parseStart('2027-01-15','15:30');
  drafts[1].checked=true;
  drafts[4].checked=false;
  assert.deepEqual(selectedChoices(drafts,now).map(x=>x.kind),['schedule','schedule','memo','ignore']);
  drafts[0].startAt=null;
  drafts[3].checked=false;
  assert.deepEqual(selectedChoices(drafts,now).map(x=>x.id),['flight','link']);
});

test('reject nonexistent calendar dates, rolled hours, past times and empty titles',()=>{
  assert.equal(parseStart('2027-02-29','13:30'),null);
  assert.equal(parseStart('2028-02-29','24:00'),null);
  assert.equal(parseStart('2028-02-29','09:05'),new Date(2028,1,29,9,5).getTime());
  assert.deepEqual(selectedChoices([{...draftFor(meeting,now),startAt:now},{...draftFor(link,now),title:'  '}],now),[]);
});

test('reviewing a previously ignored row requires an explicit new decision',()=>{
  const draft=draftFor({...hello,state:'ignore'},now);
  assert.deepEqual(selectedChoices([draft],now),[]);
  assert.deepEqual(selectedChoices([{...draft,kind:'ignore',checked:true}],now),[]);
  const selected=selectedChoices([{...draft,kind:'memo',checked:true}],now);
  assert.equal(selected[0].expectedState,'ignore');
  assert.equal(selected[0].kind,'memo');
});

test('package history distinguishes identical app names and counts only pending rows',()=>{
  const a={...meeting,packageName:'app.a',sourceApp:'메시지',receivedAt:300};
  const b={...a,id:'old',state:'ignore',receivedAt:100};
  const c={...a,id:'other',packageName:'app.b',receivedAt:200};
  const groups=groupByPackage([b,c,a]);
  assert.equal(groups.length,2);
  assert.equal(groups[0].latest.id,a.id);
  assert.equal(groups[0].count,2);
  assert.equal(groups[0].pending,1);
});
