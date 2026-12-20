import AsyncStorage from '@react-native-async-storage/async-storage';
import { GoogleAuthProvider, onAuthStateChanged, signInWithCredential, signOut } from 'firebase/auth';
import { getSignInAuth, isFirebaseConfigured } from '@/src/lib/firebase';
import { consentRecord, profileFor, restoreConsent, writePrompt } from './identity';
import * as Crypto from 'expo-crypto';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useFocusEffect } from 'expo-router';
import { Timestamp } from 'firebase/firestore';
import { dayjs } from '@/src/lib/time';
import type { ScheduleDoc } from '@/src/types';
import { getSchedule, useSchedules } from '../schedules';
import { CalendarError, MissingEventTarget, eventTimes, readCalendars, payloadFor, saveEvent, singleDraft, type Draft, type Request, type RemoteEvent } from './calendar';

type Profile = NonNullable<ReturnType<typeof profileFor>>;
interface Bridge {
  googleCredential(clientId:string):Promise<string>;
  authorizeCalendar(subject:string,email:string,access:'read'|'write',interactive:boolean):Promise<boolean>;
  endWrite(subject:string):Promise<boolean>;
  disconnect(email:string,revoke:boolean):Promise<boolean>;
  request(subject:string,method:string,path:string,json:string,etag:string):Promise<{status:number;body:string}>;
}

const api=requireOptionalNativeModule<Bridge>('PushOfficeGoogleCalendar');
const clientId=process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
const SESSION_KEY='firebase.calendar-consent.v1';
const keyFor=(profile:Profile)=>'google.calendar.v2.'+profile.uid+'.'+profile.subject;
const digest=(text:string)=>Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,text);
type Link={ local:string; remote:string; etag:string; revision:number };
type Registry={ calendar?:string; missing?:boolean; links:Link[]; pending:string[]; synced?:number };
type Account=Profile & { connected:boolean; writeAllowed:boolean };
type Snapshot={
  account:Account|null; registry:Registry; busy:boolean; message:string|null;
  rows:{ calendar:string; event:RemoteEvent }[];
};
const empty=():Registry=>({links:[],pending:[]});
let state:Snapshot={account:null,registry:empty(),rows:[],busy:false,message:null};
const snapshot=()=>state;
const listeners=new Set<()=>void>();
const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn);};};
function publish(change:Partial<Snapshot>){
  state={...state,...change};
  listeners.forEach(fn=>fn());
}
let initialized:Promise<void>|undefined;
let currentDate='';
async function readRegistry(account:Account):Promise<Registry>{
  const raw=await AsyncStorage.getItem(keyFor(account));
  if (!raw) return empty();
  const parsed:Registry=JSON.parse(raw);
  if (!Array.isArray(parsed.links) || !Array.isArray(parsed.pending)) throw new CalendarError('이 기기의 연동 정보를 확인할 수 없습니다.');
  return parsed;
}
// This flag only records consent. A local object never establishes a login.
async function saveConsent(account:Account) {
  await AsyncStorage.setItem(SESSION_KEY,JSON.stringify(consentRecord(account)));
}
let watching=false;
let signingOut=false;
function watchIdentity(){
  if (watching) return;
  watching=true;
  onAuthStateChanged(getSignInAuth(),user=>{
    const current=state.account;
    const identity=profileFor(user);
    if (current && (current.uid!==identity?.uid || current.subject!==identity?.subject)) {
      publish({account:null,rows:[],registry:empty(),message:null});
      if (!signingOut) void api?.disconnect(current.email,false).catch(()=>{});
    }
  });
}
async function restore(){
  if (!clientId || !api || !isFirebaseConfigured) return;
  const raw=await AsyncStorage.getItem(SESSION_KEY);
  if (!raw) return;
  const consent=JSON.parse(raw);
  const auth=getSignInAuth();
  await auth.authStateReady();
  const profile=profileFor(auth.currentUser);
  if (!profile || profile.uid!==consent.uid || profile.subject!==consent.subject) return;
  const account={...profile,...restoreConsent(profile,consent)};
  const registry=await readRegistry(account);
  if (auth.currentUser?.uid!==account.uid) return;
  publish({account,registry});
  watchIdentity();
}

export function useGoogleState() {
  const value=useSyncExternalStore(subscribe,snapshot,snapshot);
  useEffect(()=>{void init();},[]);
  return value;
}

function init(){
  return initialized??=restore().catch(()=>{publish({message:'저장된 계정을 불러오지 못했습니다. 다시 로그인해 주세요.'});});
}

