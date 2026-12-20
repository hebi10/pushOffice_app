import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AssistantButton, AssistantTextField } from '@/src/components/AssistantUI';
import { AppDialog } from '@/src/components/ui/AppDialog';
import { showToast } from '@/src/components/ui/toast';
import { SettingsActionRow, SettingsGroup, SettingsNote, SettingsToggleRow } from '@/src/components/settings/SettingsUI';
import { useTheme } from '@/src/contexts/ThemeContext';
import { uiRadii, uiSizes, uiSpacing, uiTypography } from '@/src/lib/designTokens';
import { dayjs } from '@/src/lib/time';
import type { ScheduleDoc } from '@/src/types';
import { useScheduleDetail, useSchedules } from '../schedules';
import { archiveRequests } from '../inbox/ConversationNavigation';
import { Inbox } from '../inbox/native';
import { draftFor, forSelection, quickTitles, singleDraft, singleTransferStep, transferActions, type Draft } from './calendar';
import { connect, disconnect, login, send, stopWriting, sync, useGoogleState } from './session';

export { isGoogleEvent, useGoogleCalendar } from './session';

export function GoogleEventRow({schedule, continuing}:{schedule:ScheduleDoc; continuing?:boolean}) {
  const { colors,isDark }=useTheme();
  const start=dayjs(schedule.startAt.toDate());
  const end=schedule.endAt && !schedule.isAllDay ? dayjs(schedule.endAt.toDate()) : null;
  const time=schedule.isAllDay?'종일':continuing?'진행 중':start.format('HH:mm');
  return <View accessible style={[styles.calendarRow,{backgroundColor:colors.surface,borderColor:colors.surfaceBorder}]}>
    <View style={styles.calendarTime}>
      <Text style={[uiTypography.body,{color:colors.text,fontWeight:'700',fontVariant:['tabular-nums']}]}>{time}</Text>
      {end && <Text style={[uiTypography.caption,{color:colors.textSecondary,fontVariant:['tabular-nums']}]}>
        ~ {end.format(start.isSame(end,'day')?'HH:mm':'M/D HH:mm')}
      </Text>}
    </View>
    <View style={styles.calendarDetails}>
      <Text style={[uiTypography.body,{color:colors.text,fontSize:16,fontWeight:'600'}]}>{schedule.title}</Text>
      <Text style={[styles.calendarBadge,{color:isDark?'#9DC1FF':'#184BA3',backgroundColor:isDark?'#1F3047':'#EDF4FF'}]}>
        Google 캘린더 · 읽기 전용
      </Text>
    </View>
  </View>;
}

function describe(item:Draft) {
  if (item.allDay) return dayjs(item.start).format('YYYY.MM.DD')+' – '+dayjs(item.end).subtract(1,'day').format('YYYY.MM.DD')+' 종일';
  return dayjs(item.start).tz(item.zone).format('YYYY.MM.DD HH:mm')+' – '+
    dayjs(item.end).tz(item.zone).format('YYYY.MM.DD HH:mm')+' ('+item.zone+')';
}

function accessPrompts(email?:string) {
  return {
    login:{
      title:'Google로 로그인할까요?',
      message:'선택한 Google 계정의 이름, 이메일, 계정 식별자로 로그인해요. 처음 로그인하면 Push Office 계정이 만들어져요. 캘린더 접근은 별도로 선택할 수 있어요. 로그인하지 않아도 기기 일정과 메모를 사용할 수 있어요.',
      confirmLabel:'동의하고 로그인',cancelLabel:'기기에서만 사용',
    },
    read:{
      title:'Google 일정 읽기를 허용할까요?',
      message:email+' 계정의 캘린더 일정을 볼 권한을 요청합니다. 기본 달력과 기존 Push Office 전용 달력의 제목과 날짜·시간을 불러와 기기 일정과 함께 표시해요. 달력을 열거나 동기화할 때 조회합니다. 기기 일정 전송은 따로 허용해야 해요.',
      confirmLabel:'읽기 허용',cancelLabel:'나중에',
    },
  };
}

