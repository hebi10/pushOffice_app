import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { Calendar } from 'react-native-calendars';
import { useTheme } from '@/src/contexts/ThemeContext';
import type { MonthCell } from '@/src/features/schedules/calendarMonth';
import { uiRadii, uiSizes, uiTypography } from '@/src/lib/designTokens';
import { dayjs } from '@/src/lib/time';

type DayProps = React.ComponentProps<NonNullable<React.ComponentProps<typeof Calendar>['dayComponent']>>;
export type DayMark = {
  accessibilityLabel?: string;
  selected?: boolean;
  selectedColor?: string;
  selectedTextColor?: string;
  dots?: { key: string; color: string; selectedDotColor: string }[];
  cell?: MonthCell;
  count?: number;
  today?: boolean;
  googleColor?: string;
  focusRef?: (node: View | null) => void;
};

export function CalendarMonthDay({ date, marking, onPress }: DayProps) {
  const { colors } = useTheme();
  if (!date) return null;
  const mark = marking as DayMark | undefined;
  const { today, selected, count, dots, cell } = mark ?? {};
  const current = dayjs(date.dateString);
  const weekend = current.day() === 0 ? colors.danger : current.day() === 6 ? colors.brandAccent : colors.text;
  const ink = today ? colors.onPrimary : !cell ? colors.textTertiary : weekend;
  const more = cell?.overflow ?? 0;
  const countLabel = more ? '+' + more : count ? count + '건' : '';
  const label = [current.format('YYYY년 M월 D일 dddd'), today && '오늘', mark?.accessibilityLabel,
    more > 0 && ('외 ' + more + '건 더 보기')].filter(Boolean).join(', ');

  return (
    <TouchableOpacity ref={mark?.focusRef} accessible accessibilityRole="button" accessibilityState={{ selected: !!selected }}
      accessibilityLabel={label} accessibilityHint="하루 일정 보기" style={styles.day}
      onPress={() => onPress?.(date)}>
      <View style={[styles.number, today && { backgroundColor: colors.primary }]}>
        <Text maxFontSizeMultiplier={1.3} style={[styles.numeral, { color: ink }]}>{date.day}</Text>
      </View>
      <View style={styles.bands}>
        {cell?.lanes.map((band, lane) => (
          <View key={lane} style={[styles.band, band && {
            backgroundColor: band.google ? mark?.googleColor : colors.primary,
            marginLeft: band.left ? 0 : 4, marginRight: band.right ? 0 : 4,
            borderTopLeftRadius: band.left ? 0 : 2, borderBottomLeftRadius: band.left ? 0 : 2,
            borderTopRightRadius: band.right ? 0 : 2, borderBottomRightRadius: band.right ? 0 : 2,
          }]} />
        ))}
      </View>
      <View style={styles.meta}>
        {dots?.map(dot => <View key={dot.key} style={[styles.dot, { backgroundColor: dot.color }]} />)}
        {countLabel ? <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}
          style={[styles.count, { color: colors.textSecondary }]}>{countLabel}</Text> : null}
      </View>
      {selected && <View pointerEvents="none" style={[styles.outline, { borderColor: colors.text }]} />}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  day: {
    alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', minHeight: uiSizes.touchMinHeight,
    paddingVertical: 2, gap: 2,
  },
  number: { minWidth: 24, minHeight: 24, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
  numeral: { ...uiTypography.body, lineHeight: 21, fontWeight: '500', fontVariant: ['tabular-nums'] },
  bands: { width: '100%', height: 8, gap: 2 },
  band: { height: 3 },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 14, paddingHorizontal: 2 },
  dot: { width: 4, height: 4, borderRadius: 2 },
  count: { ...uiTypography.caption, lineHeight: 14, fontSize: 11, flexShrink: 1, fontVariant: ['tabular-nums'] },
  outline: { ...StyleSheet.absoluteFillObject, borderWidth: 1.5, borderRadius: uiRadii.field },
});