// Serialize consent and writes. Neither a background read nor a login can switch
// the subject between confirmation and the last selected event.
let tail:Promise<unknown>=Promise.resolve();
function run(action:()=>Promise<void>):Promise<boolean>{
  const execute=async()=>{
    await init();
    publish({busy:true,message:null});
    try {
      if (!api) throw new CalendarError('Google 연동은 지원되는 Android 설치본에서 사용할 수 있어요.');
      await action();
      return true;
    } catch (error) {
      publish({message:error instanceof CalendarError ? error.message : 'Google 요청을 마치지 못했어요. 계정과 연결 상태를 확인해 주세요.'});
      return false;
    } finally {
      publish({busy:false});
    }
  };
  const job=tail.then(execute,execute);
  tail=job;
  return job;
}
function requireAccount(subject:string,connected=true) {
  const a=state.account;
  const identity=profileFor(getSignInAuth().currentUser);
  if (!a || identity?.uid!==a.uid || identity.subject!==subject || a.subject!==subject || (connected && !a.connected))
    throw new CalendarError('마이에서 연결할 Google 계정을 확인해 주세요.');
  return a;
}
async function persist(account:Account,registry:Registry) {
  requireAccount(account.subject);
  await AsyncStorage.setItem(keyFor(account),JSON.stringify(registry));
  requireAccount(account.subject);
  publish({registry});
}
function transport(account:Account,write=false):Request {
  return async (method,path,data,etag)=>{
    const current=requireAccount(account.subject);
    if (current.uid!==account.uid || (write && !current.writeAllowed) || (!write && method!=='GET'))
      throw new CalendarError('계정과 캘린더 권한을 다시 확인해 주세요.');
    const {status,body}=await api!.request(account.subject,method,path,data?JSON.stringify(data):'',etag??'');
    requireAccount(account.subject);
    if (write && (status===401 || status===403)) {
      await setWriteAccess(account,false);
      throw new CalendarError('쓰기 권한을 확인하지 못해 전송을 중단했어요. 일정을 다시 선택해 권한을 확인해 주세요.');
    }
    if (status===401) {
      await disableAccess(account);
      throw new CalendarError('Google 연결이 만료됐어요. 마이에서 캘린더를 다시 연결해 주세요.');
    }
    if (status===403) throw new CalendarError('Google 접근이 제한됐어요. 마이에서 권한을 확인하고 다시 동기화해 주세요.');
    return {status,value:body?JSON.parse(body):undefined};
  };
}
async function disableAccess(account:Account){
  const disconnected={...account,connected:false,writeAllowed:false};
  publish({account:disconnected,rows:[]});
  await saveConsent(disconnected);
}
async function authorizeRead(account:Account,interactive:boolean){
  const allowed=await api!.authorizeCalendar(account.subject,account.email,'read',interactive);
  requireAccount(account.subject,false);
  if (!allowed) {
    await disableAccess(account);
    throw new CalendarError('캘린더 권한을 허용하지 않았거나 만료됐어요. 기기 일정은 그대로 사용할 수 있어요.');
  }
}
async function setWriteAccess(account:Account,writeAllowed:boolean){
  const next={...requireAccount(account.subject),writeAllowed};
  if (!writeAllowed) publish({account:next});
  await saveConsent(next);
  requireAccount(account.subject);
  publish({account:next});
  return next;
}
export const stopWriting=(subject:string)=>run(async()=>{
  const account=requireAccount(subject);
  await setWriteAccess(account,false);
  await api!.endWrite(subject);
  await persist(account,{...state.registry,pending:[]});
});
export const login=()=>run(async()=>{
  if (state.account) return;
  if (!clientId || !isFirebaseConfigured) throw new CalendarError('현재 Google로 로그인할 수 없어요. 이 기기에서 일정과 메모는 계속 쓸 수 있어요.');
  const auth=getSignInAuth();
  await auth.authStateReady();
  const idToken=await api!.googleCredential(clientId);
  const {user}=await signInWithCredential(auth,GoogleAuthProvider.credential(idToken));
  try {
    const profile=profileFor(user);
    if (!profile || auth.currentUser?.uid!==profile.uid) throw new CalendarError('Google 계정을 확인할 수 없습니다.');
    const account={...profile,connected:false,writeAllowed:false};
    const registry=await readRegistry(account);
    await saveConsent(account);
    if (auth.currentUser?.uid!==profile.uid) throw new CalendarError('로그인 상태가 바뀌었어요. 계정을 확인하고 다시 로그인해 주세요.');
    publish({account,registry,rows:[]});
    watchIdentity();
  } catch (error) {
    await signOut(auth);
    throw error;
  }
});

