import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AssistantButton, AssistantTextField } from '@/src/components/AssistantUI';
import { AppDialog } from '@/src/components/ui/AppDialog';
import { SettingsActionRow, SettingsGroup, SettingsNote, SettingsToggleRow } from '@/src/components/settings/SettingsUI';
import { useTheme } from '@/src/contexts/ThemeContext';
import { uiSpacing, uiTypography } from '@/src/lib/designTokens';
import { dayjs } from '@/src/lib/time';
import type { ScheduleDoc } from '@/src/types';
import { useSchedules } from '../schedules';
import { Inbox } from '../inbox/native';
import { draftFor, forSelection, type Draft } from './calendar';
import { connect, disconnect, login, send, sync, useGoogleState } from './session';

export { isGoogleEvent, useGoogleCalendar } from './session';

export function GoogleEventRow({schedule}:{schedule:ScheduleDoc}) {
  const { colors,isDark }=useTheme();
  const start=dayjs(schedule.startAt.toDate()),end=dayjs(schedule.endAt?.toDate());
  const time=schedule.isAllDay?'종일':start.format('HH:mm')+' – '+end.format(start.isSame(end,'day')?'HH:mm':'M월 D일 HH:mm');
  return <View style={[styles.row,{backgroundColor:colors.surface}]}>
    <Text style={[uiTypography.body,{color:colors.text}]}>{time}</Text>
    <View style={styles.grow}>
      <Text style={[uiTypography.sectionTitle,{color:colors.text}]}>{schedule.title}</Text>
      <Text style={[uiTypography.caption,{color:isDark?'#9DC1FF':'#184BA3'}]}>Google 캘린더 · 읽기 전용</Text>
    </View>
  </View>;
}

function describe(item:Draft) {
  if (item.allDay) return dayjs(item.start).format('YYYY.MM.DD')+' – '+dayjs(item.end).subtract(1,'day').format('YYYY.MM.DD')+' 종일';
  return dayjs(item.start).tz(item.zone).format('YYYY.MM.DD HH:mm')+' – '+
    dayjs(item.end).tz(item.zone).format('YYYY.MM.DD HH:mm')+' ('+item.zone+')';
}

