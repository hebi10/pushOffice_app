import React from 'react';
import { Keyboard, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/src/contexts/ThemeContext';
import type { useCalendarEntry } from '@/src/features/schedules/useCalendarEntry';
import { uiRadii, uiSizes, uiSpacing, uiTypography } from '@/src/lib/designTokens';
import { dayjs } from '@/src/lib/time';

type Props = {
  entry: ReturnType<typeof useCalendarEntry>;
  addButton: React.ReactNode;
};

export function CalendarComposer({ entry, addButton }: Props) {
  const { colors } = useTheme();
  const { selected, draft, dirty, busy, preview, action, timeInvalid, timeText } = entry;
  const selectedDay = dayjs(selected).format('M월 D일');
  const different = preview?.date && preview.date !== selected;
  const target = different ? dayjs(preview.date).format(
    preview.date?.slice(0,4) === selected.slice(0,4) ? 'M월 D일' : 'YYYY년 M월 D일'
  ) : selectedDay;
  const when = draft.allDay ? '종일' : [preview?.time, preview?.endTime].filter(Boolean).join(' – ');
  const saveLabel = action === 'confirmDate' ? target + '에 저장' : '저장';
  const canSave = action === 'save' || action === 'confirmDate';
  const inputStyle = [styles.field, { color: colors.text, backgroundColor: colors.inputBackground }];
  const button = (label: string, onPress: () => void, active = false, disabled = false) => (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={label}
      disabled={busy || disabled} accessibilityState={{ disabled: busy || disabled, selected: active }}
      onPress={onPress} style={[styles.action, active && { backgroundColor: colors.primary }, disabled && { opacity: 0.45 }]}>
      <Text style={[styles.actionText, { color: active ? colors.onPrimary : colors.text }]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      {dirty && (
        <View accessibilityLiveRegion="polite">
          <Text numberOfLines={2} style={[styles.preview, { color: different ? colors.primary : colors.text }]}>
            {[target + ' (' + dayjs(preview?.date ?? selected).format('dd') + ')', when, preview?.title].filter(Boolean).join(' · ')}
          </Text>
          {(timeInvalid || preview?.message) && (
            <Text style={[uiTypography.caption, { color: colors.textSecondary }]}>
              {timeInvalid ? '24시간제로 입력해 주세요. 예) 1530' : preview?.message}
            </Text>
          )}
        </View>
      )}
      <View style={styles.row}>
        <TextInput accessibilityLabel="달력 일정 빠른 입력" placeholder={selectedDay + '에 일정 추가'}
          placeholderTextColor={colors.textSecondary} style={[...inputStyle, styles.grow]}
          value={draft.text} onChangeText={entry.edit} editable={!busy} maxLength={4096}
          returnKeyType="done" onSubmitEditing={Keyboard.dismiss} />
        {dirty ? (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="입력 지우기"
            disabled={busy} style={styles.action} onPress={() => entry.discard(Keyboard.dismiss)}>
            <Ionicons name="close-circle-outline" size={21} color={colors.textSecondary} />
          </TouchableOpacity>
        ) : addButton}
      </View>
      {dirty && (
        <View style={styles.row}>
          {timeText === null ? button('시간 선택', () => entry.setTime('')) : (
            <View style={styles.row}>
              <TextInput accessibilityLabel="시작 시간, 24시간제" placeholder="1530" keyboardType="number-pad"
                maxLength={5} autoFocus editable={!busy} value={timeText} onChangeText={entry.setTime}
                style={[...inputStyle, styles.clock]} placeholderTextColor={colors.textSecondary} />
              {button('자동', () => entry.setTime(null))}
            </View>
          )}
          {button('종일', entry.toggleAllDay, draft.allDay)}
          {different && button('선택일로', entry.useSelected)}
          <View style={styles.grow} />
          {button('상세', () => { void entry.submit(true); }, false, timeInvalid)}
          {button(busy ? '저장 중' : saveLabel, () => { void entry.submit(false); }, canSave, !canSave)}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: uiSpacing.xs, paddingVertical: uiSpacing.xxs, gap: uiSpacing.xxs },
  row: { flexDirection: 'row', alignItems: 'center', gap: uiSpacing.xxs, flexWrap: 'wrap' },
  grow: { flex: 1, minWidth: 0 },
  field: {
    ...uiTypography.body, minHeight: uiSizes.touchMinHeight, paddingHorizontal: uiSpacing.xs,
    borderRadius: uiRadii.field, paddingVertical: uiSpacing.xxs,
  },
  clock: { minWidth: 70, textAlign: 'center', fontVariant: ['tabular-nums'] },
  preview: { ...uiTypography.body, fontWeight: '500' },
  action: {
    minWidth: uiSizes.touchMinHeight, minHeight: uiSizes.touchMinHeight, alignItems: 'center',
    justifyContent: 'center', paddingHorizontal: uiSpacing.xs, borderRadius: uiRadii.button, maxWidth: '100%',
  },
  actionText: { ...uiTypography.button, fontSize: 14, fontWeight: '500' },
});
