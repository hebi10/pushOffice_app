import assert from 'node:assert/strict';
import * as navigation from '../src/features/inbox/ConversationNavigation.ts';
import test from 'node:test';
import {
  archiveRoot, archiveRequest, changeArchive, openArchiveGroup, archiveBack, syncGroupingPreference,
} from '../src/features/inbox/ConversationNavigation.ts';

const kakao = { packageName: 'com.kakao.talk', sourceApp: '카카오톡' };
const instagram = { packageName: 'com.instagram.android', sourceApp: 'Instagram' };
const other = { packageName: 'chat.example', sourceApp: '카카오톡' };
const home = { ...archiveRoot(false), page: 2 };

const found = { status:'ready', packageName:'com.kakao.talk', name:'카카오톡', canGroup:true,
  groupingEnabled:true, page:3, roomName:'기획팀', roomKey:'account-A', itemId:'notice-61' };

test('only a real initial jump blocks auto loading, not a window shift or live-end resume',()=>{
  const rows=[{id:'a'},{id:'b'}];
  assert.deepEqual(navigation.archiveScrollTarget(rows,'b'),{kind:'jump',index:1});
  assert.deepEqual(navigation.archiveScrollTarget(rows,'b',null),{kind:'settled',index:-1});
  assert.deepEqual(navigation.archiveScrollTarget(rows,'b','expired'),{kind:'settled',index:-1});
  assert.deepEqual(navigation.archiveScrollTarget(rows,'b','a'),{kind:'jump',index:0});
  assert.deepEqual(navigation.archiveScrollTarget(rows,undefined,undefined,'a'),{kind:'preserve',index:0});
  assert.deepEqual(navigation.archiveScrollTarget(rows,'expired'),{kind:'missing',index:-1});
});

test('home opens the exact room page, keeping app fallback distinct from unclassified items', () => {
  assert.equal(typeof navigation.archiveDestination, 'function');
  const target = navigation.archiveDestination(found);
  assert.deepEqual(archiveRequest(target), {mode:'items',source:kakao.packageName,room:'account-A',
    size:30,search:'',page:3,photos:false,direction:'around',anchorId:'notice-61'});
  assert.equal(target.parent.view,'rooms');
  for (const roomKey of ['name:ambiguous', '', null]) {
    const all = navigation.archiveDestination({...found, roomKey});
    assert.equal(all.view,'items');
    assert.equal(archiveRequest(all).room,null);
  }
  assert.equal(archiveRequest(navigation.archiveDestination({...found,groupingEnabled:false})).room,null);
  assert.equal(navigation.archiveDestination({...found,status:'inactive'}),null);
});

test('widget opens a fresh app and respects grouping even when no alerts are pending', () => {
  assert.equal(typeof navigation.archiveDestination,'function');
  const widget = {...found, itemId:null, roomKey:null, page:1};
  for(const [canGroup, groupingEnabled, expected] of [[true,true,'rooms'],[true,false,'items'],[false,true,'items']]) {
    const screen=navigation.archiveDestination({...widget,packageName:canGroup?kakao.packageName:'example.mail',canGroup,groupingEnabled});
    assert.equal(screen.view,expected);
    assert.equal(archiveRequest(screen).search,'');
    assert.deepEqual(archiveBack(screen),archiveRoot(false));
  }
  assert.equal(navigation.archiveDestination({...found,status:'unavailable'}), null);
});

test('only the current request is delivered after editing, and repeated taps are distinct',()=>{
  assert.equal(typeof navigation.createArchiveRequests,'function');
  const queue=navigation.createArchiveRequests();
  const history=[];
  const off=queue.subscribe(()=>history.push(queue.current()));
  const done=queue.hold();
  const done2=queue.hold();
  queue.open(kakao.packageName);
  queue.open(instagram.packageName);
  done2();
  assert.equal(history.length,0);
  done();
  assert.equal(history.length,1);
  assert.equal(queue.current().packageName,instagram.packageName);
  const prev=queue.current();
  queue.open(instagram.packageName);
  queue.consume(prev);
  assert.notEqual(queue.current(),prev);
  assert.equal(queue.current().packageName,instagram.packageName);
  queue.consume(queue.current());
  assert.equal(queue.current(),null);
  off();
});

test('room view depends on the package or discovered rooms and respects the grouping preference', () => {
  for (const [app, hasRooms, enabled, expected] of [
    [kakao, false, true, 'rooms'],
    [instagram, false, true, 'rooms'],
    [other, true, true, 'rooms'],
    [other, false, true, 'items'],
    [kakao, true, false, 'items'],
  ]) {
    const screen = openArchiveGroup(home, app, hasRooms, enabled);
    const request = archiveRequest(screen);
    assert.equal(request.mode, expected);
    assert.equal(screen.app.canGroup, app !== other || hasRooms);
    assert.equal(request.source, app.packageName);
    assert.equal(request.room, null);
    assert.equal(request.page, 1);
    assert.deepEqual(archiveBack(screen), home);
  }
});

