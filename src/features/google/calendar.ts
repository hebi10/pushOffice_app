import type { ScheduleDoc } from '../../types';
import type { InboxChoice, InboxResult } from '../inbox/native';

type When = { dateTime?: string; timeZone?: string; date?: string };
export type RemoteEvent = { id: string; etag?: string; summary?: string; status?: string; start?: When; end?: When };
export type Draft = { id:string; title:string; start:number; end:number; zone:string; revision:number; allDay:boolean; hasLocalInput:boolean };
type Payload = { summary:string; start:When; end:When };
type ApiValue = Partial<RemoteEvent> & { nextPageToken?:string; items?:RemoteEvent[] };
export type Request = (method:'GET'|'POST'|'PATCH',path:string,data?:object,etag?:string) =>
  Promise<{status:number;value?:ApiValue}>;

export class CalendarError extends Error {}
class MissingCalendar extends CalendarError {}
// An event endpoint alone cannot distinguish a deleted event from a missing calendar.
export class MissingEventTarget extends CalendarError {}
const conflict = (status?:number) => {
  const message='Google에서 변경되었거나 삭제된 일정과 충돌합니다. 원본을 확인해 주세요.';
  return status===404 || status===410 ? new MissingEventTarget(message) : new CalendarError(message);
};
const unavailable = () => new CalendarError('연결과 권한을 확인한 뒤 다시 시도해 주세요.');

