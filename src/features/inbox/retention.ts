type Limits = { days: number; maxMB: number };
type CaptureSettings = {
  images: boolean; conversations: boolean; optionsConfirmed?: boolean;
  preferredImages?: boolean; preferredConversations?: boolean;
};

// An unconfirmed upgrade can display existing notifications by name without
// opting in to capturing additional conversation data or photos.
export function conversationGroupingEnabled(settings: CaptureSettings): boolean {
  return settings.preferredConversations ?? (settings.optionsConfirmed ? settings.conversations : true);
}

export function optionDraft(settings: CaptureSettings) {
  return {
    images: settings.preferredImages ?? (settings.optionsConfirmed ? settings.images : true),
    conversations: conversationGroupingEnabled(settings),
  };
}

export const periods = [7, 14, 30, 90, 180, 365, 0] as const;
export const capacities = [10, 50, 100, 500, 0] as const;

export function retentionLabel({ days, maxMB }: Limits): string {
  return [days ? days + '일' : '', maxMB ? maxMB + 'MB' : ''].filter(Boolean).join(' · ') || '무제한';
}

export function storageLabel(bytes: number): string {
  if (!bytes) return '0MB';
  if (bytes < 100_000) return '0.1MB 미만';
  return '약 ' + Math.round(bytes / 100_000) / 10 + 'MB';
}