test('turning grouping off keeps both tabs and returns from a name group to the same app', () => {
  for (const app of [kakao, instagram, other]) {
    const rooms = openArchiveGroup(home, app, app === other, true);
    const sender = openArchiveGroup(rooms, { ...app, roomKey: 'name:abc', roomName: '이하늘' }, false, true);
    const photos = changeArchive(sender, { photos: true, search: '사진' });
    assert.equal(archiveRequest(photos).room, 'name:abc');
    assert.equal(photos.room.name, '이하늘');
    const disabled = syncGroupingPreference(photos, false);
    assert.equal(disabled.app.canGroup, true);
    assert.deepEqual(archiveRequest(disabled), {
      mode: 'items', source: app.packageName, room: null, search: '', photos: false, page: 1, size: 30,
    });
    assert.equal(archiveBack(disabled), home);
    assert.deepEqual(syncGroupingPreference(disabled, true), rooms);
  }
});

test('refreshing without changing preferences preserves All, search and paging', () => {
  const rooms = openArchiveGroup(home, instagram, false, true);
  const all = { ...changeArchive(rooms, { view: 'items', search: '새벽' }), page: 5 };
  assert.equal(syncGroupingPreference(all, true), all);
  const ordinary = openArchiveGroup(home, other, false, true);
  assert.equal(syncGroupingPreference(ordinary, false), ordinary);
});

test('identically named rooms stay separate and unclassified items never expand to all notifications', () => {
  const rooms = openArchiveGroup(home, kakao, true, true);
  for (const key of ['first', 'second', null]) {
    const room = openArchiveGroup(rooms, { ...kakao, roomKey: key, roomName: '팀' }, true, true);
    const request = archiveRequest(room);
    assert.equal(request.mode, 'items');
    assert.equal(request.room, key ?? '');
    assert.equal(room.room.name, key ? '팀' : '기타 알림');
    assert.equal(request.source, 'com.kakao.talk');
  }
  const all = changeArchive(rooms, { view: 'items' });
  assert.equal(archiveRequest(all).mode, 'items');
  assert.equal(archiveRequest(all).room, null);
});

test('back clears room search and photo filter before restoring the previous room list and app page', () => {
  const rooms = { ...openArchiveGroup(home, instagram, true, true), search: '팀', page: 3 };
  assert.equal(archiveRequest(rooms).mode, 'rooms');
  const room = openArchiveGroup(rooms, { ...instagram, roomKey: 'r', roomName: '팀' }, true, true);
  const photos = changeArchive({ ...room, page: 4 }, { photos: true });
  const results = changeArchive(photos, { search: '  회의  ' });
  assert.deepEqual(archiveRequest(results), {
    mode: 'items', source: 'com.instagram.android', room: 'r', search: '회의', photos: true, page: 1, size: 30,
  });
  assert.deepEqual(archiveBack(results), photos);
  assert.deepEqual(archiveBack(photos), room);
  assert.deepEqual(archiveBack(room), rooms);
  assert.deepEqual(archiveBack(archiveBack(rooms)), home);
});

test('global search shows individual items while memo search remains separate', () => {
  assert.equal(archiveRequest(home).mode, 'apps');
  assert.equal(archiveRequest(changeArchive(home, { search: '  ' })).mode, 'apps');
  const hits = archiveRequest(changeArchive(home, { search: '일정' }));
  assert.equal(hits.mode, 'items');
  assert.equal(hits.page, 1);
  assert.equal(hits.source, null);
  const memos = changeArchive(archiveRoot(true), { search: '회의' });
  assert.equal(archiveRequest(memos).mode, 'memos');
  assert.equal(archiveBack(archiveBack(memos)), undefined);
});

test('a search restores the previous bubble only for the same photo scope',()=>{
  const view=navigation.archiveDestination(found);
  const search=navigation.beginArchiveSearch(view,'msg-39');
  assert.equal(archiveRequest(search).anchorId,'msg-39');
  assert.equal(archiveRequest(changeArchive(search,{search:'회의'})).anchorId,undefined);
  const closed=archiveBack(changeArchive(search,{search:'회의'}));
  assert.equal(archiveRequest(closed).anchorId,'msg-39');
  assert.equal(archiveRequest(closed).direction,'around');
  assert.equal(archiveRequest(archiveBack(changeArchive(search,{photos:true}))).anchorId,undefined);
  assert.equal(archiveRequest(changeArchive(view,{photos:true})).anchorId,undefined);
});

test('received-day filters combine with photos and words only while searching this room',()=>{
  const dates={fromDay:'2026-12-18',throughDay:'2026-12-20'};
  const view=navigation.beginArchiveSearch(navigation.archiveDestination(found),'before');
  const selected=changeArchive(view,{dates});
  assert.equal(archiveRequest(selected).fromDay,'2026-12-18');
  assert.equal(archiveRequest(selected).search,'');
  const filtered=changeArchive(selected,{search:'  회의 ',photos:true});
  assert.deepEqual(archiveRequest(filtered),{mode:'items',source:kakao.packageName,room:'account-A',
    search:'회의',photos:true,page:1,size:30,fromDay:'2026-12-18',throughDay:'2026-12-20'});
  const cleared=archiveRequest(changeArchive(filtered,{dates:undefined}));
  assert.equal(cleared.fromDay,undefined);
  assert.equal(cleared.photos,true);
  assert.equal(cleared.search,'회의');
  assert.equal(archiveBack(filtered).dates,undefined);
  assert.equal(archiveRequest(archiveBack(filtered)).throughDay,undefined);
  assert.equal(archiveRequest({...home,dates,search:''}).fromDay,undefined);
});
