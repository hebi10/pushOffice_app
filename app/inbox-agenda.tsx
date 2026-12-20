import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, FlatList, Linking, Pressable, Text, View } from 'react-native';
import { PushOfficeNative, type InboxAgendaSnapshot } from '@/modules/push-office-native';
import { AssistantButton, AssistantTextField, assistantStyles as s } from '@/src/components/AssistantUI';
import { SettingsActionRow, SettingsGroup, SettingsNote, SettingsToggleRow } from '@/src/components/settings/SettingsUI';
import { showNotice } from '@/src/components/ui/toast';
import { useTheme } from '@/src/contexts/ThemeContext';
import { agendaDateRange, agendaDays, agendaDestination, agendaTime } from '@/src/features/inbox/agenda';
import { InboxPager } from '@/src/features/inbox/InboxPager';
import { Notice, Sheet, styles } from '@/src/features/inbox/InboxUI';
import { Inbox, type InboxItem } from '@/src/features/inbox/native';
import { ReviewSheet } from '@/src/features/inbox/ReviewSheet';
import { useInbox, useRetainedReview } from '@/src/features/inbox/useInbox';
import { requestNotificationPermission } from '@/src/features/notifications/permission';
import { useClock } from '@/src/features/notifications/useNativeAssistant';
import { uiTypography } from '@/src/lib/designTokens';
import { useAdaptiveLayout } from '@/src/lib/useAdaptiveLayout';
import { useAppSelector } from '@/src/store/store';

type Days=InboxAgendaSnapshot['days'];

function ReviewCandidates({days,close}:{days:Days;close:()=>void}) {
  const [page,setPage]=useState(1);
  const [items,setItems]=useState<InboxItem[]|null>(null);
  const query=useMemo(()=>({mode:'home' as const,filter:'schedule' as const,agendaDays:days,page,size:30}),[days,page]);
  const {data,error,refresh}=useInbox(query);
  useRetainedReview(data,items,setItems);
  const allowed=!!data?.accessGranted && data.settings.enabled;
  const initial=useRef(true);
  useEffect(()=>{
    if (error || (data && !allowed)) {
      setItems(null);
    } else if (data && initial.current) {
      initial.current=false;
      if (data.total<=query.size && data.items.length) setItems(data.items);
    }
  },[error,data,allowed,query.size]);
  if (items) return <ReviewSheet items={items} visible={allowed} onDismiss={close} refresh={refresh}/>;
  return <Sheet title="일정 후보 검토" onDismiss={close}>
    {error ? <Notice error>후보를 불러오지 못했어요.</Notice> : !data ? <Notice>후보를 확인하고 있어요.</Notice> :
      !allowed ? <Notice>알림 접근과 수집 설정을 확인해 주세요.</Notice> :
      !data.items.length ? <Notice>이 기간에 검토할 후보가 없어요.</Notice> : <>
        <Notice>날짜를 확인하고 저장할 항목을 선택하세요. 시간이 비어 있으면 직접 입력할 수 있어요.</Notice>
        <InboxPager total={data.total} page={data.page} size={query.size} onPage={setPage}/>
        <AssistantButton label={data.items.length+'건 정리 미리보기'} icon="checkmark-done-outline" onPress={()=>setItems(data.items)}/>
      </>}
  </Sheet>;
}

function TimeEditor({time,busy,save}:{time:string;busy:boolean;save:(value:string)=>void}) {
  const [hour,setHour]=useState(time.slice(0,2));
  const [minute,setMinute]=useState(time.slice(3));
  const value=agendaTime(hour,minute);
  return <View style={styles.stack}>
    <View style={styles.row}>
      <View style={styles.flex}><AssistantTextField label="시 (0–23)" value={hour} onChangeText={setHour} keyboardType="number-pad" maxLength={2}/></View>
      <View style={styles.flex}><AssistantTextField label="분 (0–59)" value={minute} onChangeText={setMinute} keyboardType="number-pad" maxLength={2}/></View>
    </View>
    {!value && <Notice error>00시 00분부터 23시 59분 사이로 입력해 주세요.</Notice>}
    <AssistantButton icon="checkmark" busy={busy} disabled={!value || busy} label="시간 저장" onPress={()=>{ if (value) save(value); }}/>
  </View>;
}

