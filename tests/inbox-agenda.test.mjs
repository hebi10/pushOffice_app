import test from 'node:test';
import assert from 'node:assert/strict';
import { createLaunchIntentController } from '../src/features/notifications/launchIntent.ts';
import { agendaDays, agendaDateRange, agendaTime, agendaDestination } from '../src/features/inbox/agenda.ts';

test('a push or widget opens the same local summary without injecting settings or item text',async()=>{
  const paths=[];
  const nav=createLaunchIntentController({replace:p=>paths.push(p),currentPath:()=>'/calendar'});
  await nav.initialize(async()=> 'pushofficeapp://inbox-agenda');
  assert.deepEqual(paths,[]);
  nav.setReadiness({localReady:true,navigationReady:true});
  nav.receive('pushofficeapp://inbox-agenda?days=99&enabled=1');
  nav.receive('https://inbox-agenda');
  assert.deepEqual(paths,['/inbox-agenda','/inbox-agenda']);
  nav.dispose();
});
test('summary includes today and displays the last local date, not an elapsed-hours cutoff',()=>{
  assert.deepEqual(agendaDays,[1,3,7,14]);
  const now=new Date(2026,11,30,23,59);
  assert.deepEqual(agendaDays.map(days=>agendaDateRange(days,now)),[
    '12월 30일','12월 30일 – 1월 1일','12월 30일 – 1월 5일','12월 30일 – 1월 12일',
  ]);
});
test('daily time accepts local 24 hour values and rejects ambiguous or out of range input',()=>{
  assert.equal(agendaTime('0','0'),'00:00');
  assert.equal(agendaTime('9','05'),'09:05');
  assert.equal(agendaTime('23','59'),'23:59');
  for (const v of [['24','00'],['00','60'],['','0'],['000','09'],['12',''],['-1','2']]) assert.equal(agendaTime(...v),null);
});
test('a recurring row opens its exact occurrence and a single event opens its own detail',()=>{
  assert.deepEqual(agendaDestination({id:'a',occurrenceAt:null}),{pathname:'/schedule/[id]',params:{id:'a'}});
  assert.deepEqual(agendaDestination({id:'b',occurrenceAt:42}),{pathname:'/schedule-occurrence',params:{id:'b',at:'42'}});
});
