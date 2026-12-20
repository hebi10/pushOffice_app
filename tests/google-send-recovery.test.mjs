import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compileFunction } from 'node:vm';
import ts from 'typescript';
import * as identity from '../src/features/google/identity.ts';
import * as calendar from '../src/features/google/calendar.ts';

// Exercise the real, stateful send flow in a fresh module per case, with device-only dependencies in memory.
const source=readFileSync(new URL('../src/features/google/session.ts',import.meta.url),'utf8');
const load=compileFunction(ts.transpileModule(source,{compilerOptions:{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
}}).outputText,['exports','require','process']);
const item={id:'local',title:'기기용 제목',repeatType:'none',updatedAt:{toMillis:()=>42},
  startAt:{toMillis:()=>1704067200000},anchorZone:'Asia/Seoul'};
const draft={...calendar.singleDraft(item.id,item),title:'회의'};

function session({first=false,linked=false,writeStatus=200,readStatus=200,afterGrant,afterWrite}={}) {
  const provider={providerId:'google.com',uid:'owner',email:'owner@example.test'};
  const auth={currentUser:{uid:'device',emailVerified:true,providerData:[provider]},authStateReady:async()=>{}};
  const registry={links:linked?[{local:item.id,remote:'remote',etag:'one',revision:42}]:[],pending:[]};
  if (!first) registry.calendar='owned';
  const storage=new Map([
    ['firebase.calendar-consent.v1',JSON.stringify({uid:'device',subject:'owner',connected:true,writeConsentVersion:1})],
    ['google.calendar.v2.device.owner',JSON.stringify(registry)],
  ]);
  const device={item};
  const calls=[];
  let access;
  const native={
    authorizeCalendar:async(_subject,_email,scope)=>{
      access=scope;
      if (scope==='write') afterGrant?.(device);
      return true;
    },
    endWrite:async()=>{access=null;},
    request:async(_subject,method,path)=>{
      const target=path.split('?')[0];
      calls.push([access,method,target]);
      if (target==='/calendars') return {status:200,body:'{"id":"replacement"}'};
      if (access==='write') {
        afterWrite?.(auth);
        const status=target==='/calendars/replacement/events'?200:writeStatus;
        return {status,body:status===200?'{"etag":"saved"}':''};
      }
      const status=target==='/calendars/owned/events'?readStatus:200;
      return {status,body:status===200?'{"items":[]}':''};
    },
  };
  const deps={
    './identity':identity,'./calendar':calendar,'../schedules':{getSchedule:async()=>device.item},
    'firebase/auth':{onAuthStateChanged:()=>{}},'firebase/firestore':{},'expo-router':{},
    '@/src/lib/firebase':{getSignInAuth:()=>auth,isFirebaseConfigured:true},
    '@/src/lib/time':{dayjs:()=>({format:()=> '2024-01-01'})},
    'expo-crypto':{CryptoDigestAlgorithm:{SHA256:'sha256'},digestStringAsync:async()=> 'remote'},
    'expo-modules-core':{requireOptionalNativeModule:()=>native},
    '@react-native-async-storage/async-storage':{default:{
      getItem:async key=>storage.get(key),setItem:async(key,value)=>storage.set(key,value),
    }},
    react:{useSyncExternalStore:(_,get)=>get(),useEffect:()=>{}},
  };
  const service={};
  load(service,name=>deps[name],{env:{EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID:'test'}});
  return {calls,send:replacement=>service.send('owner',[draft],replacement),state:service.useGoogleState};
}

test('a committed Google event stays successful when the following month refresh fails',async()=>{
  const flow=session({readStatus:503});
  assert.equal(await flow.send(),true);
  const {registry,message}=flow.state();
  assert.deepEqual(registry.pending,[]);
  assert.equal(registry.links[0].local,item.id);
  assert.match(message,/저장|반영/);
  assert.match(message,/조회|동기화|불러오/);
  assert.doesNotMatch(message,/다시 보내|다시 시도/);
});

test('an event deleted or edited during authorization leaves no queue entry or empty calendar',async()=>{
  for (const next of [null,{...item,updatedAt:{toMillis:()=>43}}]) {
    const flow=session({first:true,afterGrant:device=>{device.item=next;}});
    assert.equal(await flow.send(),false);
    assert.deepEqual(flow.calls,[]);
    assert.deepEqual(flow.state().registry.pending,[]);
  }
});

test('a failed event write rechecks the dedicated calendar in read mode and waits for explicit replacement',async()=>{
  for (const status of [404,410]) {
    const flow=session({writeStatus:status,readStatus:status});
    assert.equal(await flow.send(),false);
    assert.equal(flow.state().registry.missing,true);
    assert.equal(await flow.send(),false);
    assert.equal(await flow.send('another'),false);
    assert.deepEqual(flow.calls,[
      ['write','POST','/calendars/owned/events'],
      ['read','GET','/calendars/primary/events'],
      ['read','GET','/calendars/owned/events'],
    ]);
    assert.equal(await flow.send('owned'),true);
    assert.equal(flow.state().registry.calendar,'replacement');
    assert.equal(flow.state().registry.links.length,1);
    assert.deepEqual(flow.state().registry.pending,[]);
  }
});

test('deleting only the event remains a conflict on the original calendar',async()=>{
  const flow=session({linked:true,writeStatus:410});
  assert.equal(await flow.send(),false);
  assert.match(flow.state().message,/충돌/);
  assert.equal(flow.state().registry.missing,false);
  assert.equal(flow.state().registry.links.length,1);
  assert.ok(flow.calls.every(([,method])=>method==='GET'));
});

test('denied reads and account changes cannot turn an event failure into a replacement offer',async()=>{
  for (const config of [{readStatus:401},{readStatus:403},{afterWrite:auth=>{auth.currentUser=null;}}]) {
    const flow=session({writeStatus:404,...config});
    assert.equal(await flow.send(),false);
    assert.ok(!flow.state().registry.missing);
    assert.equal(await flow.send('owned'),false);
    assert.ok(flow.calls.every(([, ,path])=>path!=='/calendars'));
  }
});
