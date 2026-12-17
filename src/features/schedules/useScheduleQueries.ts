/**
 * 일정 관련 TanStack Query Hooks
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAppSelector } from '../../store/store';
import type { ScheduleDoc } from '../../types';
import { weekBounds, weekDateKeys } from './calendarWeek';
import {
    createSchedule,
    CreateScheduleInput,
    deleteSchedule,
    getSchedule,
    getSchedulesByRange,
    getSchedulesByTitle,
    getSchedulesByUser,
    updateSchedule,
    setScheduleCompleted,
} from './scheduleService';

const QUERY_KEY = 'schedules';

/** 유저 전체 일정 */
export function useSchedules() {
  const uid = useAppSelector((s) => s.auth.uid);

  return useQuery<ScheduleDoc[]>({
    queryKey: [QUERY_KEY, uid],
    queryFn: () => (uid ? getSchedulesByUser(uid) : Promise.resolve([])),
    enabled: !!uid,
  });
}

/** 월간 일정 */
export function useMonthSchedules(year: number, month: number, enabled = true) {
  const uid = useAppSelector((s) => s.auth.uid);
  const start = new Date(year, month - 1, 1, 0, 0, 0);
  const end = new Date(year, month, 0, 23, 59, 59, 999);

  return useQuery<ScheduleDoc[]>({
    queryKey: [QUERY_KEY, 'month', uid, year, month],
    queryFn: () => (uid ? getSchedulesByRange(uid, start, end, true) : Promise.resolve([])),
    enabled: !!uid && enabled,
  });
}

/** 주간 일정: 월 경계를 넘어가는 7일 전체를 조회합니다. */
export function useWeekSchedules(selected: string, enabled: boolean) {
  const uid = useAppSelector(s => s.auth.uid);
  const { start, end } = weekBounds(selected);
  return useQuery<ScheduleDoc[]>({
    queryKey: [QUERY_KEY, 'week', uid, weekDateKeys(selected)[0]],
    queryFn: () => uid ? getSchedulesByRange(uid, start, end, true) : Promise.resolve([]),
    enabled: !!uid && enabled,
  });
}

/** 일정 단건 */
export function useScheduleDetail(id: string | undefined) {
  return useQuery<ScheduleDoc | null>({
    queryKey: [QUERY_KEY, 'detail', id],
    queryFn: () => (id ? getSchedule(id) : Promise.resolve(null)),
    enabled: !!id,
  });
}

/** 일정 생성 */
export function useCreateSchedule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateScheduleInput) => createSchedule(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
    },
  });
}

/** 일정 업데이트 */
export function useUpdateSchedule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<Omit<ScheduleDoc, 'id' | 'createdAt'>> }) =>
      updateSchedule(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
    },
  });
}

/** 일정 완료/되돌리기: 저장된 행만 수정하고 모든 일정 쿼리를 갱신합니다. */
export function useSetScheduleCompleted() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({id, completed}: {id: string; completed: boolean}) => setScheduleCompleted(id, completed),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: [QUERY_KEY] }); },
  });
}

/** 일정 삭제 */
export function useDeleteSchedule() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => deleteSchedule(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
    },
  });
}

/** 같은 제목 관련 일정 */
export function useRelatedSchedules(title: string | undefined, excludeId: string | undefined) {
  const uid = useAppSelector((s) => s.auth.uid);

  return useQuery<ScheduleDoc[]>({
    queryKey: [QUERY_KEY, 'related', uid, title],
    queryFn: () =>
      uid && title ? getSchedulesByTitle(uid, title, excludeId) : Promise.resolve([]),
    enabled: !!uid && !!title,
  });
}
