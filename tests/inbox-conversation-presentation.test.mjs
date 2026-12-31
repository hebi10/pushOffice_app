import assert from 'node:assert/strict';
import test from 'node:test';
import * as room from '../src/features/inbox/conversationPresentation.ts';
const {bubbleInfo, initialFor} = room;

const at=(d,h,m)=>new Date(2026,11,d,h,m).getTime();
const item={title:' 윤아 ',sourceApp:'메시지',roomName:'프로젝트 팀',body:'회의 자료예요.',receivedAt:at(20,14,55)};
test('older neighbour is the next native row, preserving the ID index of a home jump',()=>{
  const older={...item,receivedAt:at(20,14,51)};
  const list=[item,older];
  const first=bubbleInfo(list,0);
  assert.equal(first.sender,'윤아');
  assert.equal(first.showSender,false);
  assert.equal(first.showDate,false);
  assert.equal(bubbleInfo(list,1).showDate,true);
  assert.equal(bubbleInfo(list,1).showSender,true);
  assert.equal(list.indexOf(item),0);
  assert.ok(bubbleInfo([item,{...older,title:'민지'}],0).showSender);
  assert.ok(bubbleInfo([item,{...older,receivedAt:at(20,14,43)}],0).showSender);
});
test('local midnight separates even messages from the same person a minute apart',()=>{
  const info=bubbleInfo([{...item,receivedAt:at(20,0,0)},{...item,receivedAt:at(19,23,59)}],0);
  assert.ok(info.showDate && info.showSender);
});
test('a group title is not a sender, even if two posts arrive at the same time',()=>{
  const post={...item,title:item.roomName,roomKey:'room-a',body:'지우: 시안 보냈어요.'};
  for(const title of [item.roomName,item.sourceApp,'']) {
    const info=bubbleInfo([{...post,title},{...post,title,body:'민지: 오늘 회의 있어요.'}],0);
    assert.equal(info.showSender,true);
    assert.equal(info.sender,'보낸 사람 미상');
    assert.equal(info.body,post.body);
  }
});
test('a name-only direct conversation keeps the contact name',()=>{
  const direct={...item,title:'윤아',roomName:'윤아',roomKey:'name:contact'};
  assert.equal(bubbleInfo([direct],0).sender,'윤아');
});
test('unknown senders keep separate labels and picture-only messages stay readable',()=>{
  const unknown={...item,title:'',roomName:null,hasImage:true,body:''};
  const info=bubbleInfo([unknown,unknown],0);
  assert.ok(info.showSender);
  assert.equal(info.sender,'보낸 사람 미상');
  assert.equal(info.body,'사진');
  assert.equal(initialFor('  한별 '),'한');
  assert.equal(initialFor('  '),'?');
  assert.equal(initialFor('😊팀'),'😊');
});

// Native order is newest first, even for notifications posted in the same millisecond.
const page=(ids,hasOlder,hasNewer)=>({
  items:ids.map(id=>({id:String(id),receivedAt:1})),hasOlder,hasNewer, total:61,roomPending:4,
  accessGranted:true,settings:{enabled:true,preferredConversations:true},
});
const range=(hi,lo)=>Array.from({length:hi-lo+1},(_,i)=>hi-i);
test('replacing 30 rows cannot skip a whole page during a single gesture',()=>{
  const rows=page(range(115,16),true,true).items;
  const visible=(lo,hi)=>new Set(range(hi,lo).map(String));
  const anchor=rows.findIndex(row=>row.id==='57');
  // API 35 trace: R055–R060 jumped to R019–R026 when the first 30 rows were trimmed.
  assert.equal(room.shouldRecoverPosition(rows,anchor,visible(19,26),true),true);
  assert.equal(room.shouldRecoverPosition(rows,anchor,visible(85,91),true),true);
  assert.equal(room.shouldRecoverPosition(rows,anchor,visible(48,54),true),false);
  assert.equal(room.shouldRecoverPosition(rows,anchor,visible(55,60),false),false);
  assert.equal(room.shouldRecoverPosition(rows,anchor,visible(48,54),false),true);
  assert.equal(room.shouldRecoverPosition(rows,anchor,new Set(),true),false);
});
test('a head trim saves the old visible ID before Android can report the replacement rows',()=>{
  const before=page(range(151,52),true,false);
  const after=room.joinRoomPage(before,page(range(51,22),true,true),'older');
  assert.equal(room.trimmedRoomAnchor(before,after,'58'),'58');
  assert.equal(room.trimmedRoomAnchor(before,after,null),'52');
  assert.equal(room.trimmedRoomAnchor(before,after,'151'),'52');
  assert.equal(room.trimmedRoomAnchor(page(range(151,122),true,false),before,'123'),undefined);
  assert.equal(room.trimmedRoomAnchor(before,{...after,accessGranted:false},'58'),undefined);
});
test('returning to recent messages or refreshing the window preserves the row already on screen',()=>{
  // API 35: the swipe after R090–R097 showed R122–R130 when 30 newer rows arrived.
  const before=page(range(100,1),false,true);
  const next=room.joinRoomPage(before,page(range(130,101),true,true),'newer');
  assert.equal(room.trimmedRoomAnchor(before,next,'94'),'94');
  assert.equal(room.trimmedRoomAnchor(before,next,null),'100');
  assert.equal(room.trimmedRoomAnchor(before,next,'1'),'100');
  const refreshed=page(range(144,45),true,true);
  assert.equal(room.trimmedRoomAnchor(before,refreshed,'94'),'94');
  assert.equal(room.trimmedRoomAnchor(before,{...refreshed,settings:{enabled:false}},'94'),undefined);
  assert.equal(room.trimmedRoomAnchor(before,page(range(300,201),true,true),'94'),undefined);
});
test('a settled first check still catches a late Android page shift without chasing a new gesture',()=>{
  const idle={gesture:4,dragging:false,momentum:false};
  for(const [first,lo,hi,lateLo,lateHi] of [[131,100,107,74,81],[130,90,95,122,130]]){
    const rows=page(range(first,first-99),true,true).items;
    const anchor=rows.findIndex(row=>row.id===String(Math.floor((lo+hi)/2)));
    const visible=(a,b)=>new Set(range(b,a).map(String));
    const check=(ids,attempt,motion=idle)=>room.roomAnchorCheck(rows,anchor,ids,4,motion,attempt);
    const shifted=visible(lateLo,lateHi);
    assert.deepEqual(check(visible(lo,hi),1),{correct:false,follow:true,release:true});
    assert.equal(check(shifted,2).correct,true);
    assert.equal(check(visible(lo+7,hi+7),2).correct,false);
    assert.deepEqual(check(shifted,2,{...idle,gesture:5}),{correct:false,follow:false,release:true});
    assert.deepEqual(check(new Set(),4),{correct:false,follow:false,release:true});
    assert.equal(check(shifted,4).follow,false);
  }
});