export function draftFor(item:ScheduleDoc):Draft|null {
  if (!item.id || item.repeatType!=='none' || item.excludedStarts?.length || item.type==='memo') return null;
  const start=item.startAt.toMillis();
  const allDay=!!item.isAllDay;
  const tomorrow=new Date(start);
  tomorrow.setDate(tomorrow.getDate()+1);
  return {
    // Inbox-created schedules have no input text. A backup can omit the
    // source map, so absence from that map alone cannot establish origin.
    id:item.id, title:item.title, start, allDay, hasLocalInput:!!item.sourceText?.trim(), revision:item.updatedAt.toMillis(),
    end:item.endAt?.toMillis() ?? (allDay ? tomorrow.getTime() : start+3600000),
    zone:item.anchorZone || Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

// A suggested local title may be the entire notification body. A failed source
// lookup must never silently promote it to a Google event title.
export function forSelection(draft:Draft,sources:Record<string,string>|null):Draft {
  return !draft.hasLocalInput || !sources || Object.prototype.hasOwnProperty.call(sources,draft.id) ? {...draft,title:''} : draft;
}

export function savedScheduleIds(rows:InboxChoice[],result:InboxResult) {
  const saved=new Set(result.saved);
  const ids=new Map<string,string>();
  for (const row of rows) {
    const scheduleId=result.scheduleIds?.[row.id];
    if (row.kind==='schedule' && saved.has(row.id) && scheduleId) ids.set(row.id,scheduleId);
  }
  return ids;
}

export function transferActions(connected:boolean,registry:{links:{local:string}[];pending:string[];missing?:boolean}) {
  const actions=new Map<string,'update'|'retry'>();
  if (!connected) return actions;
  if (!registry.missing) for (const link of registry.links) actions.set(link.local,'update');
  for (const id of registry.pending) actions.set(id,'retry');
  return actions;
}

// These are fixed choices. Never suggest a phrase from the original notification.
export const quickTitles=['회의','약속','예약','마감'] as const;

export function singleDraft(id:string,item?:ScheduleDoc|null):Draft|null {
  if (!item || item.id!==id || ('googleReadOnly' in item && item.googleReadOnly)) return null;
  const draft=draftFor(item);
  // Single-event transfers never copy a title from an inbox item or a restored schedule.
  return draft && forSelection(draft,null);
}

export function singleTransferStep(account:{connected:boolean;writeAllowed:boolean}|null,draft:Draft,title:string,accepted=false) {
  if (!account) return {kind:'login'} as const;
  if (!account.connected) return {kind:'read'} as const;
  const selected={...draft,title:title.trim()};
  try {
    payloadFor(selected);
  } catch (error) {
    return {kind:'invalid',message:error instanceof CalendarError ? error.message : '날짜와 시간을 확인해 주세요.'} as const;
  }
  if (!account.writeAllowed && !accepted) return {kind:'write'} as const;
  return {kind:'send',draft:selected} as const;
}

function civilDate(ms:number) {
  const d=new Date(ms);
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}

export function payloadFor(d:Draft):Payload {
  const summary=d.title.trim();
  if (!summary || summary.length>120 || /인증\s*(번호|코드)|비밀\s*번호|보안\s*코드|OTP|일회용|verification code|security code|결제|계좌|은행|\b\d{4,8}\b|[\r\n]/i.test(summary))
    throw new CalendarError('민감한 정보와 숫자 코드를 제외하고 전송할 제목을 입력해 주세요.');
  if (d.end<=d.start) throw new CalendarError('종료 시각을 확인해 주세요.');
  if (d.allDay) {
    const start=civilDate(d.start), end=civilDate(d.end);
    if (start>=end) throw new CalendarError('종일 일정의 종료일을 확인해 주세요.');
    return {summary,start:{date:start},end:{date:end}};
  }
  const time=(ms:number)=>({dateTime:new Date(ms).toISOString(), timeZone:d.zone});
  return {summary,start:time(d.start),end:time(d.end)};
}

function millis(v?:When) {
  if (v?.dateTime) return Date.parse(v.dateTime);
  if (!v?.date) return NaN;
  const [year,month,day]=v.date.split('-').map(Number);
  return new Date(year,month-1,day).getTime();
}
export function eventTimes(event:Pick<RemoteEvent,'start'|'end'>) {
  const start=millis(event.start),end=millis(event.end);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end<=start) return null;
  return {start,end,allDay:!!event.start?.date};
}

const fields='id,etag,status,summary,start,end';
const pathFor=(calendar:string)=>'/calendars/'+encodeURIComponent(calendar)+'/events';
const success=(status:number)=>status>=200 && status<300;

export async function listEvents(request:Request,calendar:string,selected:string) {
  const [y,m]=selected.split('-').map(Number);
  // Both ends include 7 extra civil days for the week crossing a month boundary.
  const min=new Date(y,m-1,-6), max=new Date(y,m,8);
  const path=pathFor(calendar)+'?singleEvents=true&orderBy=startTime&maxResults=250&timeMin='+
    encodeURIComponent(min.toISOString())+'&timeMax='+encodeURIComponent(max.toISOString())+
    '&fields='+encodeURIComponent('nextPageToken,items('+fields+')');
  const rows:RemoteEvent[]=[];
  let token:string|undefined;
  const seen=new Set<string>();
  do {
    const {status,value}=await request('GET',path+(token?'&pageToken='+encodeURIComponent(token):''));
    if (!token && (status===404 || status===410)) throw new MissingCalendar('Google 달력을 찾을 수 없어요.');
    if (!success(status) || !value) throw unavailable();
    rows.push(...(value.items??[]).filter(row=>row.status!=='cancelled'));
    token=value.nextPageToken;
    if (token && seen.has(token)) throw unavailable();
    if (token) seen.add(token);
  } while (token);
  return rows;
}

export async function readCalendars(request:Request,selected:string,calendar?:string) {
  const primary=await listEvents(request,'primary',selected);
  const rows=primary.map(event=>({calendar:'primary',event}));
  if (calendar) {
    try {
      const events=await listEvents(request,calendar,selected);
      rows.push(...events.map(event=>({calendar,event})));
    } catch (error) {
      if (!(error instanceof MissingCalendar)) throw error;
      return {rows,missing:true};
    }
  }
  return {rows,missing:false};
}

/** A deterministic event ID handles a lost insert response. Never patch without the previous ETag. */
export async function saveEvent(request:Request,calendar:string,id:string,data:Payload,etag?:string) {
  const path=pathFor(calendar);
  const target=path+'/'+encodeURIComponent(id)+'?fields='+fields;
  if (!etag) {
    const inserted=await request('POST',path+'?fields='+fields,{id,...data});
    if (success(inserted.status) && inserted.value?.etag) return inserted.value.etag;
    if (inserted.status===404 || inserted.status===410)
      throw new MissingEventTarget('전용 달력에 등록하지 못했어요. 연결 상태를 확인해 주세요.');
    if (inserted.status!==409) throw unavailable();
  }
  const {status,value}=await request('GET',target);
  if (status===404 || status===410 || value?.status==='cancelled') throw conflict(status);
  if (!success(status) || !value?.etag || value.id!==id) throw unavailable();
  const expected=eventTimes(data), actual=eventTimes(value);
  if (value.summary===data.summary && actual && expected &&
      actual.allDay===expected.allDay && actual.start===expected.start && actual.end===expected.end)
    return value.etag;
  if (!etag || etag!==value.etag) throw conflict();
  const patched=await request('PATCH',target,data,etag);
  if ([404,410,412].includes(patched.status)) throw conflict(patched.status);
  if (!success(patched.status) || !patched.value?.etag) throw unavailable();
  return patched.value.etag;
}
