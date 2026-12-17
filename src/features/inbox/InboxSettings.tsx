import React, { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { PushOfficeNative } from '@/modules/push-office-native';
import { AssistantButton, AssistantTextField, assistantStyles as s } from '@/src/components/AssistantUI';
import { SettingsActionRow, SettingsChoiceRow, SettingsGroup, SettingsStatusRow, SettingsToggleRow } from '@/src/components/settings/SettingsUI';
import { useTheme } from '@/src/contexts/ThemeContext';
import { Inbox, type InboxApp, type InboxSettings as Settings } from './native';
import { filterApps, updatePackages } from './appSelection';
import { LoadState, Notice, Sheet, styles } from './InboxUI';
import { useInbox } from './useInbox';

type Panel = 'apps' | 'keywords' | 'days' | 'access' | 'consent' | 'disable';
const titles = {
  apps:'알림을 읽을 앱 선택', keywords:'제외 키워드 관리', days:'일반 알림 보관 기간',
  access:'알림 접근 권한', consent:'알림 수집 동의', disable:'알림 수집 끄기',
};

function SelectionAction({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled}
    onPress={onPress} style={({pressed})=>[styles.touch, {paddingHorizontal:8, opacity:pressed ? 0.7 : 1}]}>
    <Text style={[s.subtitle, {fontWeight:'600', color:disabled ? colors.textSecondary : colors.brandAccent}]}>{label}</Text>
  </Pressable>;
}

export function InboxSettings() {
  const { colors } = useTheme();
  const { data, error, refresh } = useInbox();
  const [panel,setPanel] = useState<Panel|null>(null);
  const [draft,setDraft] = useState<Settings>();
  const [apps,setApps] = useState<InboxApp[]>();
  const [query,setQuery] = useState('');
  const [words,setWords] = useState('');
  const [problem,setProblem] = useState('');
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  const show = (next:Panel) => {
    if (!data) return;
    setDraft(data.settings); setProblem(''); setPanel(next);
    if (next==='keywords') setWords(data.settings.keywords.join('\n'));
    if (next==='apps') {
      setQuery(''); setApps(undefined);
      void Inbox.apps().then(list=>{
        const seen = new Set(list.map(app=>app.packageName));
        setApps([...list,...data.settings.packages.filter(pkg=>!seen.has(pkg)).map(pkg=>({packageName:pkg,name:pkg}))]);
      }).catch(()=>setProblem('앱 목록을 불러오지 못했어요. 잠시 후 다시 열어 주세요.'));
    }
  };
  const save = async () => {
    if (!data || !draft || lock.current) return;
    lock.current=true; setBusy(true); setProblem('');
    try {
      if (panel==='access') {
        await PushOfficeNative.openNotificationAccessSettings();
      } else {
        const next = {...draft};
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
          setProblem('알림 접근 상태가 바뀌었어요. 닫고 다시 확인해 주세요.'); return;
        }
        await Inbox.configure(next);
      }
      setPanel(null); refresh();
    } catch { setProblem('설정을 적용하지 못했어요. 앱 선택과 알림 접근 권한을 확인해 주세요.'); }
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
  const affected = data && draft ? data.items.filter(row=>row.receivedAt < Date.now()-draft.days*86400000).length : 0;
  const start:Panel = !count ? 'apps' : !data?.accessGranted ? 'access' : 'consent';
  const label = panel==='access' ? '시스템 설정 열기' : panel==='disable' ? '수집 끄고 일반 기록 삭제' :
    panel==='consent' ? '동의하고 수집 시작' : panel==='days' && affected ? affected+'건 삭제하고 적용' : '저장';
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
      <SettingsActionRow icon="time-outline" title={titles.days} status={settings.days+'일'} onPress={()=>show('days')} />
    </>}
    {panel && draft && <Sheet title={filtering ? '' : titles[panel]} visible={!!data} busy={busy} onDismiss={()=>setPanel(null)}
      search={panel==='apps' && <AssistantTextField label="앱 검색" hideLabel value={query} onChangeText={setQuery}
        autoCapitalize="none" editable={!busy} placeholder="앱 이름 또는 패키지 검색" />}
      footer={<View style={{gap:8}}>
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
          variant={panel==='disable' || (panel==='days' && affected>0) ? 'destructive' : 'primary'}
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
        {([7,14,30] as const).map(days=><SettingsChoiceRow icon="time-outline" key={days}
          title={days+'일'} selected={draft.days===days} onPress={()=>setDraft({...draft,days})} />)}
        <Notice>받은 시각부터 계산해요. 저장된 메모와 일정은 유지돼요.</Notice>
        {affected>0 && <Notice error>보관 기간이 지난 일반 알림 {affected}건이 삭제돼요.</Notice>}
      </>}
      {panel==='keywords' && <>
        <Notice>제목이나 본문에 아래 단어가 있으면 새 알림을 저장하지 않아요.</Notice>
        <AssistantTextField label="한 줄에 하나씩 또는 쉼표로 구분" value={words} multiline onChangeText={setWords} />
      </>}
      {panel==='disable' ? <Notice error>수집을 끄면 미정리 알림을 포함한 일반 기록이 삭제돼요. 저장한 메모와 일정은 그대로 남아요.</Notice> :
        (panel==='access' || panel==='consent') && <>
          <Text style={[s.body,{color:colors.text}]}>Push Office는 앱이 닫혀 있어도 다른 앱의 알림 제목과 본문을 읽어 일정과 메모를 제안해요. Android 권한 범위에는 인증번호 등 민감한 내용도 포함될 수 있어요.</Text>
          <Notice>선택한 앱의 이름과 패키지, 알림 제목·본문, 수신 시각을 기기에만 {draft.days}일간 저장해요. 민감정보를 규칙으로 거르지만 놓칠 수 있으니 필요한 앱만 선택하세요.</Notice>
          <Notice>알림 원문을 서버로 보내지 않아요. 직접 저장한 일정과 메모는 삭제할 때까지 남아요. 승인한 일정만 Google 캘린더로 보낼 수 있어요.</Notice>
          <Notice>수집은 선택 사항이에요. 수집을 끄거나 접근 권한을 철회하면 일반 기록은 삭제되고 저장된 일정과 메모는 남아요.</Notice>
          {panel==='access' && !active && <Notice>시스템 권한을 허용한 뒤 이 화면으로 돌아와 알림 수집을 켜 주세요.</Notice>}
        </>}
    </Sheet>}
  </SettingsGroup>;
}
