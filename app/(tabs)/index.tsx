import { router, useNavigation } from 'expo-router';
import React, { useEffect, useLayoutEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { AssistantButton, AssistantCard, assistantStyles as s } from '@/src/components/AssistantUI';
import { PushOfficeNative } from '@/modules/push-office-native';
import { showError } from '@/src/components/ui/toast';
import { InboxPreview } from '@/src/features/inbox/InboxPreview';
import { useTheme } from '@/src/contexts/ThemeContext';
import { IconButton, LoadState, NotificationCard, Notice, Sheet, styles } from '@/src/features/inbox/InboxUI';
import { ReviewSheet } from '@/src/features/inbox/ReviewSheet';
import { useInbox } from '@/src/features/inbox/useInbox';
import type { InboxItem } from '@/src/features/inbox/native';
import { PlayUpdateDialog } from '@/src/features/playUpdate/PlayUpdateDialog';
import { useSchedules } from '@/src/features/schedules';

const filters = { all:'전체', schedule:'일정 후보', memo:'메모 후보' };
type Filter = keyof typeof filters;

export default function HomeScreen() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const { data, error, refreshing, refresh } = useInbox();
  const schedules = useSchedules();
  const [filter,setFilter] = useState<Filter>('all');
  const [source,setSource] = useState<string|null>(null);
  const [choosing,setChoosing] = useState(false);
  const [review,setReview] = useState<InboxItem[]|null>(null);
  const [preview,setPreview] = useState(false);
  const enabled = data?.accessGranted && data.settings.enabled && data.settings.packages.length > 0;
  useLayoutEffect(()=>{
    navigation.setOptions({headerRight:()=> preview ? null : <IconButton name="options-outline" label="앱별 필터" onPress={()=>setChoosing(true)} />});
  },[navigation,preview]);
  useEffect(()=>{
    if (error || (data && !enabled)) { setReview(null); setSource(null); setChoosing(false); }
    if (data) {
      const ids = new Set(data.items.map(row => row.id));
      setReview(current => current?.some(item => !ids.has(item.id)) ? null : current);
    }
  },[error,data,enabled]);

  if (process.env.EXPO_PUBLIC_INBOX_PREVIEW === '1' && preview) {
    return <InboxPreview exit={()=>setPreview(false)} />;
  }
  const pending = enabled ? data.items.filter(item=>item.state==='pending') : [];
  const names = new Map(pending.map(item=>[item.packageName,item.sourceApp]));
  const shown = pending.filter(item=>(filter==='all' || item.kind===filter) && (!source || item.packageName===source));
  const clear = () => { setFilter('all'); setSource(null); };
  const settings = () => router.navigate('/(tabs)/settings');
  const empty = !data ? <LoadState error={error} refresh={refresh} /> : !enabled ?
    <AssistantCard title={!data.accessGranted ? '알림 접근이 꺼져 있어요' : data.settings.packages.length ? '알림 수집이 꺼져 있어요' : '알림을 읽을 앱을 선택해 주세요'}
      icon="notifications-outline">
      <Notice>선택한 앱에서 새로 받은 알림만 이 기기에 모아요. 알림을 모으지 않아도 달력에 직접 일정을 추가할 수 있어요.</Notice>
      <AssistantButton label="알림을 읽을 앱 선택" icon="apps-outline" onPress={settings} />
      <AssistantButton label="달력 직접 사용" icon="calendar-outline" secondary onPress={()=>router.navigate('/(tabs)/calendar')} />
      <AssistantButton label="일정 빠르게 추가" icon="add" secondary onPress={()=>{
        void PushOfficeNative.openQuickEntry().catch(e=>showError(e,'빠른 입력을 열지 못했어요.'));
      }} />
    </AssistantCard> :
    <AssistantCard title={filter!=='all' || source ? '조건에 맞는 알림이 없어요' : data.organized ? '알림 정리를 마쳤어요' : '아직 새 알림이 없어요'}>
      {filter!=='all' || source ? <AssistantButton label="전체 알림 보기" secondary icon="refresh" onPress={clear} /> :
        <Notice>선택한 앱의 새 알림이 여기에 표시돼요. 이전 기록은 앱 구분에서 볼 수 있어요.</Notice>}
    </AssistantCard>;

  return <>
    <FlatList style={{backgroundColor:colors.background}} contentContainerStyle={s.content} data={shown}
      keyExtractor={row=>row.id} refreshing={refreshing} onRefresh={refresh}
      ListHeaderComponent={enabled ? <View style={styles.stack}>
        <AssistantButton label={(filter==='all' ? '미정리 알림' : filters[filter])+' '+shown.length+'건 한 번에 정리'}
          icon="checkmark-done" disabled={!shown.length} onPress={()=>setReview(shown)} />
        <View style={styles.wrap}>
          {(Object.keys(filters) as Filter[]).map(key=>
            <Pressable key={key} accessibilityRole="button" accessibilityState={{selected:filter===key}}
              onPress={()=>setFilter(key)}
              style={[styles.touch,{paddingHorizontal:12,borderRadius:24,borderWidth:1,
                borderColor:filter===key ? colors.primary : colors.surfaceBorder,
                backgroundColor:filter===key ? colors.primary : colors.surface}]}>
              <Text style={[s.body,{fontWeight:'600',color:filter===key ? colors.onPrimary : colors.textSecondary}]}>{filters[key]}</Text>
            </Pressable>)}
        </View>
        {source && <AssistantButton label={(names.get(source) ?? source)+' 필터 해제'} icon="close" secondary onPress={()=>setSource(null)} />}
      </View> : null}
      renderItem={({item})=><NotificationCard item={item} onPress={()=>setReview([item])} />}
      ListEmptyComponent={empty}
      ListFooterComponent={process.env.EXPO_PUBLIC_INBOX_PREVIEW === '1' ?
        <AssistantButton label="예시로 체험" secondary icon="eye-outline" onPress={()=>setPreview(true)} /> : null} />
    {choosing && <Sheet title="앱별 필터" onDismiss={()=>setChoosing(false)}>
      <AssistantButton label="전체 앱" icon="apps-outline" secondary={source!==null} onPress={()=>{setSource(null);setChoosing(false);}} />
      {[...names].map(([pkg,name])=><AssistantButton key={pkg} label={name} secondary={source!==pkg}
        icon="notifications-outline" onPress={()=>{setSource(pkg);setChoosing(false);}} />)}
      <AssistantButton label="알림 수집 설정" icon="settings-outline" secondary onPress={()=>{setChoosing(false);settings();}} />
    </Sheet>}
    {review && <ReviewSheet items={review} visible={!!enabled} onDismiss={()=>setReview(null)} refresh={refresh} />}
    <PlayUpdateDialog blocked={!!review || choosing || schedules.isLoading || (!data && !error)} />
  </>;
}