export default function InboxAgendaScreen() {
  const {colors}=useTheme();
  const {narrow}=useAdaptiveLayout();
  const push=useAppSelector(x=>x.settings.pushEnabled);
  const [data,setData]=useState<InboxAgendaSnapshot>();
  const [busy,setBusy]=useState(false);
  const [editing,setEditing]=useState(false);
  const [review,setReview]=useState<Days|null>(null);
  const [error,setError]=useState('');
  const refresh=useRef<()=>void>(()=>{});
  const reload=()=>refresh.current();
  const now=useClock();
  const day=new Date(now).toDateString();
  const saving=useRef(false);
  useEffect(()=>{ refresh.current(); },[day]);
  useFocusEffect(useCallback(()=>{
    let active=true;
    let generation=0;
    const read=()=>{
      if (AppState.currentState!=='active' || saving.current) return;
      const current=++generation;
      void PushOfficeNative.getInboxAgenda().then(result=>{
        if (active && current===generation && !saving.current) {
          setData(result);
          setError('');
        }
      }).catch(()=>{
        if (active && current===generation) setError('일정 요약을 불러오지 못했어요. 다시 시도해 주세요.');
      });
    };
    refresh.current=read;
    read();
    const app=AppState.addEventListener('change',state=>{
      if (state==='active') read();
      else generation++;
    });
    const events=PushOfficeNative.addListener('schedulesChanged',read);
    const unsubscribe=Inbox.subscribe(read);
    return ()=>{ active=false; refresh.current=()=>{}; unsubscribe(); app.remove(); events.remove(); };
  },[]));

  const save=async (change:Partial<Pick<InboxAgendaSnapshot,'days'|'time'|'enabled'>>)=>{
    if (!data || saving.current) return;
    saving.current=true;
    setBusy(true);
    let completed=false;
    try {
      const next={...data,...change};
      if (change.enabled) {
        if (!push) return;
        const permission=await requestNotificationPermission();
        if (!permission || !(await PushOfficeNative.getInboxAgenda()).notificationsAllowed) return;
      }
      const updated=await PushOfficeNative.configureInboxAgenda(next.days,next.enabled,next.time);
      completed=true;
      setData(updated);
      setError('');
      if (change.time) setEditing(false);
    } catch {
      showNotice('요약 설정 확인','설정 또는 알림 예약을 마치지 못했어요. 저장된 값을 다시 확인해 주세요.');
    } finally {
      saving.current=false;
      setBusy(false);
      if (!completed) reload();
    }
  };
  const pin=async ()=>{
    try {
      if (!await PushOfficeNative.requestPinWidget('inboxAgenda')) {
        showNotice('위젯 직접 추가','홈 화면을 길게 누른 뒤 위젯에서 Push Office의 알림 일정 요약을 선택하세요.');
      }
    } catch { showNotice('위젯 추가','홈 화면 위젯 목록에서 알림 일정 요약을 추가해 주세요.'); }
  };
  if (!data || error) return <View style={[s.content,{backgroundColor:colors.background}]}>
    {error ? <><Notice error>{error}</Notice><AssistantButton label="다시 불러오기" icon="refresh" onPress={reload}/></> :
      <Notice>알림에서 만든 일정을 불러오고 있어요.</Notice>}
  </View>;
  const {days,enabled,time,events,pending}=data;
  return <>
    <FlatList data={events} style={{backgroundColor:colors.background}} contentContainerStyle={s.content}
      keyboardShouldPersistTaps="handled" keyExtractor={event=>event.id+':'+(event.occurrenceAt ?? '')}
      ListHeaderComponent={<View style={styles.stack}>
        <View accessibilityRole="radiogroup" accessibilityLabel="요약 기간" style={styles.wrap}>
          {agendaDays.map(value=>{
            const selected=days===value;
            return <Pressable key={value} accessibilityRole="radio" accessibilityState={{checked:selected,disabled:busy}}
              disabled={busy} onPress={()=>{ if (!selected) void save({days:value}); }}
              style={[styles.touch,narrow && {flexBasis:'46%'},{flexGrow:1,paddingHorizontal:10,borderRadius:24,borderWidth:1,
                borderColor:selected?colors.primary:colors.surfaceBorder,backgroundColor:selected?colors.primary:colors.surface}]}>
              <Text style={[uiTypography.button,{color:selected?colors.onPrimary:colors.text}]}>{value===1?'오늘':value+'일 이내'}</Text>
            </Pressable>;
          })}
        </View>
        <View style={[styles.card,{backgroundColor:colors.surface,borderColor:colors.surfaceBorder}]}>
          <Text style={[s.subtitle,{color:colors.textSecondary}]}>{agendaDateRange(days,new Date(now))}</Text>
          <Text accessibilityLiveRegion="polite" style={[s.heading,{color:colors.text}]}>저장한 일정 {events.length}건</Text>
          <Notice>알림과 메모에서 저장한 일정을 오늘부터 모아 봐요.</Notice>
          {!!pending && <AssistantButton label={'일정 후보 '+pending+'건 검토'} icon="checkmark-done-outline"
            disabled={busy} onPress={()=>setReview(days)} />}
        </View>
        <SettingsGroup title="요약 받아보기" icon="notifications-outline">
          <SettingsToggleRow icon="phone-portrait-outline" title="매일 앱 알림 받기" value={enabled}
            disabled={busy || (!push && !enabled)}
            description={push?'일정이나 후보가 있는 날에만 보내요.':'전체 일정 알림이 꺼져 있어 발송을 쉬고 있어요.'}
            onValueChange={value=>void save({enabled:value})}/>
          {!push && <SettingsActionRow icon="settings-outline" title="전체 일정 알림 설정" onPress={()=>router.navigate('/(tabs)/settings')}/>}
          {push && !data.notificationsAllowed && <SettingsActionRow icon="alert-circle-outline" title="기기 알림 허용하기"
            description="Android에서 Push Office 알림을 허용해 주세요." onPress={()=>void Linking.openSettings().catch(()=>showNotice('알림 권한','기기 설정에서 알림을 허용해 주세요.'))}/>}
          <SettingsActionRow icon="time-outline" title="받을 시간" status={time} expanded={editing}
            description={enabled && push && data.timing==='inexact'?'기기 설정에 따라 알림이 조금 늦게 올 수 있어요.':undefined}
            busy={busy} onPress={()=>setEditing(v=>!v)}/>
          {editing && <TimeEditor time={time} busy={busy} save={value=>void save({time:value})}/>}
          <SettingsActionRow icon="grid-outline" title="홈 화면에 위젯 추가" busy={busy} onPress={()=>void pin()}/>
          <SettingsNote>선택한 기간이 앱 알림과 위젯에 함께 적용돼요. 저장한 일정의 제목과 시간, 미확정 후보 수가 표시돼요.</SettingsNote>
        </SettingsGroup>
        <Text accessibilityRole="header" style={[uiTypography.sectionTitle,{color:colors.text}]}>날짜순 일정</Text>
      </View>}
      ListEmptyComponent={<Notice>{pending?'검토한 후보를 일정으로 저장하면 여기에 표시돼요.':'이 기간에 알림에서 저장한 일정이 없어요.'}</Notice>}
      renderItem={({item})=><Pressable accessibilityRole="button" accessibilityHint="일정 상세 보기"
        onPress={()=>router.push(agendaDestination(item))}
        style={[styles.card,styles.row,{backgroundColor:colors.surface,borderColor:colors.surfaceBorder}]}>
        <View style={[styles.flex,!narrow && styles.row]}>
          <Text style={[s.subtitle,{color:colors.textSecondary}]}>{item.time}</Text>
          <Text style={[s.body,!narrow && styles.flex,{color:colors.text,fontWeight:'600'}]}>{item.title}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textSecondary}/>
      </Pressable>}/>
    {review!==null && <ReviewCandidates days={review} close={()=>{setReview(null);reload();}}/>}
  </>;
}
