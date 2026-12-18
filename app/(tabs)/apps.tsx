import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, FlatList, Pressable, Text, View } from 'react-native';
import { AssistantButton, AssistantTextField, assistantStyles as s } from '@/src/components/AssistantUI';
import { useTheme } from '@/src/contexts/ThemeContext';
import { archiveBack, archiveRequest, archiveRoot, changeArchive, openArchiveGroup, roomLabel, syncGroupingPreference } from '@/src/features/inbox/ConversationNavigation';
import { InboxPager } from '@/src/features/inbox/InboxPager';
import { InboxPhoto } from '@/src/features/inbox/InboxPhoto';
import { AppLabel, Badge, IconButton, LoadState, Notice, NotificationCard, Sheet, styles } from '@/src/features/inbox/InboxUI';
import { sampleInbox } from '@/src/features/inbox/InboxPreview';
import { MemoEditor } from '@/src/features/inbox/MemoEditor';
import type { InboxItem, InboxMemo } from '@/src/features/inbox/native';
import { conversationGroupingEnabled, retentionLabel } from '@/src/features/inbox/retention';
import { ReviewSheet } from '@/src/features/inbox/ReviewSheet';
import { groupByPackage } from '@/src/features/inbox/review';
import { useInbox, useRetainedReview } from '@/src/features/inbox/useInbox';
import { useArchiveDestination } from '@/src/features/inbox/useArchiveDestination';
import { dayjs } from '@/src/lib/time';
import { uiTypography } from '@/src/lib/designTokens';

type Group = ReturnType<typeof groupByPackage>[number] & { hasRooms?: boolean };
type Row = Group | InboxItem | InboxMemo;

function ArchiveTabs({ labels, second, select }: {
  labels: [string,string]; second: boolean; select: (second: boolean) => void;
}) {
  const {colors} = useTheme();
  return <View style={[styles.row,{backgroundColor:colors.inputBackground,borderRadius:10,padding:4}]}>
    {labels.map((label,i)=>{
      const selected=second===(i===1);
      return <Pressable key={label} accessibilityRole="tab" accessibilityState={{selected}}
        style={[styles.touch,styles.flex,{backgroundColor:selected?colors.surface:colors.inputBackground,borderRadius:8}]}
        onPress={()=>select(i===1)}>
        <Text style={[s.body,{textAlign:'center',fontWeight:'700',color:selected?colors.text:colors.textSecondary}]}>{label}</Text>
      </Pressable>;
    })}
  </View>;
}

