import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AssistantButton, assistantStyles as s } from '@/src/components/AssistantUI';
import { useTheme } from '@/src/contexts/ThemeContext';
import { uiRadii, uiSizes, uiSpacing, uiTypography } from '@/src/lib/designTokens';
import { dayjs } from '@/src/lib/time';
import { InboxPhoto } from './InboxPhoto';
import { archiveRequests } from './ConversationNavigation';
import { homeCardHeader } from './review';
import type { InboxItem, InboxKind } from './native';

export const labels = { schedule: '일정', memo: '메모', ignore: '무시' };

const filters = { all:'전체', schedule:'일정 후보', memo:'메모 후보' };
export type Filter = keyof typeof filters;

export function InboxControls({filter,setFilter,count,onReview,example=false,paged=false}: {
  filter: Filter; setFilter: (value: Filter)=>void; count: number; onReview: ()=>void; example?: boolean; paged?: boolean;
}) {
  const {colors}=useTheme();
  return <>
    <AssistantButton label={paged ? '이 페이지 '+count+'건 정리' : example && filter==='all' ? `예시 알림 ${count}건 정리` : `${filter==='all' ? '미정리 알림' : filters[filter]} ${count}건 한 번에 정리`}
      icon="sparkles-outline" disabled={!count} onPress={onReview} />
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
  </>;
}

export function IconButton({ name, label, onPress }: {
  name: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void;
}) {
  const { colors } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.touch}>
    <Ionicons name={name} size={24} color={colors.text} />
  </Pressable>;
}

