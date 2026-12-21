import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { assistantStyles as s } from '@/src/components/AssistantUI';
import { useTheme } from '@/src/contexts/ThemeContext';
import { uiSpacing, uiTypography } from '@/src/lib/designTokens';
import { dayjs } from '@/src/lib/time';
import { useAdaptiveLayout } from '@/src/lib/useAdaptiveLayout';
import { roomLabel } from './ConversationNavigation';
import { bubbleInfo, initialFor } from './conversationPresentation';
import { InboxPhoto } from './InboxPhoto';
import { notificationStatus, styles } from './InboxUI';
import type { InboxItem } from './native';

function Initial({name, small}: {name: string; small?: boolean}) {
  const { isDark } = useTheme();
  return <View style={[chat.initial, small && chat.small, {backgroundColor:isDark ? '#2B394F' : '#DFE6F0'}]}>
    <Text style={[small ? uiTypography.button : uiTypography.sectionTitle, {color:isDark ? '#C7DBF7' : '#374D69'}]}
      adjustsFontSizeToFit numberOfLines={1}>{initialFor(name)}</Text>
  </View>;
}

export function ConversationRow({latest,count,pending,onPress}: {
  latest: InboxItem; count: number; pending: number; onPress: () => void;
}) {
  const { colors } = useTheme();
  const name = roomLabel(latest);
  const inferred = latest.roomKey?.startsWith('name:');
  const time = dayjs(latest.receivedAt).format(dayjs().isSame(latest.receivedAt,'day') ? 'HH:mm' : 'M월 D일');
  const preview = latest.body.trim() || (latest.hasImage ? '사진' : latest.title);
  return <Pressable accessibilityRole="button" onPress={onPress}
    accessibilityLabel={[name, inferred && '이름으로 묶음', count+'건', '미정리 '+pending+'건', time, preview].filter(Boolean).join(', ')}
    accessibilityHint="채팅방 알림 열기"
    style={({pressed})=>[styles.row,chat.room, pressed && {backgroundColor:colors.primaryLight}]}>
    <Initial name={name} />
    <View style={[styles.flex,styles.row,chat.roomText,{borderBottomColor:colors.divider}]}>
      <View style={[styles.flex,chat.lines]}>
        <View style={styles.row}>
          <Text numberOfLines={1} style={[uiTypography.sectionTitle,{flexShrink:1,color:colors.text}]}>{name}</Text>
          <Text style={[s.caption,{color:colors.textSecondary}]}>{count}건</Text>
        </View>
        <Text numberOfLines={1} style={[s.subtitle,{color:colors.textSecondary}]}>
          {inferred ? '이름으로 묶음 · ' : ''}{preview}
        </Text>
      </View>
      <View style={[chat.lines,{alignItems:'flex-end'}]}>
        <Text style={[s.caption,{color:colors.textSecondary}]}>{time}</Text>
        {!!pending && <View style={styles.row}>
          <Text style={[s.caption,{color:colors.textSecondary}]}>미정리</Text>
          <Text style={[s.caption,chat.count,{backgroundColor:colors.brandAccent,color:colors.surface}]}>{pending}</Text>
        </View>}
      </View>
    </View>
  </Pressable>;
}

