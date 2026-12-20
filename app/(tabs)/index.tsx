import { router, useFocusEffect, useNavigation } from 'expo-router';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { InboxPager } from '@/src/features/inbox/InboxPager';
import { archiveRequests } from '@/src/features/inbox/ConversationNavigation';
import { pageSizes, readPageSize } from '@/src/features/inbox/review';
import { SettingsChoiceRow } from '@/src/components/settings/SettingsUI';
import { AssistantButton, AssistantCard, assistantStyles as s } from '@/src/components/AssistantUI';
import { PushOfficeNative } from '@/modules/push-office-native';
import { showError } from '@/src/components/ui/toast';
import { InboxPreview } from '@/src/features/inbox/InboxPreview';
import { useTheme } from '@/src/contexts/ThemeContext';
import { type Filter, IconButton, InboxControls, LoadState, NotificationCard, Notice, Sheet, styles } from '@/src/features/inbox/InboxUI';
import { ReviewSheet } from '@/src/features/inbox/ReviewSheet';
import { useInbox, useRetainedReview } from '@/src/features/inbox/useInbox';
import type { InboxItem } from '@/src/features/inbox/native';
import { PlayUpdateDialog } from '@/src/features/playUpdate/PlayUpdateDialog';
import { useSchedules } from '@/src/features/schedules';

const PAGE_SIZE_KEY = '@pushoffice/home-page-size';