async function readMonth(account:Account,selected:string) {
  const registry=state.registry;
  const {rows,missing}=await readCalendars(transport(account),selected,registry.calendar);
  await persist(account,{...registry,missing,synced:Date.now()});
  publish({rows,message:missing?'전용 달력을 찾지 못해 기본 달력만 불러왔어요. 마이에서 다시 동기화하거나 전송할 때 새 달력을 만들 수 있어요.':null});
}
export const connect=(subject:string)=>run(async()=>{
  const account=requireAccount(subject,false);
  await authorizeRead(account,true);
  const connected={...account,connected:true,writeAllowed:false};
  await saveConsent(connected);
  requireAccount(subject,false);
  publish({account:connected});
  await readMonth(connected,currentDate || dayjs().format('YYYY-MM-DD'));
});

export const sync=(subject:string,interactive=true)=>run(async()=>{
  const account=requireAccount(subject);
  await authorizeRead(account,interactive);
  await readMonth(account,currentDate || dayjs().format('YYYY-MM-DD'));
});

export const disconnect=(subject:string,revoke:boolean)=>run(async()=>{
  const account=requireAccount(subject,false);
  const registry={...state.registry,pending:[],synced:undefined};
  const local=revoke?{...account,connected:false,writeAllowed:false}:null;
  if (local) await saveConsent(local);
  else {
    signingOut=true;
    try { await signOut(getSignInAuth()); }
    finally { signingOut=false; }
    publish({account:null,rows:[],registry:empty()});
    await AsyncStorage.removeItem(SESSION_KEY);
  }
  publish({account:local,rows:[],registry:local?registry:empty()});
  await AsyncStorage.setItem(keyFor(account),JSON.stringify(registry));
  try {
    await api!.disconnect(account.email,revoke);
  } catch {
    throw new CalendarError(revoke
      ?'이 기기에서 연결을 중지했어요. Google 계정의 서드 파티 연결에서 권한 해제를 확인해 주세요.'
      :'기기에서 로그아웃했어요. Google에서 이전 계정을 다시 제안할 수 있습니다.');
  }
});

export const send=(subject:string,drafts:Draft[],replaceCalendar?:string,confirmedWrite=false)=>run(async()=>{
  const account=requireAccount(subject);
  const prompt=writePrompt(account,confirmedWrite);
  if (prompt==='blocked') throw new CalendarError('전용 달력 쓰기에 동의한 후 보낼 수 있어요.');
  const batch=drafts.map(d=>({draft:d,data:payloadFor(d)}));
  if (!batch.length) return;
  await authorizeRead(account,false);
  const calendar=state.registry.calendar;
  if (replaceCalendar!==undefined || state.registry.missing) {
    if (!calendar || !state.registry.missing || replaceCalendar!==calendar)
      throw new CalendarError('전송할 달력이 변경됐어요. 다시 선택해 주세요.');
    await readMonth(account,currentDate || dayjs().format('YYYY-MM-DD'));
    if (!state.registry.missing) throw new CalendarError('기존 달력을 다시 찾았어요. 보낼 일정을 다시 확인해 주세요.');
  }
  let missingTarget:MissingEventTarget|undefined;
  try {
    const allowed=await api!.authorizeCalendar(subject,account.email,'write',prompt==='interactive');
    requireAccount(subject);
    if (!allowed) {
      await setWriteAccess(account,false);
      throw new CalendarError('쓰기를 허용하지 않아 전송하지 않았어요. 일정 읽기는 계속 사용할 수 있어요.');
    }
    const writer=await setWriteAccess(account,true);
    await writeSelected(writer,batch,replaceCalendar!==undefined);
  } catch (error) {
    if (!(error instanceof MissingEventTarget)) throw error;
    missingTarget=error;
  } finally {
    await api!.endWrite(subject);
  }
  const saved='Google 캘린더에 '+batch.length+'건을 반영했어요.';
  try {
    // Recheck the calendar with read access before offering a replacement.
    const current=requireAccount(subject);
    if (current.uid!==account.uid) throw new CalendarError('Google 계정이 변경됐어요.');
    await authorizeRead(current,false);
    await readMonth(current,currentDate || dayjs().format('YYYY-MM-DD'));
  } catch (error) {
    if (missingTarget) throw error;
    // The write and its link are already committed. Retrying a read must not resubmit the event.
    if (state.account?.uid===account.uid && state.account.subject===subject)
      publish({message:saved+' 최신 목록은 불러오지 못했어요.'});
    return;
  }
  if (missingTarget) {
    if (state.registry.missing) throw new CalendarError('기존 전용 달력을 찾지 못했어요. 새 달력에 등록할지 확인해 주세요.');
    throw missingTarget;
  }
  publish({message:state.registry.missing?saved+' 전용 달력을 다시 확인해 주세요.':saved});
});

