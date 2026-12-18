import { router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { PushOfficeNative } from '@/modules/push-office-native';
import { AssistantButton, AssistantTextField, assistantStyles as s } from '@/src/components/AssistantUI';
import { SettingsActionRow, SettingsChoiceRow, SettingsGroup, SettingsStatusRow, SettingsToggleRow } from '@/src/components/settings/SettingsUI';
import { useTheme } from '@/src/contexts/ThemeContext';
import { Inbox, type InboxApp, type InboxSettings as Settings } from './native';
import { filterApps, updatePackages } from './appSelection';
import { capacities, conversationGroupingEnabled, optionDraft, periods, retentionLabel, storageLabel } from './retention';
import { LoadState, Notice, Sheet, styles } from './InboxUI';
import { useInbox } from './useInbox';

type Panel = 'apps' | 'keywords' | 'days' | 'access' | 'consent' | 'disable' | 'options';
const titles = {
  apps:'알림을 읽을 앱 선택', keywords:'제외 키워드 관리', days:'일반 알림 보관', options:'채팅방 분류와 사진 저장',
  access:'알림 접근 권한', consent:'알림 수집 동의', disable:'알림 수집 끄기',
};

function SelectionAction({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled}
    onPress={onPress} style={({pressed})=>[styles.touch, {paddingHorizontal:8, opacity:pressed ? 0.7 : 1}]}>
    <Text style={[s.subtitle, {fontWeight:'600', color:disabled ? colors.textSecondary : colors.brandAccent}]}>{label}</Text>
  </Pressable>;
}

const settingsQuery = { mode: 'settings' } as const;

export function InboxSettings() {
  const { colors } = useTheme();
  const {inboxPanel} = useLocalSearchParams<{inboxPanel?:string}>();
  const { data, error, refresh } = useInbox(settingsQuery);
  const [panel,setPanel] = useState<Panel|null>(null);
  const [draft,setDraft] = useState<Settings>();
  const [confirmation,setConfirmation] = useState<Awaited<ReturnType<typeof Inbox.preview>>>();
  const [apps,setApps] = useState<InboxApp[]>();
  const [query,setQuery] = useState('');
  const [words,setWords] = useState('');
  const [problem,setProblem] = useState('');
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  const show = useCallback((next:Panel) => {
    if (!data) return;
    const chooseOptions = next==='consent' || next==='options';
    setDraft(chooseOptions ? {...data.settings, ...optionDraft(data.settings)} : data.settings);
    setProblem(''); setConfirmation(undefined); setPanel(next);
    if (next==='keywords') setWords(data.settings.keywords.join('\n'));
    if (next==='apps') {
      setQuery(''); setApps(undefined);
      void Inbox.apps().then(list=>{
        const seen = new Set(list.map(app=>app.packageName));
        setApps([...list,...data.settings.packages.filter(pkg=>!seen.has(pkg)).map(pkg=>({packageName:pkg,name:pkg}))]);
      }).catch(()=>setProblem('앱 목록을 불러오지 못했어요. 잠시 후 다시 열어 주세요.'));
    }
  },[data]);
  useEffect(()=>{
    if (inboxPanel!=='conversations' || !data) return;
    router.setParams({inboxPanel:undefined});
    if (!panel && data.accessGranted && data.settings.enabled) show('options');
  },[inboxPanel,data,panel,show]);
  const save = async () => {
    if (!data || !draft || lock.current) return;
    lock.current=true; setBusy(true); setProblem('');
    try {
      if (panel==='access') {
        await PushOfficeNative.openNotificationAccessSettings();
      } else {
        const next = {...draft, optionsConfirmed:panel==='consent' || panel==='options'};
        if (panel==='disable' || panel==='consent') next.enabled=panel==='consent';
        if (panel==='keywords') {
          next.keywords=[...new Set(words.split(/[\n,]/).map(w=>w.trim()).filter(Boolean))];
          if (next.keywords.length>100 || next.keywords.some(w=>w.length>80)) {
            setProblem('키워드는 100개까지, 하나당 80자까지 입력할 수 있어요.'); return;
          }
        }
        if (next.enabled && !next.packages.length) {
          setProblem('최소 한 개를 선택하세요. 모든 앱을 해제하려면 먼저 수집을 꺼 주세요.'); return;
        }
        if (next.enabled && panel!=='consent' && (!data.settings.enabled || !data.accessGranted)) {
          setConfirmation(undefined);
          setProblem('알림 접근 상태가 바뀌었어요. 닫고 다시 확인해 주세요.'); return;
        }
        if (panel==='days' || panel==='disable' || panel==='consent') {
          const preview = confirmation ?? await Inbox.preview(next);
          if (!confirmation && preview.count > 0) {
            setConfirmation(preview);
            return;
          }
          await Inbox.configure({...next, previewToken:preview.token});
        } else {
          await Inbox.configure(next);
        }
      }
      setPanel(null); refresh();
    } catch (cause) {
      setConfirmation(undefined);
      if (cause instanceof Error && cause.message.includes('삭제할 알림이 바뀌었어요')) {
        setProblem('삭제할 알림이 바뀌었어요. 다시 확인해 주세요.');
      } else if (panel==='days' || panel==='disable') {
        setProblem('설정을 적용하지 못했어요. 보관 중인 알림과 삭제 대상을 다시 확인해 주세요.');
      } else {
        setProblem('설정을 적용하지 못했어요. 앱 선택과 알림 접근 권한을 확인해 주세요.');
      }
      refresh();
    }
    finally { lock.current=false; setBusy(false); }
  };

  const visibleApps = panel==='apps' && apps ? filterApps(apps, query) : [];
  const targets = visibleApps.map(app=>app.packageName);
  const selected = new Set(draft?.packages);
  const selectedHere = targets.filter(pkg=>selected.has(pkg)).length;
  const filtering = panel==='apps' && !!query.trim();
  const needsApp = panel==='apps' && draft?.enabled && !selected.size;
  const selectPackages = (packages:string[], add:boolean) => {
    if (lock.current) return;
    setProblem('');
    setDraft(previous=>previous && {...previous, packages:updatePackages(previous.packages, packages, add)});
  };
  const settings=data?.settings;
  const active=!!settings?.enabled && !!data?.accessGranted;
  const count=settings?.packages.length ?? 0;
  const start:Panel = !count ? 'apps' : !data?.accessGranted ? 'access' : 'consent';
  const choosingOptions = panel==='consent' || panel==='options';
  const label = panel==='access' ? '시스템 설정 열기' : panel==='disable' ? '수집 끄기' :
    panel==='consent' ? '동의하고 수집 시작' : panel==='options' && (draft?.images || draft?.conversations)
      ? '선택한 항목에 동의하고 저장' : '저장';
  const usage = data ? data.itemCount+'건 · 알림 데이터 '+storageLabel(data.usedBytes) : '';
  const optional = settings ? [conversationGroupingEnabled(settings) && '채팅방 분류',settings.images && '사진 저장'].filter(Boolean).join(' · ') : '';
  return <SettingsGroup title="알림 수집 및 필터" icon="notifications-outline">
    {!data || !settings ? <LoadState error={error} refresh={refresh} /> : <>
      <SettingsToggleRow icon="file-tray-outline" title="알림 수집" value={active}
        description={active ? '선택한 앱의 새 알림만 모아요.' : !count ? '먼저 앱을 선택해 주세요.' :
          !data.accessGranted ? '알림 접근을 허용한 뒤 수집을 켜 주세요.' : '동의하고 수집을 시작할 수 있어요.'}
        onValueChange={value=>show(value ? start : 'disable')} />
      <SettingsActionRow icon="apps-outline" title={titles.apps} status={count+'개 선택'} onPress={()=>show('apps')} />
      <SettingsActionRow icon="lock-closed-outline" title={titles.access} status={data.accessGranted?'허용됨':'꺼짐'} onPress={()=>show('access')} />
      <SettingsStatusRow icon="shield-checkmark-outline" title="민감정보 항상 차단" description="인증번호·비밀번호·금융 알림을 기기에서 걸러요." />
      <SettingsActionRow icon="filter-outline" title={titles.keywords} status={settings.keywords.length+'개'} onPress={()=>show('keywords')} />
      <SettingsActionRow icon="time-outline" title={titles.days}
        description={retentionLabel(settings)+'\n'+usage} onPress={()=>show('days')} />
      {active && <SettingsActionRow icon="image-outline" title={titles.options}
        description={!settings.optionsConfirmed && conversationGroupingEnabled(settings)
          ? '기존 알림도 이름별로 모아요. 새 채팅방 정보와 사진은 동의 후 저장해요.'
          : optional ? optional+' 사용 중' : '채팅방 분류와 사진 저장이 꺼져 있어요.'} onPress={()=>show('options')} />}
    </>}
    {panel && draft && confirmation && <Sheet title="삭제할 알림 확인" visible={!!data} busy={busy} onDismiss={()=>setPanel(null)}>
      <Notice>{panel==='disable' ? '알림 수집을 꺼요.' : '선택한 보관 기준 · '+retentionLabel(draft)}</Notice>
      <Notice error>일반 알림 {confirmation.count}건과 함께 저장된 사진이 삭제돼요. 미정리 알림 {confirmation.pending}건이 포함돼요.</Notice>
      <Notice>삭제한 알림은 복구할 수 없어요. 저장한 메모와 일정, 앱 밖으로 내보낸 사진은 그대로 남아요.</Notice>
      <AssistantButton secondary label="취소" icon="close" disabled={busy} onPress={()=>setPanel(null)} />
      <AssistantButton variant="destructive" label={confirmation.count+(panel==='disable'?'건 삭제하고 수집 끄기':'건 삭제하고 적용')}
        icon="trash-outline" busy={busy} onPress={()=>void save()} />
    </Sheet>}
    {panel && draft && !confirmation && <Sheet title={filtering ? '' : titles[panel]} visible={!!data} busy={busy} onDismiss={()=>setPanel(null)}
      search={panel==='apps' && <AssistantTextField label="앱 검색" hideLabel value={query} onChangeText={setQuery}
        autoCapitalize="none" editable={!busy} placeholder="앱 이름 또는 패키지 검색" />}
      footer={!choosingOptions && <View style={{gap:8}}>
        {panel==='apps' && !!apps?.length && <View style={[styles.wrap, {justifyContent:'space-between'}]}>
          <View>
            <Text accessibilityLiveRegion="polite" style={[s.subtitle, {color:colors.text}]}>총 {selected.size}개 선택</Text>
            {filtering && !!targets.length && <Text accessibilityLiveRegion="polite" style={[s.caption, {color:colors.textSecondary}]}>
              검색 결과 {targets.length}개 중 {selectedHere}개 선택
            </Text>}
          </View>
          <View style={styles.wrap}>
            <SelectionAction label={filtering ? '결과 선택' : '전체 선택'} disabled={busy || selectedHere===targets.length}
              onPress={()=>selectPackages(targets, true)} />
            <SelectionAction label={filtering ? '결과 해제' : '전체 해제'} disabled={busy || !selectedHere}
              onPress={()=>selectPackages(targets, false)} />
          </View>
        </View>}
        {problem ? <Notice error>{problem}</Notice> : needsApp &&
          <Notice>수집 중에는 앱을 한 개 이상 선택해 주세요.</Notice>}
        <AssistantButton label={label} busy={busy} disabled={panel==='apps' && (!apps || needsApp)}
          variant={panel==='disable' ? 'destructive' : 'primary'}
          icon={panel==='access'?'open-outline':'checkmark'} onPress={()=>void save()} />
      </View>}>
      {panel==='apps' && <>
        {filtering && !!apps?.length && !targets.length && <Notice>검색 결과가 없어요.</Notice>}
        {!filtering && <Notice>{active?'저장하면 다음 알림부터 적용돼요.':'저장한 뒤 알림 수집을 켜 주세요.'}</Notice>}
        {!apps && !problem && <Notice>앱을 불러오고 있어요.</Notice>}
        {apps && !apps.length && <Notice>선택할 수 있는 앱이 없어요.</Notice>}
        {visibleApps.map(({name,packageName})=><SettingsToggleRow key={packageName} icon="apps-outline"
          title={name} description={packageName} disabled={busy} value={selected.has(packageName)}
          onValueChange={add=>selectPackages([packageName], add)} />)}
      </>}
      {panel==='days' && <>
        <Notice>{usage}</Notice>
        <Text accessibilityRole="header" style={[s.subtitle,{color:colors.text}]}>보관 기간</Text>
        <Notice>받은 시각부터 계산해요.</Notice>
        {periods.map(days=><SettingsChoiceRow icon="time-outline" key={days}
          title={days ? days+'일' : '기간 제한 없음'} selected={draft.days===days} onPress={()=>{if (!lock.current) setDraft({...draft,days});}} />)}
        <Text accessibilityRole="header" style={[s.subtitle,{color:colors.text}]}>저장 용량</Text>
        <Notice>일반 알림과 사진 미리보기만 계산해요. 기간이 지난 알림을 먼저 지우고 용량을 넘으면 오래된 순으로 더 지워요.</Notice>
        {capacities.map(maxMB=><SettingsChoiceRow icon="server-outline" key={maxMB}
          title={maxMB ? maxMB+'MB' : '용량 제한 없음'} selected={draft.maxMB===maxMB}
          onPress={()=>{if (!lock.current) setDraft({...draft,maxMB});}} />)}
        {!draft.days && !draft.maxMB && <Notice>무제한으로 보관해요. 기기 공간이 부족하면 새 알림을 저장하지 못할 수 있어요.</Notice>}
        <Notice>무제한이어도 수집을 끄거나 접근 권한을 철회하면 일반 알림과 사진이 삭제돼요. 저장한 메모와 일정은 유지돼요.</Notice>
      </>}
      {panel==='keywords' && <>
        <Notice>제목이나 본문에 아래 단어가 있으면 새 알림을 저장하지 않아요.</Notice>
        <AssistantTextField label="한 줄에 하나씩 또는 쉼표로 구분" value={words} multiline onChangeText={setWords} />
      </>}
      {panel==='disable' ? <Notice error>수집을 끄면 미정리 알림을 포함한 일반 기록과 사진이 삭제돼요. 저장한 메모와 일정은 그대로 남아요.</Notice> :
        (panel==='access' || panel==='consent') && <>
          <Text style={[s.body,{color:colors.text}]}>Push Office는 앱이 닫혀 있어도 다른 앱의 알림 제목과 본문을 읽어 일정과 메모를 제안해요. Android 권한 범위에는 인증번호 등 민감한 내용도 포함될 수 있어요.</Text>
          <Notice>선택한 앱의 이름과 패키지, 알림 제목·본문, 수신 시각을 기기에만 저장해요. 민감정보를 규칙으로 거르지만 놓칠 수 있으니 필요한 앱만 선택하세요.</Notice>
          <Notice>일반 알림 보관 · {retentionLabel(draft)}{draft.maxMB ? ' · 용량을 넘으면 오래된 알림부터 삭제해요.' : ''}</Notice>
          <Notice>알림 원문을 서버로 보내지 않아요. 직접 저장한 일정과 메모는 삭제할 때까지 남아요. 승인한 일정만 Google 캘린더로 보낼 수 있어요.</Notice>
          <Notice>수집은 선택 사항이에요. 수집을 끄거나 접근 권한을 철회하면 일반 기록과 사진은 삭제되고 저장된 일정과 메모는 남아요.</Notice>
          {panel==='access' && !active && <Notice>시스템 권한을 허용한 뒤 이 화면으로 돌아와 알림 수집을 켜 주세요.</Notice>}
        </>}
      {choosingOptions && <>
        <Notice>두 항목을 모두 꺼도 선택한 앱의 알림을 모을 수 있어요.</Notice>
        <SettingsToggleRow title="사진 미리보기 저장" icon="image-outline" value={draft.images} disabled={busy}
          description="새 알림에 포함된 사진 미리보기를 앱 안에 자동 저장해요. 사진에 민감한 정보가 보일 수 있어요."
          onValueChange={images=>setDraft({...draft,images})} />
        <SettingsToggleRow title="채팅방별로 분류" icon="chatbubbles-outline" value={draft.conversations} disabled={busy}
          description="기존 알림도 함께 분류해요. 채팅방 정보가 없으면 표시 이름으로 묶어 이름이 같은 사람의 알림이 섞일 수 있어요."
          onValueChange={conversations=>setDraft({...draft,conversations})} />
        <Notice>채팅방 분류에 동의하면 새 알림의 대화 식별 정보와 표시 이름을 기기에 저장해요. 채팅방 정보와 사진은 앱 백업에 넣거나 서버로 보내지 않아요.</Notice>
        <Notice>각 항목을 꺼도 기존 기록에는 일반 알림 보관 기준이 적용돼요. 앱 밖으로 내보낸 사진은 따로 관리해 주세요.</Notice>
        {problem && <Notice error>{problem}</Notice>}
        <AssistantButton label={label} busy={busy} icon="checkmark" onPress={()=>void save()} />
      </>}
    </Sheet>}
  </SettingsGroup>;
}
