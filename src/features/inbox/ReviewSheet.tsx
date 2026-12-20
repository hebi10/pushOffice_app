import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { AssistantButton, AssistantTextField, assistantStyles as s } from '@/src/components/AssistantUI';
import { useTheme } from '@/src/contexts/ThemeContext';
import { GoogleScheduleTransfer, useGoogleTransferLabel } from '@/src/features/google';
import { savedScheduleIds } from '@/src/features/google/calendar';
import { reminderCapabilities, useClock } from '@/src/features/notifications/useNativeAssistant';
import { dayjs } from '@/src/lib/time';
import { useAdaptiveLayout } from '@/src/lib/useAdaptiveLayout';
import { Badge, labels, Notice, Sheet, styles } from './InboxUI';
import { Inbox, type InboxChoice, type InboxItem, type InboxKind } from './native';
import { draftFor, parseStart, selectedChoices, type Draft } from './review';

export function StartFields({ date, setDate, time, setTime }: {
  date:string; time:string; setDate:(s:string)=>void; setTime:(s:string)=>void;
}) {
  const { narrow } = useAdaptiveLayout();
  return <View style={narrow ? styles.stack : styles.row}>
    <View style={!narrow && styles.flex}><AssistantTextField label="날짜 (연월일)" keyboardType="number-pad"
      value={date} maxLength={8} placeholder="20270115" onChangeText={v=>setDate(v.replace(/\D/g,''))} /></View>
    <View style={!narrow && styles.flex}><AssistantTextField label="시간 (24시간제)" keyboardType="number-pad"
      value={time} maxLength={4} placeholder="1530" onChangeText={v=>setTime(v.replace(/\D/g,''))} /></View>
  </View>;
}

type Editing = { index:number; title:string; kind:InboxKind; date:string; time:string };

function EditChoice({ draft, item, form, setForm, apply, cancel }: {
  draft:Draft; item:InboxItem; form:Editing; setForm:(form:Editing)=>void; apply:(d:Draft)=>void; cancel:()=>void;
}) {
  const { colors } = useTheme();
  const { kind, title, date, time } = form;
  const startAt = parseStart(date,time);
  const needsTime = kind === 'schedule' && (!startAt || startAt <= Date.now());
  return <View style={styles.stack}>
    <Notice>{item.sourceApp} · {dayjs(item.receivedAt).format('M월 D일 HH:mm')}</Notice>
    <Text style={[s.body,{color:colors.text}]}>{item.title}{item.title ? '\n' : ''}{item.body}</Text>
    <View style={styles.wrap}>
      {(['schedule','memo','ignore'] as InboxKind[]).filter(k=>item.state!=='ignore' || k!=='ignore').map(k=>
        <AssistantButton key={k} label={labels[k]} icon={k === kind ? 'radio-button-on' : 'radio-button-off'}
          secondary={k !== kind} onPress={()=>setForm({...form,kind:k})} />)}
    </View>
    {kind !== 'ignore' && <AssistantTextField label="제목" value={title} onChangeText={value=>setForm({...form,title:value})} maxLength={120} />}
    {kind === 'schedule' && <>
      <StartFields date={date} time={time} setDate={v=>setForm({...form,date:v})} setTime={v=>setForm({...form,time:v})} />
      <Notice>{needsTime ? '앞으로의 날짜와 시간을 입력해 주세요. 미완성 일정은 나중에 정리할 수 있어요.' :
        dayjs(startAt).format('YYYY년 M월 D일 (ddd) HH:mm')}</Notice>
    </>}
    <AssistantButton label={needsTime ? '나중에 정리' : '선택에 반영'} icon="checkmark"
      disabled={kind !== 'ignore' && !title.trim()}
      onPress={()=>apply({...draft,title:title.trim(),kind,startAt:needsTime ? null : startAt,checked:!needsTime})} />
    <AssistantButton label="취소" icon="close" secondary onPress={cancel} />
  </View>;
}

type SavedChoice = InboxChoice & { scheduleId?:string };

