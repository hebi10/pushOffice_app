import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { assistantStyles as s } from '@/src/components/AssistantUI';
import { useTheme } from '@/src/contexts/ThemeContext';
import { dayjs } from '@/src/lib/time';
import { type Filter, InboxControls, NotificationCard, styles } from './InboxUI';
import { MemoEditor } from './MemoEditor';
import type { InboxItem, InboxKind, InboxMemo } from './native';
import { ReviewSheet } from './ReviewSheet';

export function sampleInbox() {
  const now = dayjs();
  const row = (index:number, sourceApp:string, title:string, body:string, kind:InboxKind, suggestedTitle:string): InboxItem => ({
    id:'preview-'+index, packageName:'preview.'+sourceApp, sourceApp, title, body, kind, suggestedTitle,
    receivedAt:now.subtract(2+index*15,'minute').valueOf(), state:'pending', icon:null,
    startAt:index===0 ? now.add(1,'day').hour(15).minute(0).valueOf() : null,
    suggestedDate:index===1 ? now.add(2,'month').date(15).format('YYYY-MM-DD') : null,
  });
  const items = [
    row(0,'카카오톡','김팀장','내일 오후 3시에 회의실 A에서 주간 미팅 진행합니다.','schedule','주간 미팅'),
    row(1,'Gmail','항공권 예약',now.add(2,'month').format('M월')+' 15일 도쿄행 항공편 탑승 수속 안내입니다.','schedule','항공편 탑승 수속'),
    row(2,'Slack','디자인팀','최종 시안 피그마 링크 공유드립니다. 확인 부탁드려요.','memo','최종 시안 피그마 링크'),
    row(3,'카카오톡','이과장','네, 확인했어요.','ignore','확인 답장'),
    row(4,'메시지','총무팀','공용 자료실 사용 안내를 확인해 주세요.','memo','자료실 사용 안내'),
  ];
  const memo:InboxMemo = {...items[2], title:items[2].suggestedTitle, createdAt:now.valueOf(),updatedAt:now.valueOf(),scheduleId:null};
  return {items,memo};
}

export function InboxPreview({exit}: {exit:()=>void}) {
  const { colors } = useTheme();
  const [{ items, memo }] = useState(sampleInbox);
  const [review,setReview]=useState<InboxItem[]|null>(null);
  const [editing,setEditing]=useState(false);
  const [filter,setFilter]=useState<Filter>('all');
  const shown=items.filter(item=>filter==='all' || item.kind===filter);
  return <ScrollView contentContainerStyle={s.content} style={{backgroundColor:colors.background}}>
    <InboxControls example filter={filter} setFilter={setFilter} count={shown.length} onReview={()=>setReview(shown)} />
    <View style={[styles.wrap,{justifyContent:'space-between'}]}>
      <Text style={[s.caption,{color:colors.textSecondary}]}>예시 · 저장 안 됨</Text>
      <Pressable accessibilityRole="button" style={styles.touch} onPress={()=>setEditing(true)}>
        <Text style={[s.subtitle,{color:colors.text,fontWeight:'600'}]}>예시 메모 편집</Text>
      </Pressable>
      <Pressable accessibilityRole="button" style={styles.touch} onPress={exit}>
        <Text style={[s.subtitle,{color:colors.text,fontWeight:'600'}]}>체험 종료</Text>
      </Pressable>
    </View>
    <View style={styles.stack}>
      {shown.map(item=><NotificationCard key={item.id} item={item} onPress={()=>setReview([item])} />)}
    </View>
    {review && <ReviewSheet items={review} visible example onDismiss={()=>setReview(null)} refresh={()=>{}} />}
    {editing && <MemoEditor memo={memo} example onDismiss={()=>setEditing(false)} refresh={()=>{}} />}
  </ScrollView>;
}