async function checkLocalDraft(draft:Draft) {
  const saved=singleDraft(draft.id,await getSchedule(draft.id));
  if (!saved || saved.revision!==draft.revision)
    throw new CalendarError('기기 일정이 변경되었습니다. 목록을 다시 열어 확인해 주세요.');
}

async function writeSelected(account:Account,batch:{draft:Draft;data:ReturnType<typeof payloadFor>}[],replace:boolean) {
  // The device may have changed during authorization. Check before queueing or creating a calendar.
  for (const {draft} of batch) await checkLocalDraft(draft);
  const pending=Array.from(new Set([...state.registry.pending,...batch.map(({draft})=>draft.id)]));
  await persist(account,{...state.registry,pending});
  const request=transport(account,true);
  let calendar=state.registry.calendar;
  if (!calendar || replace) {
    const result=await request('POST','/calendars?fields=id',{summary:'Push Office'});
    calendar=result.value?.id;
    if (!calendar) throw new CalendarError('Google 전용 달력을 만들지 못했어요. 다시 확인해 주세요.');
    await persist(account,{...state.registry,calendar,missing:false,links:[]});
  }
  for (const {draft,data} of batch) {
    await checkLocalDraft(draft);
    const previous=state.registry.links.find(link=>link.local===draft.id);
    const remote=previous?.remote ?? await digest(JSON.stringify([account.subject,calendar,draft.id]));
    const etag=await saveEvent(request,calendar,remote,data,previous?.etag);
    const links=state.registry.links.filter(link=>link.local!==draft.id);
    links.push({local:draft.id,remote,etag,revision:draft.revision});
    await persist(account,{...state.registry,links,pending:state.registry.pending.filter(id=>id!==draft.id)});
  }
}

type Row=ScheduleDoc & { googleReadOnly:true };
export function isGoogleEvent(item:ScheduleDoc) { return (item as Partial<Row>).googleReadOnly===true; }
function toRow(calendar:string,event:RemoteEvent):Row|null {
  const times=eventTimes(event);
  if (!times) return null;
  const startAt=Timestamp.fromMillis(times.start);
  return {
    id:'google:'+calendar+':'+event.id,userId:'google',type:'schedule',title:event.summary || '제목 없는 일정',
    startAt,endAt:Timestamp.fromMillis(times.end),isAllDay:times.allDay,notificationEnabled:false,
    notificationId:null,repeatType:'none',sourceText:'',createdAt:startAt,updatedAt:startAt,googleReadOnly:true,
  };
}
export function useGoogleCalendar(selected:string){
  const {account,registry,rows,message}=useGoogleState();
  const local=useSchedules();
  const month=selected.slice(0,7);
  const subject=account?.connected ? account.subject : '';
  const refresh=useCallback(()=>{
    currentDate=month+'-01';
    if(subject) void sync(subject,false);
  },[month,subject]);
  useFocusEffect(refresh);
  return useMemo(()=>{
    const linkedIds=new Set<string>();
    const events:ScheduleDoc[]=[];
    let changed=0;
    if(subject) {
      const existing=new Set(local.data?.map(row=>row.id));
      const links=new Map(registry.links.map(link=>[link.remote,link]));
      for (const {calendar,event} of rows) {
        const link=calendar===registry.calendar && links.get(event.id);
        if (link && existing.has(link.local)) {
          if (link.etag!==event.etag) changed++;
          linkedIds.add(link.local);
          continue;
        }
        const item=toRow(calendar,event);
        if (item) events.push(item);
      }
    }
    const conflict=changed ? 'Google에서 변경된 일정 '+changed+'건은 기기 기준으로 표시합니다. Google 캘린더에서 원본을 확인해 주세요.' : null;
    return {connected:!!subject,events,linkedIds,message:message??conflict,refresh};
  },[local.data,subject,registry,rows,message,refresh]);
}