test('prepending a newer page after a home jump uses the original visible ID',()=>{
  const before=page(range(60,31),true,true);
  const next=room.joinRoomPage(before,page(range(90,61),true,true),'newer');
  assert.equal(room.trimmedRoomAnchor(before,next,'55'),'55');
  assert.equal(room.trimmedRoomAnchor(before,before,'55'),undefined);
});
test('the first, middle and final windows expose only the edges with more messages',()=>{
  for(const [older,newer] of [[false,false],[true,false],[true,true],[false,true]]) {
    const data=page([3,2,1],older,newer);
    assert.equal(room.edgeRequest(data,'older')?.anchorId,older?'1':undefined);
    assert.equal(room.edgeRequest(data,'newer')?.anchorId,newer?'3':undefined);
  }
});
test('automatic edge events do not discard an explicit retry during refresh',()=>{
  const retry=room.queueRoomEdge(undefined,'older',true);
  assert.deepEqual(retry,{side:'older',retry:true});
  assert.equal(room.queueRoomEdge(retry,'older',false),retry);
  assert.equal(room.queueRoomEdge(retry,'newer',false),retry);
  assert.deepEqual(room.queueRoomEdge({side:'older',retry:false},'newer',false),{side:'newer',retry:false});
});
test('a home jump in the middle loads adjacent IDs both ways without replacing the first rows',()=>{
  const here=page(range(46,17),true,true);
  assert.deepEqual(room.edgeRequest(here,'older'),{anchorId:'17',direction:'older'});
  assert.deepEqual(room.edgeRequest(here,'newer'),{anchorId:'46',direction:'newer'});
  const past=room.joinRoomPage(here,page(range(16,1),false,true),'older');
  assert.equal(room.edgeRequest(past,'older'),null);
  const all=room.joinRoomPage(past,page(range(61,47),true,false),'newer');
  assert.deepEqual(all.items.map(row=>row.id),range(61,1).map(String));
  assert.equal(room.edgeRequest(all,'newer'),null);
  assert.equal(room.edgeRequest(all,'older'),null);
  assert.equal(room.edgeRequest(page([],false,false),'older'),null);
});
test('overlapping rows update their image, do not duplicate, and permission loss clears the window',()=>{
  const here=page([4,3,2],true,false);
  const more=page([2,1],false,true);
  more.items[0].hasImage=true;
  const merged=room.joinRoomPage(here,more,'older');
  assert.deepEqual(merged.items.map(x=>x.id),['4','3','2','1']);
  assert.equal(merged.items[2].hasImage,true);
  const denied={...page([],false,false),accessGranted:false};
  assert.equal(room.joinRoomPage(merged,denied,'newer').items.length,0);
  assert.equal(room.joinRoomPage(merged,{...denied,accessGranted:true,settings:{enabled:false}},'older').items.length,0);
});
test('a long scroll keeps a bounded window and can immediately reload a discarded side',()=>{
  const current=page(range(320,221),true,false);
  const past=room.joinRoomPage(current,page(range(220,191),true,true),'older');
  assert.ok(past.items.length<=100);
  assert.equal(past.items.at(-1).id,'191');
  assert.equal(past.hasNewer,true);
  const back=room.joinRoomPage(past,page(range(320,291),true,false),'newer');
  assert.deepEqual(back.items.map(x=>x.id),range(320,221).map(String));
  assert.equal(back.hasOlder,true);
});
test('periodic reads follow only a reader already at the latest end',()=>{
  const current=page([3,2,1],false,false);
  assert.deepEqual(room.roomRefresh(current,'2',false),{anchorId:'2',direction:'around',size:30});
  assert.deepEqual(room.roomRefresh(current,'2',true),{page:1,size:30});
  assert.deepEqual(room.roomRefresh({...current,hasNewer:true},'2',true),{anchorId:'2',direction:'around',size:30});
});
test('a resumed room remembers just its current message or the live end',()=>{
  const current=page([3,2,1],true,false);
  assert.equal(room.roomPosition(current,'2',false),'2');
  assert.equal(room.roomPosition(current,'3',true),null);
  assert.equal(room.roomPosition({...current,hasNewer:true},'3',true),'3');
  assert.equal(room.roomPosition(current,'expired',false),'2');
  assert.equal(room.roomPosition({...current,accessGranted:false},'2',false),null);
});