function WritePermission({visible,email,count,busy,confirm,cancel}:{
  visible:boolean; email:string; count:number; busy:boolean; confirm:()=>void; cancel:()=>void;
}) {
  return <AppDialog visible={visible} title="전용 달력에 쓰기를 허용할까요?"
    message={email+' 계정에 Push Office 전용 달력을 만들고 그 안의 일정을 관리할 권한을 요청합니다. 기본 달력은 변경하지 않아요.\n\n동의하면 확인한 '+count+'건의 제목, 날짜와 시간, 중복 방지용 ID를 Google에 보내 등록하거나 수정합니다. 이후에도 직접 선택하고 확인한 일정만 보내요. 거절해도 일정 읽기는 유지됩니다.'}
    confirmLabel="허용하고 보내기" cancelLabel="읽기만 유지" confirmDisabled={busy}
    onConfirm={confirm} onDismiss={cancel} />;
}

const replacementNotice='기존 전용 달력을 찾지 못했어요. 전송을 확정하면 새 전용 달력을 만들고 선택한 일정을 새로 등록합니다. 기존 달력과의 연결은 끊어집니다.';

export function useGoogleTransferLabel() {
  const {account,registry}=useGoogleState();
  const actions=useMemo(()=>transferActions(!!account?.connected,registry),[account?.connected,registry]);
  return (id:string)=>{
    const action=actions.get(id);
    if (action==='retry') return 'Google 캘린더에 다시 보내기';
    if (action==='update') return 'Google에 저장한 일정 수정';
    return 'Google 캘린더에 저장';
  };
}

export function GoogleScheduleTransfer({scheduleId,visible=true,close}:{
  scheduleId:string; visible?:boolean; close:()=>void;
}) {
  const detail=useScheduleDetail(scheduleId);
  const session=useGoogleState();
  useEffect(()=>archiveRequests.hold(),[]);
  const draft=singleDraft(scheduleId,detail.data);
  if (!draft || detail.isError) {
    return <AppDialog visible={visible} title="Google 캘린더에 저장" showCancel={false} confirmLabel="닫기"
      message={detail.isLoading?'기기 일정을 불러오는 중입니다.':detail.isError?'기기 일정을 불러오지 못했어요. 다시 시도해 주세요.':
        '일정이 없거나 전송할 수 없는 일정입니다. 반복 일정과 예외 회차가 있는 원본은 기기에서 관리해 주세요.'}
      onDismiss={close} onConfirm={close} />;
  }
  const {account,registry}=session;
  // Discard typed text and any open permission dialog if the owner or saved event changes.
  const key=JSON.stringify([account?.uid,account?.subject,draft.id,draft.revision,registry.missing?registry.calendar:null]);
  return <SingleEventForm key={key} draft={draft} session={session} visible={visible} close={close} />;
}

