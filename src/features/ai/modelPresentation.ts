type DeviceModel = {
  title: string; engine: 'AICore' | 'LiteRT-LM'; selected: boolean; state: string;
  totalMemoryMb?: number; minAvailableMb?: number; memoryReady?: boolean;
};

export function insufficientDeviceRam(model: DeviceModel): boolean {
  return model.engine === 'LiteRT-LM' && (model.totalMemoryMb ?? 0) > 0
    && (model.totalMemoryMb ?? 0) < (model.minAvailableMb ?? 0);
}

export function modelMemoryHint(model: DeviceModel): string {
  if (insufficientDeviceRam(model)) return '기기 전체 RAM이 실행 기준보다 작습니다. 더 작은 모델을 선택해 주세요.';
  return model.engine === 'LiteRT-LM' && model.memoryReady === false
    ? '현재 여유 RAM이 부족합니다. 다른 앱을 닫거나 작은 모델을 선택해 주세요.' : '';
}

export function selectedAiStatus(model: DeviceModel | null) {
  if (!model?.selected) return { status: 'unavailable', title: '', message: '기본 모델 상태를 확인하지 못했습니다.' };
  const memory = modelMemoryHint(model);
  const ready = model.engine === 'AICore' ? model.state === 'available'
    : model.state === 'installed' && !memory && model.memoryReady === true;
  return {
    status: ready ? 'available' : 'unavailable',
    title: model.title,
    message: ready ? '사용 가능' : memory || '모델 관리에서 설치 및 지원 상태를 확인해 주세요.',
  };
}

/** Display only device-reported model measurements; never substitute example results. */
export function downloadPercent(downloaded: number, total: number): number | null {
  if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(downloaded)) return null;
  return Math.max(0, Math.min(100, Math.round((Math.max(0, downloaded) / total) * 100)));
}

type TestResult = {
  success: boolean;
  title?: string;
  startAt?: number;
  repeatType?: 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
  durationMs: number;
  message?: string;
  verifyMs?: number;
  initializeMs?: number;
  generationMs?: number;
  availableRamBeforeMb?: number;
  availableRamAfterMb?: number;
};

export function describeModelTest(result: TestResult): { headline: string; details: string } {
  const hasDuration = Number.isFinite(result.durationMs) && result.durationMs > 0;
  const duration = hasDuration ? ' · ' + Math.round(result.durationMs).toLocaleString('ko-KR') + 'ms' : '';
  const headline = (result.success ? '테스트 결과' : '테스트 실패') + duration;
  if (!result.success) {
    return { headline, details: result.message?.trim() || '모델 실행에 실패했습니다.' };
  }

  const timestamp = result.startAt;
  const hasValidDate = typeof timestamp === 'number'
    && Number.isFinite(timestamp) && timestamp > 0 && Number.isFinite(new Date(timestamp).getTime());
  const dateLabel = hasValidDate
    ? new Date(timestamp).toLocaleString('ko-KR')
    : '날짜·시간 미확인';
  const repeatLabel = result.repeatType === 'daily' ? '매일 반복'
    : result.repeatType === 'weekly' ? '매주 반복'
    : result.repeatType === 'monthly' ? '매월 반복'
    : result.repeatType === 'yearly' ? '매년 반복'
    : result.repeatType === 'none' ? '반복 없음' : '반복 확인 필요';

  return {
    headline,
    details: [result.title?.trim() || '제목 미확인', dateLabel, repeatLabel].join(' · '),
  };
}

/** Timings and device RAM snapshots are measured on-device; no peak-memory claim. */
export function describeInferenceMetrics(result: TestResult): string[] {
  const out: string[] = [];
  for (const [label, value] of [
    ['SHA-256 검사', result.verifyMs], ['모델 준비', result.initializeMs], ['응답 생성', result.generationMs],
  ] as const) {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      out.push(label + ' ' + Math.round(value).toLocaleString('ko-KR') + 'ms');
    }
  }
  const before = result.availableRamBeforeMb, after = result.availableRamAfterMb;
  if (typeof before === 'number' && typeof after === 'number' && Number.isFinite(before) &&
      Number.isFinite(after) && before >= 0 && after >= 0) {
    out.push('기기 전체 여유 RAM: ' + Math.round(before).toLocaleString('ko-KR') +
      ' → ' + Math.round(after).toLocaleString('ko-KR') + 'MB (실행 전·종료 후, 최대 사용량 아님)');
  }
  return out;
}
