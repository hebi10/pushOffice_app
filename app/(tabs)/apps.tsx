import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, FlatList, Image, Pressable, Text, View, type ViewToken } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AssistantButton, AssistantTextField, assistantStyles as s } from '@/src/components/AssistantUI';
import { useTheme } from '@/src/contexts/ThemeContext';
import { archiveBack, archiveRequest, archiveRoot, beginArchiveSearch, changeArchive, openArchiveGroup, syncGroupingPreference } from '@/src/features/inbox/ConversationNavigation';
import { ConversationBoundary, ConversationBubble, ConversationRow } from '@/src/features/inbox/ConversationUI';
import { InboxPager } from '@/src/features/inbox/InboxPager';
import { InboxPhoto } from '@/src/features/inbox/InboxPhoto';
import { AppLabel, Badge, IconButton, LoadState, Notice, NotificationCard, Sheet, styles } from '@/src/features/inbox/InboxUI';
import { sampleInbox } from '@/src/features/inbox/InboxPreview';
import { MemoEditor } from '@/src/features/inbox/MemoEditor';
import type { InboxItem, InboxMemo } from '@/src/features/inbox/native';
import { conversationGroupingEnabled, retentionLabel } from '@/src/features/inbox/retention';
import { ReviewSheet } from '@/src/features/inbox/ReviewSheet';
import { RoomDateFilter } from '@/src/features/inbox/RoomDateFilter';
import { groupByPackage } from '@/src/features/inbox/review';
import { useInbox, useRetainedReview } from '@/src/features/inbox/useInbox';
import { useArchiveDestination } from '@/src/features/inbox/useArchiveDestination';
import { dayjs } from '@/src/lib/time';
import { uiTypography } from '@/src/lib/designTokens';
import { useAdaptiveLayout } from '@/src/lib/useAdaptiveLayout';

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
  const insets = useSafeAreaInsets();
  const { narrow } = useAdaptiveLayout();
  const navigation = useNavigation();
  const {view} = useLocalSearchParams<{view?:string}>();
  const [archive,setArchive] = useState(()=>archiveRoot(view==='memos'));
  const {app,room,photos} = archive;
  const memos = archive.view==='memos';
  const rooms = archive.view==='rooms';
  const search = archive.search!==null;
  const request = useMemo(()=>archiveRequest(archive), [archive]);
  const {data, archiveAllowed, error, refreshing, refresh, edge, loadEdge, position, restoreId, checkId, trimmedId} = useInbox(request);
  const list = useRef<FlatList<Row>>(null);
  const roomOffset=useRef(0);
  const restoreRoomOffset=useRef<number|null>(null);
  const [examples,setExamples] = useState<InboxItem[]|null>(null);
  const [edit,setEdit] = useState<InboxMemo|null>(null);
  const [detail,setDetail] = useState<InboxItem|null>(null);
  const [review,setReview] = useState<InboxItem[]|null>(null);
  useRetainedReview(data,examples ? null : review,setReview);
  const open=useCallback((next: ReturnType<typeof archiveRoot>)=>{
    restoreRoomOffset.current=null;
    setReview(null); setDetail(null); setExamples(null); setArchive(next);
  },[]);
  const {fromHome,clear,itemId,notice,pending,onScrollToIndexFailed,canExtend,visibleIds,motion}=
    useArchiveDestination(list,archive,data,open,restoreId,checkId,trimmedId);
  const trackVisible = useCallback(({viewableItems}: {viewableItems:ViewToken<Row>[]})=>{
    visibleIds.current = new Set(viewableItems.map(token=>token.key));
    const row = viewableItems[Math.floor(viewableItems.length / 2)]?.item;
    if (row && 'receivedAt' in row) position.current.id = row.id;
  },[position,visibleIds]);
  const reset=useCallback((showMemos:boolean)=>{
    clear();
    open(archiveRoot(showMemos));
  },[open,clear]);
  useEffect(()=>{
    if (restoreRoomOffset.current!==null) return;
    if (rooms) roomOffset.current=0;
    list.current?.scrollToOffset({offset:0,animated:false});
  },[archive,examples,rooms]);
  useEffect(()=>{
    if (!rooms || !data || restoreRoomOffset.current===null) return;
    const offset=restoreRoomOffset.current;
    const frame=requestAnimationFrame(()=>{
      list.current?.scrollToOffset({offset,animated:false});
      roomOffset.current=offset;
      restoreRoomOffset.current=null;
    });
    return ()=>cancelAnimationFrame(frame);
  },[rooms,data]);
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
      setDetail(current => current ? data.items.find(row => row.id === current.id) ?? null : null);
    }
  },[data,error,examples,app,reset,pending]);
  const toggleSearch=useCallback(()=>{
    setExamples(null);
    const anchor = position.current.atBottom && !data?.hasNewer ? null : position.current.id;
    setArchive(current=>current.search===null ? beginArchiveSearch(current,anchor) : archiveBack(current) ?? current);
  },[data?.hasNewer,position]);
  useLayoutEffect(()=>{
    navigation.setOptions({headerShown:!room,headerRight:()=> <IconButton name={search?'close-outline':'search-outline'}
      label={search?'검색 닫기':'검색'} onPress={toggleSearch} />});
  },[navigation,search,room,toggleSearch]);
  const back=useCallback(()=>{
    if (fromHome && !search && !photos) {
      router.navigate('/(tabs)');
      return true;
    }
    const previous=archiveBack(archive);
    if (!previous) return false;
    if (archive.room && previous.view==='rooms') restoreRoomOffset.current=roomOffset.current;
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
  const renderRow=({item,index}:{item:Row;index:number})=>{
    if ('latest' in item) {
      const {latest,pending,count}=item;
      const openGroup=()=>{
        if (examples) setReview(examples.filter(row=>row.packageName===latest.packageName));
        else if (data) setArchive(openArchiveGroup({...archive,page:data.page},latest,!!item.hasRooms,conversationGroupingEnabled(data.settings)));
      };
      if (rooms) return <ConversationRow latest={latest} pending={pending} count={count} onPress={openGroup}/>;
      return <Pressable accessibilityRole="button" accessibilityHint="앱별 기록 열기" style={card} onPress={openGroup}>
        <View style={styles.row}>
          <AppLabel item={latest} />
          <Notice>{count}건</Notice>
          <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
        </View>
        {pending>0 && <View style={[styles.badge,{backgroundColor:colors.primaryLight}]}>
          <Text style={[s.subtitle,{fontWeight:'600',color:colors.text}]}>{'미정리 '+pending}</Text>
        </View>}
        <Text style={[s.body,{color:colors.text}]} numberOfLines={1}>{latest.body || (latest.hasImage ? '사진' : latest.title)}</Text>
      </Pressable>;
    }
    if ('receivedAt' in item) {
      const onPress=()=>{
        if (item.state==='pending' || item.state==='ignore') setReview([item]);
        else setDetail(item);
      };
      return room && data ? <ConversationBubble items={data.items} index={index} highlighted={item.id===itemId} onPress={onPress} />
        : <NotificationCard item={item} highlighted={item.id===itemId} onPress={onPress} />;
    }
    return <Pressable accessibilityRole="button" accessibilityHint="메모 편집" style={card} onPress={()=>setEdit(item)}>
      <Notice>{item.sourceApp} · {dayjs(item.createdAt).format('YYYY.MM.DD HH:mm')}</Notice>
      <Text style={[uiTypography.sectionTitle,{color:colors.text}]}>{item.title}</Text>
      <Text style={[s.body,{color:colors.text}]} numberOfLines={3}>{item.body}</Text>
      {item.scheduleId && <Badge kind="schedule" text="일정 연결됨" />}
    </Pressable>;
  };
  if (pending) return <LoadState error={false} refresh={refresh} />;
  const roomAppIcon=rooms && data?.groups[0]?.latest.icon;
  const searchField=search && <AssistantTextField label={memos?'저장된 메모 검색':rooms?'채팅방 검색':'알림 검색'}
    hideLabel={!!room}
    value={archive.search ?? ''} onChangeText={value=>setArchive(current=>changeArchive(current,{search:value}))}
    placeholder={rooms?'채팅방, 보낸 사람, 제목 또는 내용':app?'제목 또는 내용':'앱 이름, 제목 또는 내용'} />;
  return <>
    {room && archiveAllowed && <View style={{paddingTop:insets.top,backgroundColor:colors.headerBackground,borderBottomColor:colors.divider,borderBottomWidth:1}}>
      <View style={[styles.row,{paddingHorizontal:6,paddingVertical:5}]}>
        <IconButton name="arrow-back" label={search?'검색 닫기':photos?'사진 필터 해제':fromHome?'홈으로':'채팅방 목록으로'} onPress={back} />
        <View style={styles.flex}>
          <Text accessibilityRole="header" numberOfLines={1} style={[uiTypography.sectionTitle,{color:colors.text}]}>{room.name}</Text>
          <Text numberOfLines={1} style={[s.caption,{color:colors.textSecondary}]}>{app?.name}</Text>
        </View>
        <Pressable accessibilityRole="checkbox" accessibilityLabel="사진 모아보기" accessibilityState={{checked:photos}}
          style={[styles.touch,styles.row]} onPress={()=>setArchive(changeArchive(archive,{photos:!photos}))}>
          <Ionicons name={photos?'checkbox':narrow?'images-outline':'square-outline'} size={20} color={photos?colors.brandAccent:colors.textSecondary}/>
          {!narrow && <Text style={[s.subtitle,{color:colors.text}]}>사진 모아보기</Text>}
        </Pressable>
        <IconButton name={search?'close-outline':'search-outline'} label={search?'검색 닫기':'검색'} onPress={toggleSearch}/>
      </View>
      <View style={{paddingHorizontal:16,gap:6,paddingBottom:8}}>
        {searchField}
        {search && <RoomDateFilter value={archive.dates}
          onChange={dates=>setArchive(current=>changeArchive(current,{dates}))}/>}
        {data && <View style={styles.wrap}>
          <Text style={[s.caption,{color:colors.text,borderWidth:1,borderColor:colors.divider,borderRadius:14,paddingHorizontal:9,paddingVertical:3}]}>
            미정리 {data.roomPending ?? 0}건
          </Text>
          <Text accessibilityLiveRegion="polite" style={[s.caption,{color:colors.textSecondary}]}>
            {search ? (photos?'사진 검색 결과 ':'검색 결과 ') : photos?'사진 ':'전체 '}{data.total}건
          </Text>
        </View>}
        {room.key.startsWith('name:') && <Text style={[s.caption,{color:colors.textSecondary}]}>이름으로 묶었어요. 이름이 같은 다른 사람의 알림이 섞일 수 있어요.</Text>}
        {room.key==='' && <Notice>채팅방과 보낸 사람을 알 수 없는 알림이에요.</Notice>}
      </View>
    </View>}
    <FlatList<Row> ref={list} data={rows} inverted={!!room} style={{backgroundColor:rooms?colors.surface:colors.background}}
      contentContainerStyle={[s.content, (rooms || !!room) && {gap:0,paddingBottom:12}]}
      extraData={itemId} onScrollToIndexFailed={onScrollToIndexFailed}
      removeClippedSubviews={room ? false : undefined}
      maintainVisibleContentPosition={room ? {minIndexForVisible:0,
        ...(!data?.hasNewer ? {autoscrollToTopThreshold:16} : {})} : undefined}
      onViewableItemsChanged={trackVisible}
      onScrollBeginDrag={()=>{motion.current.gesture++; motion.current.dragging=true;}}
      onScrollEndDrag={()=>{motion.current.dragging=false;}}
      onMomentumScrollBegin={()=>{motion.current.momentum=true;}}
      onMomentumScrollEnd={()=>{motion.current.momentum=false;}}
      scrollEventThrottle={48}
      onScroll={({nativeEvent:event})=>{
        const offset=Math.max(0,event.contentOffset.y);
        if (rooms && data) roomOffset.current=offset;
        if (!room || !data) return;
        position.current.atBottom=offset<=16;
        if (!canExtend()) return;
        const height=event.layoutMeasurement.height;
        if (offset<height*0.45 && data.hasNewer) loadEdge('newer');
        else if (event.contentSize.height-offset<height*1.45 && data.hasOlder) loadEdge('older');
      }}
      onEndReached={room ? ()=>{if (canExtend()) loadEdge('older');} : undefined}
      onStartReached={room ? ()=>{if (canExtend()) loadEdge('newer');} : undefined}
      onStartReachedThreshold={0.45}
      onEndReachedThreshold={0.45}
      keyExtractor={row=>'latest' in row ? (rooms ? 'room:'+(row.latest.roomKey ?? '') : 'app:'+row.latest.packageName) : row.id}
      refreshing={refreshing}
      onRefresh={room ? undefined : refresh} keyboardShouldPersistTaps="handled" renderItem={renderRow}
      ListHeaderComponent={room ? <ConversationBoundary loading={edge.loading==='newer'} failed={edge.failed==='newer'}
        retry={()=>loadEdge('newer',true)}/> : <View style={styles.stack}>
        <Text accessibilityRole="header" style={[s.heading,{fontWeight:'700',color:colors.text}]}>앱 구분</Text>
        <ArchiveTabs labels={['앱별 알림','저장된 메모']} second={memos} select={reset} />
        {!!notice && <View style={card}>
          <Notice>{notice}</Notice>
          <AssistantButton label="알림 수집 설정" secondary icon="options-outline" onPress={()=>router.navigate('/(tabs)/settings')} />
        </View>}
        {examples && <AssistantButton label="예시 앱 닫기" secondary icon="close" onPress={()=>setExamples(null)} />}
        {app && data?.accessGranted && data.settings.enabled && <>
          <View style={styles.row}>
            <IconButton name="arrow-back" label={search?'검색 닫기':fromHome?'홈으로':'전체 앱으로'}
              onPress={back} />
            {!!roomAppIcon && <Image source={{uri:roomAppIcon}} style={{width:24,height:24}}/>}
            <View style={styles.flex}>
              <Text accessibilityRole="header" style={[uiTypography.sectionTitle,{color:colors.text}]}>{app.name}</Text>
            </View>
          </View>
          {app.canGroup && <>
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
          {rooms && data.groups.some(group=>!group.latest.roomKey) &&
            <Notice>채팅방과 보낸 사람을 알 수 없는 알림은 ‘기타 알림’에 모아요.</Notice>}
        </>}
        {searchField}
      </View>}
      ListEmptyComponent={!data ? <LoadState error={error} refresh={refresh} /> :
        <View style={card}>
          <Notice>{archive.dates ? '선택한 날짜에 조건과 맞는 알림이 없어요.' :
            request.search ? '검색 결과가 없어요.' : memos ? '홈에서 메모로 저장한 내용이 여기에 표시돼요.' :
            photos && !data.settings.images ? '사진 저장이 꺼져 있어요. 설정을 켠 뒤 받은 알림부터 사진을 저장해요.' :
            photos ? '저장된 사진이 없어요. 알림에 문구만 오면 사진을 저장할 수 없어요.' :
            app ? '아직 보관된 알림이 없어요.' : '보관 중인 알림이 없어요.'}</Notice>
          {room && photos && !data.settings.images && !archive.dates && !request.search &&
            <AssistantButton label="사진 저장 설정" secondary icon="options-outline"
              onPress={()=>router.navigate({pathname:'/(tabs)/settings',params:{inboxPanel:'conversations'}})} />}
          {!request.search && !memos && !app && !notice && <>
            <Text style={[s.body,{color:colors.text}]}>{data.accessGranted && data.settings.enabled && data.settings.packages.length ? '선택한 앱에서 새 알림이 오면 여기에 표시돼요.' : '알림을 읽을 앱을 선택하고 수집을 켜면 새 알림이 앱별로 모여요.'}</Text>
            <AssistantButton label="알림 수집 설정" secondary icon="options-outline" onPress={()=>router.navigate('/(tabs)/settings')} />
            {process.env.EXPO_PUBLIC_INBOX_PREVIEW==='1' && !search &&
              <AssistantButton label="예시 앱 보기" secondary icon="eye-outline" onPress={()=>setExamples(sampleInbox().items)} />}
          </>}
        </View>}
      ListFooterComponent={room ? <ConversationBoundary older loading={edge.loading==='older'} failed={edge.failed==='older'}
        retry={()=>loadEdge('older',true)}/> : data && !examples ? <View style={styles.stack}>
        <InboxPager page={data.page} size={request.size} total={data.total} onPage={page=>setArchive({...archive,page})} />
        {rooms ? <Text style={[s.caption,{color:colors.textSecondary,paddingVertical:10,textAlign:'center'}]}>
          일반 알림 {retentionLabel(data.settings)} 보관 · 저장한 메모와 일정은 유지
        </Text> : !memos && <View style={{backgroundColor:colors.inputBackground,padding:12,borderRadius:8}}>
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