function SingleEventForm({draft,session,visible,close}:{
  draft:Draft; session:ReturnType<typeof useGoogleState>; visible:boolean; close:()=>void;
}) {
  const {colors}=useTheme();
  const {account,registry,busy,message}=session;
  const [title,setTitle]=useState('');
  const [askWrite,setAskWrite]=useState(false);
  const [failed,setFailed]=useState(false);
  const locked=useRef(false);
  const replacement=registry.missing?registry.calendar:undefined;
  const linked=!replacement && registry.links.some(link=>link.local===draft.id);
  const step=singleTransferStep(account,draft,title);
  const dismiss=()=>{if (!locked.current && !busy) close();};
  async function confirm(accepted=false) {
    if (!visible || busy || locked.current) return;
    const action=singleTransferStep(account,draft,title,accepted);
    if (action.kind==='invalid') return;
    if (action.kind==='write') {setAskWrite(true);return;}
    locked.current=true;
    setAskWrite(false);
    setFailed(false);
    try {
      if (action.kind==='login') setFailed(!await login());
      else if (account && action.kind==='read') setFailed(!await connect(account.subject));
      else if (account && action.kind==='send') {
        const ok=await send(account.subject,[action.draft],replacement,accepted);
        if (ok) {
          close();
          showToast('Google 캘린더에 일정 1건을 저장했어요.');
        } else setFailed(true);
      }
    } finally { locked.current=false; }
  }
  if (step.kind==='login' || step.kind==='read') {
    const prompt=accessPrompts(account?.email)[step.kind];
    return <AppDialog visible={visible} {...prompt} confirmDisabled={busy}
      message={prompt.message+'\n\n취소해도 기기에 저장한 일정은 남아요.'+(failed && message?'\n\n'+message:'')}
      onConfirm={()=>void confirm()} onDismiss={dismiss} />;
  }
  if (!account) return null;
  const secondary=[uiTypography.body,{color:colors.textSecondary}];
  return <Modal visible={visible} animationType="slide" onRequestClose={dismiss}>
    <SafeAreaView style={[styles.sheet,{backgroundColor:colors.background}]}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[uiTypography.dialogTitle,{color:colors.text}]}>Google 캘린더에 저장</Text>
        <View style={[styles.choice,{backgroundColor:colors.surface,borderColor:colors.surfaceBorder}]}>
          <Text style={[uiTypography.body,{color:colors.text}]}>{account.email}</Text>
          <Text style={secondary}>Push Office 전용 달력 · {linked?'1건 수정':'1건 등록'}</Text>
          <Text style={[uiTypography.body,{color:colors.text}]}>{describe(draft)}</Text>
        </View>
        {replacement && <Text accessibilityRole="alert" style={secondary}>{replacementNotice}</Text>}
        <AssistantTextField label="Google에 보낼 제목" placeholder="제목을 입력하거나 아래에서 선택하세요" maxLength={120}
          editable={!busy} value={title} onChangeText={value=>{setTitle(value);setFailed(false);}} />
        <View style={styles.row}>
          {quickTitles.map(label=><Pressable key={label} accessibilityRole="button"
            disabled={busy} accessibilityState={{selected:title===label,disabled:busy}}
            accessibilityHint="보낼 제목에 입력" onPress={()=>{setTitle(label);setFailed(false);}}
            style={[styles.quickTitle,{borderColor:colors.surfaceBorder,backgroundColor:title===label?colors.primary:colors.surface}]}>
            <Text style={[uiTypography.button,{color:title===label?colors.onPrimary:colors.text}]}>{label}</Text>
          </Pressable>)}
        </View>
        <Text style={secondary}>확인한 제목과 {draft.allDay?'날짜':'날짜·시간·시간대'}, 중복 방지용 ID를 보냅니다. 알림 원문과 사진, 메모는 보내지 않아요.</Text>
        {step.kind==='invalid' && !!title.trim() && <Text accessibilityRole="alert" style={[uiTypography.body,{color:colors.danger}]}>{step.message}</Text>}
        {failed && message && <Text accessibilityRole="alert" style={[uiTypography.body,{color:colors.danger}]}>{message}</Text>}
        <AssistantButton icon="cloud-upload-outline" label={replacement?'새 달력에 1건 등록':linked?'Google 일정 1건 수정':'Google에 1건 저장'}
          busy={busy} disabled={step.kind==='invalid'} onPress={()=>void confirm()} />
        <AssistantButton icon="close" secondary label="닫기" disabled={busy} onPress={dismiss} />
      </ScrollView>
      <WritePermission visible={askWrite} email={account.email} count={1} busy={busy}
        confirm={()=>void confirm(true)} cancel={()=>setAskWrite(false)} />
    </SafeAreaView>
  </Modal>;
}

