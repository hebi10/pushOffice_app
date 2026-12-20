import assert from 'node:assert/strict';
import test from 'node:test';
import { bubbleInfo, roomPageLinks, initialFor } from '../src/features/inbox/conversationPresentation.ts';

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
test('room pages label older items at the top and newer at the bottom',()=>{
  assert.deepEqual(roomPageLinks(1,30,30),{older:null,newer:null});
  assert.deepEqual(roomPageLinks(1,79,30),{older:2,newer:null});
  assert.deepEqual(roomPageLinks(2,79,30),{older:3,newer:1});
  assert.deepEqual(roomPageLinks(3,79,30),{older:null,newer:2});
});