export default function HomeScreen() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const schedules = useSchedules();
  const [filter,setFilter] = useState<Filter>('all');
  const [source,setSource] = useState<string|null>(null);
  const list = useRef<FlatList<InboxItem>>(null);
  const offset = useRef(0);
  const restore = useRef<number|null>(null);
  const returning = useRef(false);
  const [page,setPage] = useState(1);
  const [size,setSize] = useState<number>(30);
  const [chooseSize,setChooseSize] = useState(false);
  const sizePicked = useRef(false);
  useEffect(()=>{
    let live = true;
    void AsyncStorage.getItem(PAGE_SIZE_KEY).then(value=>{
      if (live && !sizePicked.current) setSize(readPageSize(value));
    }).catch(()=>{});
    return ()=>{live=false;};
  },[]);
  const query = useMemo(()=>({mode:'home' as const,source,filter,page,size}),[source,filter,page,size]);
  const { data, error, refreshing, refresh } = useInbox(query);
  useEffect(()=>{
    restore.current=null; returning.current=false; offset.current=0;
    list.current?.scrollToOffset({offset:0,animated:false});
  },[query]);
  useFocusEffect(React.useCallback(()=>{
    returning.current=restore.current!==null;
    return ()=>{returning.current=false;};
  },[]));
  // The inbox intentionally clears on blur. Wait for the new page to be laid out
  // before applying the offset, even when the list reports the same content size.
  useEffect(()=>{
    if (!data || !returning.current || restore.current===null) return;
    const y=restore.current;
    const move=()=>list.current?.scrollToOffset({offset:y,animated:false});
    const frame=requestAnimationFrame(move);
    const settle=setTimeout(()=>{
      if (returning.current && restore.current===y) move();
      returning.current=false;
      restore.current=null;
    },160);
    return ()=>{cancelAnimationFrame(frame); clearTimeout(settle);};
  },[data]);
  useEffect(()=>{if (data && data.page!==page) setPage(data.page);},[data,page]);
  const changeSize = (value:number)=>{
    sizePicked.current=true;
    setSize(value); setPage(1); setChooseSize(false);
    void AsyncStorage.setItem(PAGE_SIZE_KEY,String(value)).catch(()=>
      showError(null,'페이지 크기를 저장하지 못했어요. 이번에만 적용해요.'));
  };
  const [choosing,setChoosing] = useState(false);
  const [review,setReview] = useState<InboxItem[]|null>(null);
  useRetainedReview(data,review,setReview);
  const [preview,setPreview] = useState(false);
  const enabled = data?.accessGranted && data.settings.enabled && data.settings.packages.length > 0;
  useLayoutEffect(()=>{
    navigation.setOptions({headerRight:()=> preview ? null : <View style={styles.row}>
      <IconButton name="calendar-outline" label="알림 일정 요약" onPress={()=>router.push('/inbox-agenda')} />
      <IconButton name="options-outline" label="앱별 필터" onPress={()=>setChoosing(true)} />
    </View>});
  },[navigation,preview]);
  useEffect(()=>{
    if (error || (data && !enabled)) { setReview(null); setSource(null); setChoosing(false); setChooseSize(false); }
  },[error,data,enabled]);

  if (process.env.EXPO_PUBLIC_INBOX_PREVIEW === '1' && preview) {
    return <InboxPreview exit={()=>setPreview(false)} />;
  }
  const pending = enabled ? data.items.filter(item=>item.state==='pending') : [];
  const names = new Map(data?.apps.map(app=>[app.packageName,app.name]));
  const shown = pending.filter(item=>(filter==='all' || item.kind===filter) && (!source || item.packageName===source));
  const clear = () => { setPage(1); setFilter('all'); setSource(null); };
  const selectApp = (pkg:string|null) => { setPage(1); setSource(pkg); setChoosing(false); };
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
    <FlatList ref={list} style={{backgroundColor:colors.background}} contentContainerStyle={s.content} data={shown}
      onScroll={event=>{offset.current=event.nativeEvent.contentOffset.y;}} scrollEventThrottle={32}
      onScrollBeginDrag={()=>{returning.current=false; restore.current=null;}}
      keyExtractor={row=>row.id} refreshing={refreshing} onRefresh={refresh}
      ListHeaderComponent={enabled ? <View style={styles.stack}>
        {data.storageError && <Notice error>저장 공간이 부족해 새 알림을 저장하지 못했어요. 기기 공간을 확인해 주세요.</Notice>}
        <InboxControls filter={filter} setFilter={value=>{setPage(1);setFilter(value);}} count={shown.length}
          onReview={()=>setReview(shown)} paged={data.total>size} />
        <InboxPager page={data.page} size={size} total={data.total} onPage={setPage} chooseSize={()=>setChooseSize(true)} />
        {source && <AssistantButton label={(names.get(source) ?? source)+' 필터 해제'} icon="close" secondary onPress={()=>selectApp(null)} />}
      </View> : null}
      renderItem={({item})=><NotificationCard item={item} onReview={()=>setReview([item])} onPress={()=>{
        restore.current=offset.current;
        archiveRequests.open(item.packageName,item.id);
      }} />}
      ListEmptyComponent={empty}
      ListFooterComponent={<>
        {enabled && <InboxPager page={data.page} size={size} total={data.total} onPage={setPage} />}
        {process.env.EXPO_PUBLIC_INBOX_PREVIEW === '1' &&
          <AssistantButton label="예시로 체험" secondary icon="eye-outline" onPress={()=>setPreview(true)} />}
      </>} />
    {chooseSize && <Sheet title="페이지당 알림 수" onDismiss={()=>setChooseSize(false)}>
      {pageSizes.map(value=><SettingsChoiceRow key={value} icon="list-outline" selected={value===size}
        title={value+'개'+(value===30?' (기본)':'')} onPress={()=>changeSize(value)} />)}
    </Sheet>}
    {choosing && <Sheet title="앱별 필터" onDismiss={()=>setChoosing(false)}>
      <AssistantButton label="전체 앱" icon="apps-outline" secondary={source!==null} onPress={()=>selectApp(null)} />
      {[...names].map(([pkg,name])=><AssistantButton key={pkg} label={name} secondary={source!==pkg}
        icon="notifications-outline" onPress={()=>selectApp(pkg)} />)}
      <AssistantButton label="알림 수집 설정" icon="settings-outline" secondary onPress={()=>{setChoosing(false);settings();}} />
    </Sheet>}
    {review && <ReviewSheet items={review} visible={!!enabled} onDismiss={()=>setReview(null)} refresh={refresh} />}
    <PlayUpdateDialog blocked={!!review || chooseSize || choosing || schedules.isLoading || (!data && !error)} />
  </>;
}