function SendPanel({subject,email,close}:{subject:string;email:string;close:()=>void}) {
  const {colors}=useTheme();
  const {account,registry,message,busy}=useGoogleState();
  const [askWrite,setAskWrite]=useState(false);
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
  function confirm(accepted=false){
    if (needsTitle || !selected.length || busy) return;
    if(!preview) {setPreview(true);return;}
    if (!accepted && !account?.writeAllowed) {setAskWrite(true);return;}
    setAskWrite(false);
    void send(subject,selected,replacement,accepted).then(ok=>{
      if (ok) close();
      else {setChosen(new Map());setPreview(false);}
    });
  }
  return <Modal visible animationType="slide" onRequestClose={()=>{if(!busy)close();}}>
    <SafeAreaView style={[styles.sheet,{backgroundColor:colors.background}]}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[uiTypography.dialogTitle,{color:colors.text}]}>{preview?'전송 내용 확인':'보낼 일정 선택'}</Text>
        <Text style={[uiTypography.body,{color:colors.text}]}>{email} · Push Office 전용 달력</Text>
        {replacement?<Text accessibilityLiveRegion="polite" style={[uiTypography.body,{color:colors.text}]}>{replacementNotice}</Text>:null}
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
          label={preview && replacement?'새 달력에 '+chosen.size+'건 등록':String(chosen.size)+(preview?'건 Google에 보내기':'건 미리보기')} onPress={()=>confirm()} />
        <AssistantButton icon="arrow-back-outline" disabled={busy} label={preview?'다시 선택':'기기에만 유지'} secondary onPress={()=>preview?setPreview(false):close()} />
      </ScrollView>
      <WritePermission visible={askWrite} email={email} count={selected.length} busy={busy}
        confirm={()=>confirm(true)} cancel={()=>setAskWrite(false)} />
    </SafeAreaView>
  </Modal>;
}

export function GoogleAccountPanel() {
  const {account,registry,busy,message}=useGoogleState();
  const [panel,setPanel]=useState<'login'|'read'|'send'|'stop'|'disconnect'|'deleteRequest'|'logout'|null>(null);
  const {colors}=useTheme();
  const [mailUnavailable,setMailUnavailable]=useState(false);
  const connected=account?.connected;
  const details=registry.synced?'마지막 동기화 '+dayjs(registry.synced).format('M월 D일 HH:mm'):'동기화 기록 없음';
  const dialogs={
    ...accessPrompts(account?.email),
    stop:{
      title:'이 기기에서 쓰기를 중지할까요?',
      message:'쓰기 동의와 전송 대기 목록만 지웁니다. 다음 전송 전에 다시 동의를 받아요. 일정 읽기는 유지됩니다. Google에 부여한 권한까지 철회하려면 Google 일정 읽기를 꺼 주세요.',
      confirmLabel:'쓰기 중지',cancelLabel:'취소',
    },
    disconnect:{
      title:'캘린더 연결을 해제할까요?',
      message:'Google에 부여한 캘린더 읽기와 전용 달력 쓰기 권한을 철회하고 대기 중인 전송을 중단합니다. 로그인과 기기 및 Google에 저장한 일정은 유지합니다.',
      confirmLabel:'연결 해제',cancelLabel:'취소',
    },
    deleteRequest:{
      title:'Push Office 계정 삭제 요청',
      message:'로그인한 이메일로 운영자에게 삭제를 요청할 수 있어요. 본인 확인을 위해 비밀번호나 인증 코드를 보내지 마세요.\n\n메일 앱에서 직접 보내야 요청이 접수돼요. 요청만으로 Google 계정, Google에 보낸 일정이나 기기 기록이 삭제되지는 않아요.',
      confirmLabel:'메일 작성',cancelLabel:'취소',
    },
    logout:{
      title:'로그아웃할까요?',
      message:'이 기기에서 로그아웃하고 캘린더 조회와 전송을 중단합니다. Push Office 계정과 저장한 일정은 그대로 남아요. Google 권한도 철회하려면 먼저 캘린더 연결을 해제해 주세요.',
      confirmLabel:'로그아웃',cancelLabel:'취소',
    },
  };
  const dialog=panel && panel!=='send'?dialogs[panel]:null;
  useEffect(()=>{setPanel(null);setMailUnavailable(false);},[account?.uid,account?.subject]);
  return <View style={{gap:uiSpacing.sm}}>
    <SettingsGroup icon="person-outline" title={account?.name || '이 기기에서 사용 중'} description={account?.email || '로그인하면 Google 캘린더를 연결할 수 있어요.'}>
      {!account?<SettingsActionRow icon="logo-google" title="Google로 로그인" description="처음 로그인하면 Push Office 계정이 만들어져요." busy={busy} onPress={()=>setPanel('login')} />:<>
        <SettingsToggleRow icon="calendar-outline" title="Google 일정 읽기"
          description={connected?details:'Google 일정을 달력에 함께 표시합니다.'}
          value={!!connected} disabled={busy} onValueChange={enabled=>setPanel(enabled?'read':'disconnect')} />
        {connected?<><SettingsActionRow icon="sync-outline" title="수동 동기화" description="Google 일정을 다시 불러옵니다." busy={busy} onPress={()=>void sync(account.subject)} />
          <SettingsActionRow icon="cloud-upload-outline" title="선택한 일정 보내기" busy={busy}
            description={!account.writeAllowed?'알림을 일정으로 저장한 직후에도 보낼 수 있어요. 처음 보낼 때 전용 달력 쓰기 권한을 요청해요.':registry.pending.length?'전송 대기 '+registry.pending.length+'건 · 다시 선택해 확인하세요.':'알림 정리 완료 화면이나 일정 상세에서도 한 건씩 보낼 수 있어요.'}
            onPress={()=>setPanel('send')} />
          {account.writeAllowed?<SettingsActionRow icon="lock-closed-outline" title="이 기기에서 쓰기 중지"
            description="일정 읽기만 유지합니다." busy={busy} onPress={()=>setPanel('stop')} />:null}</>:null}
        <SettingsActionRow icon="log-out-outline" title="로그아웃" busy={busy} onPress={()=>setPanel('logout')} />
        <SettingsActionRow icon="mail-outline" title="앱 계정 삭제 요청" busy={busy} onPress={()=>setPanel('deleteRequest')} />
        {mailUnavailable && <SettingsNote>메일 앱을 열 수 없어요. asdlkj0104@gmail.com으로 계정 삭제 요청을 보내 주세요.</SettingsNote>}
      </>}
      {message?<SettingsNote><Text accessibilityLiveRegion="polite" style={{color:colors.text}}>{message}</Text></SettingsNote>:null}
    </SettingsGroup>
    {account&&panel==='send'&&connected?<SendPanel subject={account.subject} email={account.email} close={()=>setPanel(null)}/>:null}
    {dialog?<AppDialog visible {...dialog} confirmDisabled={busy}
      onDismiss={()=>setPanel(null)} onConfirm={()=>{
        setPanel(null);
        if (account && panel==='deleteRequest') {
          setMailUnavailable(false);
          void Linking.openURL('mailto:asdlkj0104@gmail.com?subject=Push%20Office%20%EC%95%B1%20%EA%B3%84%EC%A0%95%20%EC%82%AD%EC%A0%9C%20%EC%9A%94%EC%B2%AD').catch(()=>setMailUnavailable(true));
        } else if (panel==='login') void login();
        else if (account && panel==='read') void connect(account.subject);
        else if (account && panel==='stop') void stopWriting(account.subject);
        else if (account && (panel==='logout' || panel==='disconnect')) void disconnect(account.subject,panel==='disconnect');
      }} />:null}
  </View>;
}