export function ConversationBubble({items,index,highlighted,onPress}: {
  items:InboxItem[]; index:number; highlighted:boolean; onPress:()=>void;
}) {
  const {colors,isDark}=useTheme();
  const {narrow}=useAdaptiveLayout();
  const item=items[index];
  const {sender,body,showSender,showDate}=bubbleInfo(items,index);
  const time=dayjs(item.receivedAt).format('A h:mm');
  const {kind,text}=notificationStatus(item);
  const canReview=item.state==='pending' || item.state==='ignore';
  const tint=isDark ? '#1F3047' : '#E9F1FF';
  const accent=isDark ? colors.brandAccent : '#1D53BD';
  const active=highlighted || (item.state==='pending' && kind==='schedule');
  const tone=active ? accent : colors.textSecondary;
  const actions=<View style={[styles.wrap,chat.tools]}>
    <View style={[chat.state,{backgroundColor:active ? tint : colors.primaryLight}]}>
      {kind==='schedule' && <Ionicons name="calendar-outline" color={tone} size={14} />}
      <Text style={[s.caption,{color:tone,fontWeight:'600'}]}>{text}</Text>
    </View>
    {canReview && <Text style={[s.caption,chat.action,{borderColor:active ? accent : colors.inputBorder,color:tone}]}>정리</Text>}
  </View>;
  return <View>
    {showDate && <Text accessibilityRole="header" style={[s.caption,chat.date,{backgroundColor:colors.inputBackground,color:colors.textSecondary}]}>
      {dayjs(item.receivedAt).format(dayjs().isSame(item.receivedAt,'year') ? 'M월 D일 (ddd)' : 'YYYY년 M월 D일 (ddd)')}
    </Text>}
    <View style={[chat.message,{marginTop:showSender ? uiSpacing.sm : uiSpacing.xxs}]}>
      {showSender ? <Initial name={sender} small /> : <View style={chat.small}/>}
      <View style={styles.flex}>
        <Pressable accessibilityRole="button" accessibilityState={{selected:highlighted}} onPress={onPress}
          accessibilityLabel={[highlighted && '홈에서 선택한 알림',sender,time,body,text,canReview && '정리'].filter(Boolean).join(', ')}
          accessibilityHint={canReview ? '이 알림 한 건 정리' : '알림 상세 보기'}
          style={({pressed})=>({minHeight:48,opacity:pressed ? 0.65 : 1})}>
          <View style={styles.row}>
            {showSender && <Text numberOfLines={2} style={[uiTypography.button,{flexShrink:1,color:colors.text}]}>{sender}</Text>}
            <Text style={[s.caption,{color:colors.textSecondary}]}>{time}</Text>
          </View>
          <View style={[!narrow && styles.row,chat.bubbleRow]}>
            <View style={[chat.bubble,{backgroundColor:colors.chatAssistantBubble,borderColor:colors.chatAssistantBorder},
              highlighted && {backgroundColor:tint,borderColor:tint,borderLeftWidth:3,borderLeftColor:colors.brandAccent}]}>
              {highlighted && <View style={[styles.row,{marginBottom:4}]}>
                <Ionicons name="pin" size={14} color={accent} />
                <Text style={[s.caption,{color:accent,flexShrink:1}]}>홈에서 선택한 알림</Text>
              </View>}
              <Text style={[s.body,{color:colors.chatAssistantText}]}>{body}</Text>
            </View>
            {actions}
          </View>
        </Pressable>
        {item.hasImage && <View style={chat.photo}><InboxPhoto item={item}/></View>}
      </View>
    </View>
  </View>;
}

export function ConversationBoundary({older, loading, failed, retry}: {
  older?:boolean; loading:boolean; failed:boolean; retry:()=>void;
}) {
  const {colors}=useTheme();
  const label = older ? '이전 대화' : '최근 대화';
  if (loading) return <View style={[styles.touch,styles.row]} accessibilityLiveRegion="polite">
    <ActivityIndicator color={colors.textSecondary} />
    <Text style={[s.caption,{color:colors.textSecondary}]}>{label} 불러오는 중</Text>
  </View>;
  if (!failed) return null;
  return <Pressable accessibilityRole="button" accessibilityLabel={label+' 다시 시도'} style={[styles.touch,styles.row]} onPress={retry}>
    <Ionicons name="refresh" color={colors.primary} size={16} />
    <Text style={[uiTypography.button,{color:colors.primary}]}>다시 시도</Text>
  </Pressable>;
}

const chat=StyleSheet.create({
  initial:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center'},
  small:{width:34,height:34},
  room:{gap:uiSpacing.sm},
  roomText:{paddingVertical:uiSpacing.sm,borderBottomWidth:StyleSheet.hairlineWidth},
  lines:{gap:3},
  count:{minWidth:22,lineHeight:22,paddingHorizontal:5,borderRadius:14,textAlign:'center',fontWeight:'700',overflow:'hidden'},
  date:{alignSelf:'center',borderRadius:16,paddingVertical:5,paddingHorizontal:12,marginVertical:8,overflow:'hidden'},
  message:{flexDirection:'row',alignItems:'flex-start',gap:uiSpacing.xs},
  bubbleRow:{justifyContent:'space-between',gap:6,marginTop:3},
  bubble:{alignSelf:'flex-start',flexShrink:1,paddingHorizontal:12,paddingVertical:8,borderRadius:16,borderTopLeftRadius:3,borderWidth:1},
  tools:{gap:5,justifyContent:'flex-end'},
  state:{flexDirection:'row',gap:3,alignItems:'center',borderRadius:6,paddingHorizontal:6,paddingVertical:3},
  action:{paddingHorizontal:7,paddingVertical:2,borderRadius:6,borderWidth:1,fontWeight:'600'},
  photo:{width:160,maxWidth:'100%',borderRadius:12,overflow:'hidden',marginTop:5},
});