export default function AppsScreen() {
  const { colors } = useTheme();
  const navigation = useNavigation();
  const {view} = useLocalSearchParams<{view?:string}>();
  const [archive,setArchive] = useState(()=>archiveRoot(view==='memos'));
  const {app,room,photos} = archive;
  const memos = archive.view==='memos';
  const rooms = archive.view==='rooms';
  const search = archive.search!==null;
  const request = useMemo(()=>archiveRequest(archive), [archive]);
  const {data, error, refreshing, refresh} = useInbox(request);
  const list = useRef<FlatList<Row>>(null);
  const [examples,setExamples] = useState<InboxItem[]|null>(null);
  const [edit,setEdit] = useState<InboxMemo|null>(null);
  const [detail,setDetail] = useState<InboxItem|null>(null);
  const [review,setReview] = useState<InboxItem[]|null>(null);
  useRetainedReview(data,examples ? null : review,setReview);
  const open=useCallback((next: ReturnType<typeof archiveRoot>)=>{
    setReview(null); setDetail(null); setExamples(null); setArchive(next);
  },[]);
  const {fromHome,clear,itemId,notice,pending,onScrollToIndexFailed}=useArchiveDestination(list,archive,data,open);
  const reset=useCallback((showMemos:boolean)=>{
    clear();
    open(archiveRoot(showMemos));
  },[open,clear]);
  useEffect(()=>{
    list.current?.scrollToOffset({offset:0,animated:false});
  },[archive,examples]);
  useEffect(()=>{
    if (view==='memos') {
      reset(true);
      router.setParams({view:undefined});
    }
  },[view,reset]);
  useEffect(()=>{
    if (examples || pending) return;
    if (error || (data && (!data.accessGranted || !data.settings.enabled))) {
      setReview(null); setDetail(null);
      if (app) reset(false);
      return;
    }
    if (data) {
      const enabled = conversationGroupingEnabled(data.settings);
      if (app?.canGroup && app.groupingEnabled !== enabled) {
        setReview(null); setDetail(null);
        setArchive(current=>syncGroupingPreference(current,enabled));
        return;
      }
      const ids = new Set(data.items.map(row => row.id));
      setDetail(current => current && !ids.has(current.id) ? null : current);
    }
  },[data,error,examples,app,reset,pending]);
  useLayoutEffect(()=>{
    navigation.setOptions({headerRight:()=> <IconButton name={search?'close-outline':'search-outline'}
      label={search?'검색 닫기':'검색'} onPress={()=>{
        setExamples(null);
        setArchive(current=>changeArchive(current,{search:search ? null : ''}));
      }} />});
  },[navigation,search]);
  const back=useCallback(()=>{
    if (fromHome && !search && !photos) {
      router.navigate('/(tabs)');
      return true;
    }
    const previous=archiveBack(archive);
    if (!previous) return false;
    setArchive(previous);
    return true;
  },[archive,fromHome,photos,search]);
  useFocusEffect(useCallback(()=>{
    const listener=BackHandler.addEventListener('hardwareBackPress',()=>{
      if (examples) { setExamples(null); return true; }
      return back();
    });
    return ()=>listener.remove();
  },[back,examples]));
  const rows=useMemo<Row[]>(()=>{
    if (process.env.EXPO_PUBLIC_INBOX_PREVIEW==='1' && examples) return groupByPackage(examples);
    if (!data) return [];
    if (request.mode==='memos') return data.memos;
    if (request.mode==='items') return data.items;
    return data.groups;
  },[data,request.mode,examples]);
  const card=[styles.card, {borderColor:colors.surfaceBorder,backgroundColor:colors.surface}];
  const renderRow=({item}:{item:Row})=>{
    if ('latest' in item) {
      const {latest,pending,count}=item;
      return <Pressable accessibilityRole="button" accessibilityHint={rooms?'채팅방 알림 열기':'앱별 기록 열기'} style={card}
        onPress={()=>{
          if (examples) setReview(examples.filter(row=>row.packageName===latest.packageName));
          else if (data) setArchive(openArchiveGroup({...archive,page:data.page},latest,!!item.hasRooms,conversationGroupingEnabled(data.settings)));
        }}>
        <View style={styles.row}>
          {rooms ? <Text style={[styles.flex,uiTypography.sectionTitle,{color:colors.text}]} numberOfLines={2}>{roomLabel(latest)}</Text> :
            <AppLabel item={latest} />}
          <Notice>{count}건</Notice>
          <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
        </View>
        {(rooms || pending>0) && <View style={styles.wrap}>
          {pending>0 && <View style={[styles.badge,{backgroundColor:colors.primaryLight}]}>
            <Text style={[s.subtitle,{fontWeight:'600',color:colors.text}]}>{'미정리 '+pending}</Text>
          </View>}
          {rooms && latest.roomKey?.startsWith('name:') && <Notice>이름으로 묶음</Notice>}
          {rooms && <Notice>{dayjs(latest.receivedAt).format('M월 D일 HH:mm')}</Notice>}
        </View>}
        <Text style={[s.body,{color:colors.text}]} numberOfLines={1}>{latest.body || (latest.hasImage ? '사진' : latest.title)}</Text>
      </Pressable>;
    }
    if ('receivedAt' in item) {
      return <NotificationCard item={item} highlighted={item.id===itemId} onPress={()=>{
        if (item.state==='pending' || item.state==='ignore') setReview([item]);
        else setDetail(item);
      }} />;
    }
    return <Pressable accessibilityRole="button" accessibilityHint="메모 편집" style={card} onPress={()=>setEdit(item)}>
      <Notice>{item.sourceApp} · {dayjs(item.createdAt).format('YYYY.MM.DD HH:mm')}</Notice>
      <Text style={[uiTypography.sectionTitle,{color:colors.text}]}>{item.title}</Text>
      <Text style={[s.body,{color:colors.text}]} numberOfLines={3}>{item.body}</Text>
      {item.scheduleId && <Badge kind="schedule" text="일정 연결됨" />}
    </Pressable>;
  };
  if (pending) return <LoadState error={false} refresh={refresh} />;
  return <>
    <FlatList<Row> ref={list} data={rows} style={{backgroundColor:colors.background}} contentContainerStyle={s.content}
      extraData={itemId} onScrollToIndexFailed={onScrollToIndexFailed}
      keyExtractor={row=>'latest' in row ? (rooms ? 'room:'+(row.latest.roomKey ?? '') : 'app:'+row.latest.packageName) : row.id}
      refreshing={refreshing}
      onRefresh={refresh} keyboardShouldPersistTaps="handled" renderItem={renderRow}
      ListHeaderComponent={<View style={styles.stack}>
        <Text accessibilityRole="header" style={[s.heading,{fontWeight:'700',color:colors.text}]}>앱 구분</Text>
        <ArchiveTabs labels={['앱별 알림','저장된 메모']} second={memos} select={reset} />
        {!!notice && <View style={card}>
          <Notice>{notice}</Notice>
          <AssistantButton label="알림 수집 설정" secondary icon="options-outline" onPress={()=>router.navigate('/(tabs)/settings')} />
        </View>}
        {examples && <AssistantButton label="예시 앱 닫기" secondary icon="close" onPress={()=>setExamples(null)} />}
        {app && data?.accessGranted && data.settings.enabled && <>
          <View style={styles.row}>
            <IconButton name="arrow-back" label={search?'검색 닫기':photos?'사진 필터 해제':fromHome?'홈으로':room?'채팅방 목록으로':'전체 앱으로'}
              onPress={back} />
            <View style={styles.flex}>
              {room && <Notice>{app.name}</Notice>}
              <Text accessibilityRole="header" style={[uiTypography.sectionTitle,{color:colors.text}]}>{room?.name ?? app.name}</Text>
            </View>
          </View>
          {app.canGroup && !room && <>
            <ArchiveTabs labels={['채팅방별','전체 알림']} second={!rooms}
              select={all=>{
                if (!all && !app.groupingEnabled) {
                  router.navigate({pathname:'/(tabs)/settings',params:{inboxPanel:'conversations'}});
                  return;
                }
                setArchive(changeArchive(archive,{view:all?'items':'rooms'}));
              }} />
            {!app.groupingEnabled && <Notice>분류가 꺼져 있어요. ‘채팅방별’을 누르면 설정이 열려요.</Notice>}
          </>}
          {(room?.key==='' || (rooms && data.groups.some(group=>!group.latest.roomKey))) &&
            <Notice>채팅방과 보낸 사람을 알 수 없는 알림은 ‘기타 알림’에 모아요.</Notice>}
          {room?.key.startsWith('name:') &&
            <Notice>채팅방 정보가 없어 같은 이름으로 묶었어요. 이름이 같은 다른 사람의 알림도 있을 수 있어요.</Notice>}
          {room && <Pressable accessibilityRole="checkbox" accessibilityState={{checked:photos}}
            style={[styles.touch,styles.row,{alignSelf:'flex-start'}]}
            onPress={()=>setArchive(changeArchive(archive,{photos:!photos}))}>
            <Ionicons name={photos?'checkbox':'square-outline'} size={24} color={colors.primary} />
            <Text style={[s.body,{color:colors.text}]}>사진 모아보기</Text>
          </Pressable>}
        </>}
        {search && <AssistantTextField label={memos?'저장된 메모 검색':rooms?'채팅방 검색':'알림 검색'}
          value={archive.search ?? ''} onChangeText={value=>setArchive(current=>changeArchive(current,{search:value}))}
          placeholder={rooms?'채팅방, 보낸 사람, 제목 또는 내용':app?'제목 또는 내용':'앱 이름, 제목 또는 내용'} />}
      </View>}
      ListEmptyComponent={!data ? <LoadState error={error} refresh={refresh} /> :
        <View style={card}>
          <Notice>{request.search ? '검색 결과가 없어요.' : memos ? '홈에서 메모로 저장한 내용이 여기에 표시돼요.' :
            photos ? '사진이 포함된 알림이 없어요.' : app ? '아직 보관된 알림이 없어요.' : '보관 중인 알림이 없어요.'}</Notice>
          {!request.search && !memos && !app && !notice && <>
            <Text style={[s.body,{color:colors.text}]}>{data.accessGranted && data.settings.enabled && data.settings.packages.length ? '선택한 앱에서 새 알림이 오면 여기에 표시돼요.' : '알림을 읽을 앱을 선택하고 수집을 켜면 새 알림이 앱별로 모여요.'}</Text>
            <AssistantButton label="알림 수집 설정" secondary icon="options-outline" onPress={()=>router.navigate('/(tabs)/settings')} />
            {process.env.EXPO_PUBLIC_INBOX_PREVIEW==='1' && !search &&
              <AssistantButton label="예시 앱 보기" secondary icon="eye-outline" onPress={()=>setExamples(sampleInbox().items)} />}
          </>}
        </View>}
      ListFooterComponent={data && !examples ? <View style={styles.stack}>
        <InboxPager page={data.page} size={request.size} total={data.total} onPage={page=>setArchive({...archive,page})} />
        {!memos && <View style={{backgroundColor:colors.inputBackground,padding:12,borderRadius:8}}>
          <Notice>일반 알림 보관 기준 · {retentionLabel(data.settings)}</Notice>
          <Notice>저장한 메모와 일정은 그대로 남아요.</Notice>
        </View>}
      </View> : null}
    />
    {edit && <MemoEditor memo={edit} refresh={refresh} onDismiss={()=>setEdit(null)} />}
    {review && <ReviewSheet key={examples?'preview':'inbox'} example={!!examples} items={review} visible={!!examples || (!!data?.accessGranted && data.settings.enabled)}
      refresh={refresh} onDismiss={()=>setReview(null)} />}
    {detail && <Sheet visible={!!data?.accessGranted && data.settings.enabled} title={detail.sourceApp} onDismiss={()=>setDetail(null)}>
      <Notice>{dayjs(detail.receivedAt).format('YYYY.MM.DD HH:mm')}</Notice>
      <Text style={[uiTypography.sectionTitle,{color:colors.text}]}>{detail.title}</Text>
      <Text style={[s.body,{color:colors.text}]}>{detail.body}</Text>
      {detail.hasImage && <InboxPhoto item={detail} />}
    </Sheet>}
  </>;
}