function SendPanel({subject,email,close}:{subject:string;email:string;close:()=>void}) {
  const {colors}=useTheme();
  const {registry,message,busy}=useGoogleState();
  const schedules=useSchedules();
  const [chosen,setChosen]=useState<Map<string,Draft>>(new Map());
  const [preview,setPreview]=useState(false);
  const [origin,setOrigin]=useState<{records:typeof schedules.data;sources:Record<string,string>}>();
  useEffect(()=>{
    if (!schedules.data) return;
    let active=true;
    const records=schedules.data;
    void Inbox.snapshot().then(({sources})=>{
      if (active) setOrigin({records,sources});
    }).catch(()=>{if (active) setOrigin(undefined);});
    return ()=>{active=false;};
  },[schedules.data]);
  const sources=origin && origin.records===schedules.data ? origin.sources : null;
  const available=useMemo(()=>{
    const pending=new Set(registry.pending);
    return (schedules.data??[]).map(draftFor).filter((d):d is Draft=>!!d)
      .sort((a,b)=>Number(pending.has(b.id))-Number(pending.has(a.id)) || b.start-a.start);
  },[registry.pending,schedules.data]);
  function toggle(item:Draft){
    const next=new Map(chosen);
    if (next.has(item.id)) next.delete(item.id);
    else next.set(item.id,forSelection(item,sources));
    setChosen(next);
  }
  const selected=Array.from(chosen.values());
  const needsTitle=selected.some(d=>!d.title.trim());
  const replacement=registry.missing?registry.calendar:undefined;
  function confirm(){
    if (needsTitle || !selected.length || busy) return;
    if(!preview) {setPreview(true);return;}
    void send(subject,selected,replacement).then(ok=>{
      if (ok) close();
      else {setChosen(new Map());setPreview(false);}
    });
  }
  return <Modal visible animationType="slide" onRequestClose={()=>{if(!busy)close();}}>
    <SafeAreaView style={[styles.sheet,{backgroundColor:colors.background}]}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[uiTypography.dialogTitle,{color:colors.text}]}>{preview?'전송 내용 확인':'보낼 일정 선택'}</Text>
        <Text style={[uiTypography.body,{color:colors.text}]}>{email} · Push Office 전용 달력</Text>
        {replacement?<Text accessibilityLiveRegion="polite" style={[uiTypography.body,{color:colors.text}]}>기존 전용 달력을 찾지 못했어요. 전송을 확정하면 새 전용 달력을 만들고 선택한 일정을 새로 등록합니다. 기존 달력과의 연결은 끊어집니다.</Text>:null}
        <Text style={[uiTypography.body,{color:colors.textSecondary}]}>선택한 일정의 제목과 날짜·시간만 전송합니다. 메모와 알림 원문은 보내지 않습니다. 종료 시간이 없으면 1시간으로 표시하며, 종일 일정은 날짜만 보냅니다. 전송용 제목은 여기서 바꿀 수 있어요.</Text>
        <Text style={[uiTypography.caption,{color:colors.textSecondary}]}>반복 일정과 예외 회차가 있는 원본은 기기에만 유지합니다. 기기에서 삭제해도 Google에 등록한 일정은 남습니다.</Text>
        {message?<Text accessibilityLiveRegion="polite" style={[uiTypography.body,{color:colors.text}]}>{message}</Text>:null}
        {!preview && available.length>0?<AssistantButton secondary icon="checkbox-outline" label={chosen.size===available.length?'전체 해제':'전체 선택'}
          onPress={()=>setChosen(chosen.size===available.length?new Map():new Map(available.map(d=>[d.id,chosen.get(d.id)??forSelection(d,sources)])))} />:null}
        {!available.length?<Text style={[uiTypography.body,{color:colors.textSecondary}]}>{schedules.isLoading?'일정을 불러오는 중입니다.':schedules.isError?'일정을 불러오지 못했어요.':'보낼 수 있는 일정이 없습니다.'}</Text>:null}
        {(preview?selected:available).map(item=>{
          const active=chosen.get(item.id);
          const linked=!replacement && registry.links.some(l=>l.local===item.id);
          const action=linked?'수정':'신규';
          return <View key={item.id} style={[styles.choice,{backgroundColor:colors.surface,borderColor:colors.surfaceBorder}]}>
            <Pressable accessibilityRole="checkbox" accessibilityState={{checked:!!active,disabled:preview}} disabled={preview}
              onPress={()=>toggle(item)} style={styles.row}>
              <Ionicons size={24} name={active?'checkbox':'square-outline'} color={colors.text} />
              <View style={styles.grow}>
                <Text style={[uiTypography.body,{color:colors.text}]}>{item.title}</Text>
                <Text style={[uiTypography.caption,{color:colors.textSecondary}]}>{describe(item)}</Text>
                <Text style={[uiTypography.caption,{color:colors.textSecondary}]}>{action}{registry.pending.includes(item.id)?' · 전송 대기':''}</Text>
              </View>
            </Pressable>
            {active&&!preview?<AssistantTextField label="Google에 보낼 제목" maxLength={120} editable={!busy} value={active.title}
              onChangeText={title=>setChosen(new Map(chosen).set(item.id,{...active,title}))}/>:null}
          </View>;
        })}
        {needsTitle?<Text accessibilityLiveRegion="polite" style={[uiTypography.body,{color:colors.text}]}>알림에서 만든 일정이나 출처를 확인할 수 없는 일정은 전송할 제목을 직접 입력해 주세요.</Text>:null}
        <AssistantButton icon="cloud-upload-outline" busy={busy} disabled={!chosen.size || needsTitle}
          label={preview && replacement?'새 달력에 '+chosen.size+'건 등록':String(chosen.size)+(preview?'건 Google에 보내기':'건 미리보기')} onPress={confirm} />
        <AssistantButton icon="arrow-back-outline" disabled={busy} label={preview?'다시 선택':'기기에만 유지'} secondary onPress={()=>preview?setPreview(false):close()} />
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}