const styles=StyleSheet.create({
  calendarRow:{flexDirection:'row',alignItems:'center',gap:uiSpacing.xs,padding:uiSpacing.sm,
    borderRadius:uiRadii.field,borderWidth:uiSizes.borderWidth,minHeight:68},
  calendarTime:{minWidth:62,maxWidth:'38%',gap:uiSpacing.xxs},
  calendarDetails:{flex:1,minWidth:0,gap:uiSpacing.xxs},
  calendarBadge:{...uiTypography.caption,alignSelf:'flex-start',maxWidth:'100%',borderRadius:uiRadii.field,
    paddingHorizontal:uiSpacing.xs,paddingVertical:uiSpacing.xxs},
  sheet:{flex:1},
  content:{padding:uiSpacing.md,gap:uiSpacing.md},
  row:{flexDirection:'row',flexWrap:'wrap',gap:uiSpacing.sm,alignItems:'center',paddingVertical:uiSpacing.sm,paddingHorizontal:uiSpacing.xs,minHeight:48},
  grow:{flex:1,minWidth:112,gap:uiSpacing.xxs},
  quickTitle:{flexGrow:1,minHeight:48,minWidth:64,alignItems:'center',justifyContent:'center',
    borderRadius:uiRadii.field,borderWidth:uiSizes.borderWidth,paddingHorizontal:uiSpacing.sm},
  choice:{padding:uiSpacing.xs,borderWidth:1,borderRadius:10,gap:uiSpacing.xs},
});
