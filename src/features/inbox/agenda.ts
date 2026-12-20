import type { InboxAgendaEvent } from '../../../modules/push-office-native';

export const agendaDays=[1,3,7,14] as const;

export function agendaDateRange(days:number, today:Date) {
  const last=new Date(today.getFullYear(),today.getMonth(),today.getDate()+days-1);
  const label=(date:Date)=>(date.getMonth()+1)+'월 '+date.getDate()+'일';
  return days===1 ? label(today) : label(today)+' – '+label(last);
}

export function agendaTime(hour:string,minute:string) {
  if (!/^(?:[01]?\d|2[0-3])$/.test(hour) || !/^[0-5]?\d$/.test(minute)) return null;
  return hour.padStart(2,'0')+':'+minute.padStart(2,'0');
}

export function agendaDestination({id,occurrenceAt}:InboxAgendaEvent) {
  return occurrenceAt == null ? {pathname:'/schedule/[id]' as const, params:{id}} :
    {pathname:'/schedule-occurrence' as const,params:{id,at:String(occurrenceAt)}};
}
