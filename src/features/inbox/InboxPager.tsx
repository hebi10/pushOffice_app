import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { assistantStyles as s } from '@/src/components/AssistantUI';
import { useTheme } from '@/src/contexts/ThemeContext';
import { styles } from './InboxUI';
import { pageRange } from './review';

type Props = { page: number; size: number; total: number; onPage: (page:number)=>void; chooseSize?: ()=>void };

export function InboxPager({page:current,size,total,onPage,chooseSize}:Props) {
  const { colors } = useTheme();
  const { page, pages, start, end } = pageRange(total,current,size);
  if (pages===1 && !chooseSize) return null;
  const move=(next:number,icon:'chevron-back'|'chevron-forward',label:string)=>{
    const disabled=next<1 || next>pages;
    return <Pressable accessibilityRole="button" accessibilityState={{disabled}} accessibilityLabel={label}
      disabled={disabled} style={styles.touch} onPress={()=>onPage(next)}>
      <Ionicons size={20} name={icon} color={disabled ? colors.surfaceBorder : colors.text} />
    </Pressable>;
  };
  return <View style={[styles.wrap,{justifyContent:'space-between'}]}>
    {chooseSize && <Pressable accessibilityRole="button" accessibilityLabel={'페이지당 '+size+'개, 변경하기'}
      onPress={chooseSize} style={[styles.touch,styles.row]}>
      <Text style={[s.body,{color:colors.text,fontWeight:'600'}]}>{size}개씩</Text>
      <Ionicons name="chevron-down" size={16} color={colors.text} />
    </Pressable>}
    <Text style={[s.caption,{color:colors.textSecondary}]} accessibilityLiveRegion="polite">
      {total ? start+'–'+end+' / '+total+'건' : '0건'}
    </Text>
    {pages>1 && <View style={styles.row}>
      {move(page-1,'chevron-back','이전 페이지')}
      <Text style={[s.body,{color:colors.text}]} accessibilityLabel={pages+'페이지 중 '+page+'페이지'}>{page} / {pages}</Text>
      {move(page+1,'chevron-forward','다음 페이지')}
    </View>}
  </View>;
}