export function Sheet({ title, search, children, onDismiss, footer, busy, visible = true }: {
  search?: React.ReactNode;
  title: string; children: React.ReactNode; onDismiss: () => void; footer?: React.ReactNode; busy?: boolean; visible?: boolean;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  // A widget opened from the launcher must not replace an unfinished review or edit.
  // Backgrounding temporarily hides the modal while the archive is rechecked.
  // The draft still exists until the sheet actually unmounts.
  React.useEffect(() => archiveRequests.hold(), []);
  const close = () => { if (!busy) onDismiss(); };
  return <Modal transparent visible={visible} onRequestClose={close}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[styles.overlay, { paddingTop: insets.top + 8 }]}>
      <Pressable style={StyleSheet.absoluteFill} importantForAccessibility="no" onPress={close} />
      <View accessibilityViewIsModal style={[styles.panel, { backgroundColor: colors.surface, paddingBottom: Math.max(16, insets.bottom) }]}>
        <View style={[styles.row, !!search && {alignItems:'flex-start'}]}>
          <View style={[styles.flex, styles.stack]}>
            {!!title && <Text accessibilityRole="header" style={[uiTypography.dialogTitle, { color: colors.text }, !!search && {paddingTop:10}]}>{title}</Text>}
            {search}
          </View>
          <IconButton name="close-outline" label="닫기" onPress={close} />
        </View>
        <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={styles.stack} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {footer}
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

export function Notice({ children, error }: { children: React.ReactNode; error?: boolean }) {
  const { colors } = useTheme();
  return <Text accessibilityLiveRegion="polite" style={[s.subtitle, {color:error ? colors.danger : colors.textSecondary}]}>{children}</Text>;
}

export function LoadState({ error, refresh }: { error: boolean; refresh: () => void }) {
  return error ? <View style={styles.stack}>
    <Notice error>저장된 기록을 열지 못했어요. Android 앱에서 다시 시도해 주세요.</Notice>
    <AssistantButton secondary label="다시 불러오기" icon="refresh" onPress={refresh} />
  </View> : <Notice>기록을 불러오는 중이에요.</Notice>;
}

export function Badge({kind, text}: {kind: InboxKind; text: string}) {
  const { colors, isDark } = useTheme();
  const schedule = kind === 'schedule';
  const color = schedule ? (isDark ? colors.brandAccent : '#1D53BD') : colors.text;
  return <View style={[styles.badge, {backgroundColor:schedule ? (isDark ? '#1F3047' : '#EDF4FF') : colors.inputBackground}]}>
    <Ionicons name={schedule ? 'calendar-outline' : kind === 'memo' ? 'document-text-outline' : 'remove-circle-outline'} color={color} size={16} />
    <Text style={[s.subtitle, {fontWeight:'600', flexShrink:1, color}]}>{text}</Text>
  </View>;
}

export function AppLabel({ item, detail }: {item: InboxItem; detail?: boolean}) {
  const { colors } = useTheme();
  return <View style={[styles.row, styles.flex]}>
    {item.icon ? <Image source={{ uri: item.icon }} style={{ width: 24, height: 24 }} /> :
      <Ionicons name="apps-outline" color={colors.textSecondary} size={22} />}
    <Text numberOfLines={2} style={[uiTypography.sectionTitle, styles.flex, { color: colors.text }]}>
      {item.sourceApp}{detail && item.title ? ' · ' + item.title : ''}
    </Text>
  </View>;
}

function HomeLabel({item}: {item: InboxItem}) {
  const { colors } = useTheme();
  const [broken, setBroken] = React.useState(false);
  const { title, initial } = homeCardHeader(item);
  return <View style={[styles.row, styles.flex]}>
    {item.icon && !broken
      ? <Image source={{uri:item.icon}} onError={()=>setBroken(true)} style={{width:24,height:24}} />
      : <View style={[styles.fallback, {backgroundColor:colors.inputBackground}]}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={{fontWeight:'700',color:colors.text}}>{initial}</Text>
        </View>}
    <Text numberOfLines={2} style={[uiTypography.sectionTitle, styles.flex, {color:colors.text}]}>{title}</Text>
  </View>;
}

export function notificationStatus(item: InboxItem) {
  const kind = item.state === 'pending' ? item.kind : item.state;
  const text = item.state === 'pending' ? (kind === 'ignore' ? '무시 제안' : labels[kind] + ' 후보') :
    ({schedule:'달력 등록됨', memo:'메모 저장됨', ignore:'무시됨'})[item.state];
  return {kind, text};
}

export function NotificationCard({item, onPress, onReview, highlighted}: {
  item: InboxItem; onPress: () => void; onReview?: () => void; highlighted?: boolean;
}) {
  const { colors } = useTheme();
  const {kind,text} = notificationStatus(item);
  const label = onReview ? homeCardHeader(item).label : null;
  const time = dayjs(item.receivedAt).format(dayjs().isSame(item.receivedAt, 'day') ? 'A h:mm' : 'M월 D일');
  return <View style={[styles.card, {backgroundColor:colors.surface, borderColor:colors.surfaceBorder},
    highlighted && {borderColor:colors.brandAccent, backgroundColor:colors.primaryLight}]}>
    <Pressable accessibilityRole="button" accessibilityState={{selected:!!highlighted}}
      accessibilityLabel={label ? [label, time, item.body, text].filter(Boolean).join(', ') : undefined}
      accessibilityHint={onReview?'앱 구분에서 이 알림 보기':'알림 상세 보기'} onPress={onPress} style={styles.stack}>
      <View style={styles.row}>
        {onReview ? <HomeLabel item={item} /> : <AppLabel item={item} detail />}
        <Text style={[s.caption,{fontSize:13,color:colors.textSecondary}]}>
          {time}
        </Text>
      </View>
      <Text numberOfLines={3} style={[s.body,{color:colors.text}]}>{item.body}</Text>
      {!onReview && <Badge kind={kind} text={text} />}
    </Pressable>
    {onReview && <View style={[styles.wrap,{justifyContent:'space-between',marginVertical:-uiSpacing.xs}]}>
      <View accessible={false} importantForAccessibility="no-hide-descendants"><Badge kind={kind} text={text} /></View>
      <Pressable accessibilityRole="button" accessibilityLabel={label+' 정리'} onPress={onReview} style={styles.touch}>
        {({pressed})=><View style={[styles.organize,{backgroundColor:pressed?colors.primaryLight:colors.inputBackground}]}>
          <Text style={[s.subtitle,{fontWeight:'600',color:colors.text}]}>정리</Text>
        </View>}
      </Pressable>
    </View>}
    {item.hasImage && <InboxPhoto item={item} />}
  </View>;
}

export const styles = StyleSheet.create({
  fallback:{width:24,height:24,borderRadius:uiRadii.field,alignItems:'center',justifyContent:'center'},
  organize:{minWidth:uiSizes.touchMinHeight,minHeight:28,justifyContent:'center',alignItems:'center',
    borderRadius:uiRadii.field,paddingHorizontal:uiSpacing.xs,paddingVertical:uiSpacing.xxs},
  row:{flexDirection:'row', alignItems:'center', gap:uiSpacing.xs},
  wrap:{flexDirection:'row', flexWrap:'wrap', alignItems:'center', gap:uiSpacing.xs},
  stack:{gap:uiSpacing.sm},
  flex:{flex:1, minWidth:0},
  touch:{minWidth:uiSizes.touchMinHeight, minHeight:uiSizes.touchMinHeight, justifyContent:'center', alignItems:'center'},
  card:{padding:uiSizes.cardPadding, gap:uiSpacing.xs, borderRadius:uiRadii.card, borderWidth:uiSizes.borderWidth},
  badge:{alignSelf:'flex-start', flexDirection:'row', alignItems:'center', gap:uiSpacing.xxs, paddingHorizontal:uiSpacing.xs,
    paddingVertical:uiSpacing.xxs, borderRadius:uiRadii.field},
  overlay:{flex:1, backgroundColor:'rgba(0,0,0,0.45)', justifyContent:'flex-end'},
  panel:{width:'100%', maxWidth:720, maxHeight:'96%', alignSelf:'center', padding:uiSpacing.md,
    borderTopLeftRadius:20, borderTopRightRadius:20, gap:uiSpacing.sm},
});