function SavedSchedules({rows,busy,open}:{rows:SavedChoice[];busy:boolean;open:(id:string)=>void}) {
  const {colors}=useTheme();
  const label=useGoogleTransferLabel();
  return <>{rows.map(row=>{
    const id=row.scheduleId;
    return id ? <View key={id} style={[styles.card,{backgroundColor:colors.background,borderColor:colors.surfaceBorder}]}>
      <Text style={[s.body,{color:colors.text,fontWeight:'600'}]} numberOfLines={2}>{row.title}</Text>
      <Notice>{dayjs(row.startAt).format('YYYY년 M월 D일 (ddd) HH:mm')} · 기기 저장</Notice>
      <AssistantButton label={label(id)} icon="cloud-upload-outline" secondary disabled={busy} onPress={()=>open(id)} />
    </View> : null;
  })}</>;
}

function counts<T extends InboxChoice>(rows: T[]) {
  const schedule = rows.filter(x=>x.kind==='schedule');
  const memos = rows.filter(x=>x.kind==='memo').length;
  const ignored = rows.length-schedule.length-memos;
  const saved = schedule.length+memos;
  return { schedule, memos, ignored, saved };
}

export function ReviewSheet({ items, visible, onDismiss, refresh, example=false }: {
  items:InboxItem[]; visible:boolean; onDismiss:()=>void; refresh:()=>void; example?:boolean;
}) {
  const { colors } = useTheme();
  const { narrow } = useAdaptiveLayout();
  const now = useClock();
  const [drafts,setDrafts] = useState(()=>items.map(item=>draftFor(item,Date.now())));
  // Android unmounts a hidden Modal. Keep unfinished edits while rechecking access on resume.
  const [edit,setEdit] = useState<Editing|null>(null);
  const [result,setResult] = useState<SavedChoice[]>([]);
  const [transferId,setTransferId] = useState<string|null>(null);
  const [blocked,setBlocked] = useState(false);
  const [busy,setBusy] = useState(false);
  const saving = useRef(false);
  const [error,setError] = useState('');
  const choices = selectedChoices(drafts,now);
  const pending = counts(choices);
  const done = counts(result);
  const summary = [pending.saved && pending.saved+'건 저장', pending.ignored && pending.ignored+'건 무시'].filter(Boolean).join(' · ');
  const replace = (row:Draft) => setDrafts(list=>list.map(d=>d.id===row.id ? row : d));
  const submit = async () => {
    if (example || saving.current) return;
    const rows=selectedChoices(drafts,Date.now());
    if (rows.length !== choices.length || !rows.length) {
      setError('지난 시각이 있어요. 날짜와 시간을 다시 확인해 주세요.');
      return;
    }
    saving.current=true; setBusy(true); setError('');
    try {
      const response=await Inbox.confirm(rows);
      const saved = new Set(response.saved);
      const targets = savedScheduleIds(rows,response);
      const success = rows.filter(row=>saved.has(row.id)).map(row=>({...row,scheduleId:targets.get(row.id)}));
      setResult(previous=>[...previous,...success]);
      setDrafts(previous=>previous.filter(row=>!saved.has(row.id)));
      if (response.failed.length) setError(response.failed.length+'건을 처리하지 못했어요. 남은 항목을 확인한 뒤 다시 시도해 주세요.');
      if (success.some(row=>row.kind==='schedule')) {
        const cap = await reminderCapabilities().catch(()=>null);
        if (response.reminderFailed || cap?.notificationsAllowed === false) setBlocked(true);
      }
      refresh();
    } catch { setError('정리 결과를 확인하지 못했어요. 화면을 닫고 최신 기록을 확인해 주세요.'); }
    finally { saving.current=false; setBusy(false); }
  };
  const firstDate = done.schedule[0]?.startAt;
  const close = () => { if (edit !== null) setEdit(null); else onDismiss(); };
  const finished = result.length > 0 && !error;
  const lookup = new Map(items.map(item=>[item.id,item]));
  const heading = edit!==null?'정리 유형과 내용':finished?'정리 완료':'알림 정리 미리보기';
  return <>
  <Sheet title={example ? '예시 · '+heading : heading}
    busy={busy} onDismiss={close} visible={visible && !transferId}
    footer={edit === null && !finished ? <AssistantButton label={summary || '선택한 항목 없음'}
      icon="checkmark" busy={busy} disabled={example || !choices.length} onPress={()=>void submit()} /> : null}>
    {edit!==null ? <EditChoice draft={drafts[edit.index]} item={lookup.get(drafts[edit.index].id)!} form={edit} setForm={setEdit}
      cancel={()=>setEdit(null)} apply={d=>{replace(d);setEdit(null);}} /> : <>
      {result.length > 0 && <>
        <Notice>{['일정 '+done.schedule.length+'건 저장','메모 '+done.memos+'건 저장','무시 '+done.ignored+'건']
          .filter((_,i)=>[done.schedule.length,done.memos,done.ignored][i]>0).join(' · ')}</Notice>
        {blocked && <>
          <Notice error>일정은 저장했지만 알림을 보낼 수 없어요. 기기 알림 설정을 확인해 주세요.</Notice>
          <AssistantButton label="기기 알림 설정 열기" icon="settings-outline" secondary onPress={()=>void Linking.openSettings().catch(()=>setError('기기 설정에서 Push Office 알림을 확인해 주세요.'))} />
        </>}
        {!example && done.schedule.length>0 && <SavedSchedules rows={done.schedule} busy={busy} open={setTransferId} />}
        {finished && <>
          {!!firstDate && <AssistantButton label="달력에서 확인" icon="calendar-outline" onPress={()=>{
            onDismiss(); router.navigate({pathname:'/(tabs)/calendar',params:{date:dayjs(firstDate).format('YYYY-MM-DD')}});
          }} />}
          {done.memos>0 && <AssistantButton label="저장된 메모 보기" icon="document-text-outline" secondary onPress={()=>{
            onDismiss(); router.navigate({pathname:'/(tabs)/apps',params:{view:'memos'}});
          }} />}
          <AssistantButton label="닫기" secondary icon="close" onPress={onDismiss} />
        </>}
      </>}
      {!!error && <Notice error>{error}</Notice>}
      {!finished && <>
        <Notice>규칙으로 분류했어요. 배지를 눌러 수정하거나 체크를 풀어 나중에 정리하세요.</Notice>
        {drafts.map((draft,i)=>{
          const item=lookup.get(draft.id)!;
          const openEditor=()=>setEdit({
            index:i, title:draft.title, kind:draft.kind,
            date:draft.startAt ? dayjs(draft.startAt).format('YYYYMMDD') : item.suggestedDate?.replace(/-/g,'') ?? '',
            time:draft.startAt ? dayjs(draft.startAt).format('HHmm') : '',
          });
          const needsTime=draft.kind==='schedule' && (!draft.startAt || draft.startAt<=now);
          const description=needsTime ? (item.suggestedDate ? dayjs(item.suggestedDate).format('M월 D일')+' · 시간 확인 필요' : '날짜·시간 입력') :
            draft.kind==='schedule' ? dayjs(draft.startAt).format('M월 D일 (ddd) HH:mm')+' → 달력' :
            draft.kind==='memo' ? '저장된 메모' : '앱별 기록에만 유지';
          return <View key={draft.id} style={narrow ? { gap:4 } : styles.row}>
            <View style={[styles.row,!narrow && styles.flex]}>
              <Pressable disabled={busy} accessibilityRole="checkbox" accessibilityState={{checked:draft.checked && !needsTime}}
                accessibilityLabel={draft.title+' '+labels[draft.kind]} style={styles.touch}
                onPress={()=>needsTime ? openEditor() : replace({...draft,checked:!draft.checked})}>
                <Ionicons name={draft.checked && !needsTime ? 'checkbox' : 'square-outline'} size={26} color={colors.primary} />
              </Pressable>
              <Pressable disabled={busy} accessibilityRole="button" accessibilityHint="제목과 날짜 수정" style={[styles.flex,{minHeight:48}]} onPress={openEditor}>
                <Text style={[s.body,{color:draft.checked || needsTime ? colors.text : colors.textSecondary,fontWeight:'700'}]}>{draft.title}</Text>
                <Notice>{item.sourceApp} · {description}</Notice>
              </Pressable>
            </View>
            <Pressable disabled={busy} accessibilityRole="button" accessibilityLabel={draft.title+' 유형 변경'}
              style={[styles.touch,narrow && {alignSelf:'flex-end'}]} onPress={openEditor}>
              <Badge kind={draft.kind} text={labels[draft.kind]} />
            </Pressable>
          </View>;
        })}
      </>}
    </>}
  </Sheet>
  {transferId && <GoogleScheduleTransfer scheduleId={transferId} visible={visible} close={()=>setTransferId(null)} />}
  </>;
}
