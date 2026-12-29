import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Keyboard } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { PushOfficeNative, type CalendarEntryResult } from '@/modules/push-office-native';
import { showToast } from '@/src/components/ui/toast';
import { dayjs } from '@/src/lib/time';
import { clockValue, editorAction, moveDraft, type CalendarDraft } from './calendarDay';

const emptyDraft = { text: '' };

function confirmOverlap(message?: string) {
  return new Promise<boolean>(resolve => {
    Alert.alert('겹치는 일정이 있어요', message, [
      { text: '다시 확인', style: 'cancel', onPress: () => resolve(false) },
      { text: '그대로 저장', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

// Keep the draft above both presentations. Nothing typed here is persisted until an explicit save.
export function useCalendarEntry(selected: string, onSaved: (date: string) => void) {
  const cache = useQueryClient();
  const [draft, setDraft] = useState<CalendarDraft>(emptyDraft);
  const [timeText, setTimeText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const dirty = Boolean(draft.text.trim());
  const time = timeText === null ? undefined : clockValue(timeText);
  const input = useMemo(() => ({
    ...draft, date: selected, requestId: randomUUID(), ...(time ? { time } : {}),
  }), [draft, selected, time]);
  const [checked, setChecked] = useState<{ input: typeof input; result: CalendarEntryResult }>();
  const preview = checked?.input === input ? checked.result : undefined;
  const action = time === null ? 'time' : editorAction(preview, selected);
  useEffect(() => {
    if (!dirty || time === null) return;
    let active = true;
    const timer = setTimeout(() => {
      void PushOfficeNative.previewCalendarEntry(input).then(result => {
        if (active) setChecked({ input, result });
      }).catch(() => {
        if (active) setChecked({ input, result: { status: 'invalid', message: '미리보기를 불러오지 못했어요. 상세에서 확인해 주세요.' } });
      });
    }, 160);
    return () => { active = false; clearTimeout(timer); };
  }, [input, dirty, time]);

  const clear = useCallback(() => {
    setDraft(emptyDraft);
    setTimeText(null);
    setChecked(undefined);
  }, []);
  const discard = useCallback((after: () => void) => {
    if (lock.current) return;
    const finish = () => { clear(); after(); };
    if (!dirty) return finish();
    Alert.alert('입력한 내용을 지울까요?', '저장하지 않은 내용이 사라집니다.', [
      { text: '계속 작성', style: 'cancel' }, { text: '지우기', onPress: finish },
    ]);
  }, [clear, dirty]);
  const changeDay = useCallback((target: string, after: () => void, cancel?: () => void) => {
    if (lock.current) return cancel?.();
    if (!dirty || target === selected) return after();
    const label = dayjs(target).format('YYYY년 M월 D일');
    Alert.alert('입력 중인 일정도 옮길까요?', label + '로 날짜를 바꾸고 입력 내용은 유지합니다.', [
      { text: '취소', style: 'cancel', onPress: cancel },
      { text: '함께 이동', onPress: () => { setDraft(old => moveDraft(old, target)); after(); } },
    ]);
  }, [dirty, selected]);

  async function submit(detail: boolean) {
    if (lock.current || !dirty || time === null) return;
    if (!detail && (!preview?.date || (action !== 'save' && action !== 'confirmDate'))) return;
    lock.current = true;
    setBusy(true);
    Keyboard.dismiss();
    try {
      const expected = preview?.date ?? selected;
      let result = detail
        ? await PushOfficeNative.openCalendarEntry(input)
        : await PushOfficeNative.saveCalendarEntry(input, false, expected);
      if (result.status === 'overlap') {
        if (!await confirmOverlap(result.message)) return;
        result = await PushOfficeNative.saveCalendarEntry(input, true, expected);
      }
      if (result.status === 'saved') {
        clear();
        onSaved(result.date ?? expected);
        void cache.invalidateQueries({ queryKey: ['schedules'] });
        showToast(result.message ?? '일정을 저장했어요.');
      } else if (result.status !== 'cancelled') {
        setChecked({ input, result });
        showToast(result.message ?? '저장하지 못했어요. 입력 내용을 확인해 주세요.');
      }
    } catch {
      showToast(detail ? '상세 입력을 열 수 없어요.' : '저장을 확인하지 못했어요. 다시 시도해 주세요.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return {
    selected, draft, dirty, busy, preview, action, timeText, timeInvalid: time === null,
    submit, discard, changeDay,
    edit(text: string) {
      if (lock.current) return;
      if (!text.trim()) { clear(); setDraft({ text }); }
      else setDraft(old => ({ ...old, text }));
    },
    setTime(value: string | null) {
      if (lock.current) return;
      setTimeText(value);
      setDraft(old => ({ ...old, allDay: false }));
    },
    toggleAllDay() {
      if (lock.current) return;
      setTimeText(null);
      setDraft(old => ({ ...old, allDay: !old.allDay }));
    },
    useSelected() {
      if (!lock.current) setDraft(old => moveDraft(old, selected));
    },
  };
}