export function GoogleAccountPanel() {
  const {account,registry,busy,message}=useGoogleState();
  const [panel,setPanel]=useState<'send'|'choice'|'disconnect'|'logout'|null>(null);
  const {colors}=useTheme();
  const connected=account?.connected;
  const details=registry.synced?'마지막 동기화 '+dayjs(registry.synced).format('M월 D일 HH:mm'):'동기화 기록 없음';
  const prompt=panel==='choice';
  const logout=panel==='logout';
  return <View style={{gap:uiSpacing.sm}}>
    <SettingsGroup icon="person-outline" title={account?.name || '이 기기에서 사용 중'} description={account?.email || '로그인하면 Google 캘린더를 연결할 수 있어요.'}>
      {!account?<SettingsActionRow icon="logo-google" title="Google로 로그인" description="Firebase 인증으로 로그인합니다. 처음이면 앱 계정이 생성돼요." busy={busy} onPress={()=>void login()} />:<>
        <SettingsToggleRow icon="calendar-outline" title="Google 캘린더 연동"
          description={connected?details:'기본 달력 조회와 Push Office 전용 달력에 선택한 일정만 저장'}
          value={!!connected} disabled={busy} onValueChange={enabled=>{
            if (!enabled) setPanel('disconnect');
            else void connect(account.subject).then(ok=>{if(ok)setPanel('choice');});
          }} />
        {connected?<><SettingsActionRow icon="sync-outline" title="수동 동기화" description="Google 일정을 다시 불러옵니다." busy={busy} onPress={()=>void sync(account.subject)} />
          <SettingsActionRow icon="cloud-upload-outline" title="선택한 일정 보내기" busy={busy}
            description={registry.pending.length?'전송 대기 '+registry.pending.length+'건 · 다시 선택해 확인하세요.':'새 일정이나 변경한 일정을 직접 선택하세요.'}
            onPress={()=>setPanel('send')} /></>:null}
        <SettingsActionRow icon="log-out-outline" title="로그아웃" busy={busy} onPress={()=>setPanel('logout')} />
      </>}
      {message?<SettingsNote><Text accessibilityLiveRegion="polite" style={{color:colors.text}}>{message}</Text></SettingsNote>:null}
    </SettingsGroup>
    {account&&panel==='send'&&connected?<SendPanel subject={account.subject} email={account.email} close={()=>setPanel(null)}/>:null}
    <AppDialog visible={!!account && !!panel && panel!=='send'} title={prompt?'기기 일정을 Google에 보낼까요?':logout?'로그아웃할까요?':'캘린더 연결을 해제할까요?'}
      message={prompt?'기본적으로 모든 일정은 기기에만 남습니다. 전송할 일정과 제목을 직접 확인할 수 있습니다.':
        (logout?'이 기기에서 로그아웃합니다. Firebase 계정은 유지됩니다.':'Google에 부여한 접근 권한을 해제합니다.')+' 대기 중인 전송은 중단하고 기기와 Google에 저장한 일정은 유지합니다.'}
      confirmLabel={prompt?'선택한 일정 보내기':logout?'로그아웃':'연결 해제'} cancelLabel={prompt?'기기에만 유지':'취소'}
      onDismiss={()=>setPanel(null)} onConfirm={()=>{
        if (prompt) setPanel('send');
        else if(account){setPanel(null);void disconnect(account.subject,!logout);}
      }} />
  </View>;
}

const styles=StyleSheet.create({
  sheet:{flex:1},
  content:{padding:uiSpacing.md,gap:uiSpacing.md},
  row:{flexDirection:'row',flexWrap:'wrap',gap:uiSpacing.sm,alignItems:'center',paddingVertical:uiSpacing.sm,paddingHorizontal:uiSpacing.xs,minHeight:48},
  grow:{flex:1,minWidth:112,gap:uiSpacing.xxs},
  choice:{padding:uiSpacing.xs,borderWidth:1,borderRadius:10,gap:uiSpacing.xs},
});
