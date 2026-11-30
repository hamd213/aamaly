export type PrayerProgressData = {
  checklists: Record<string, string[]>;
  tasbih: Record<string, number>;
  checklistUpdatedAt: Record<string, string>;
  tasbihUpdatedAt: Record<string, string>;
};

export const PRAYER_PROGRESS_KEY = 'aamaly-prayer-data-v1';

export function normalizePrayerProgress(value: unknown): PrayerProgressData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { checklists: {}, tasbih: {}, checklistUpdatedAt: {}, tasbihUpdatedAt: {} };
  const source = value as Record<string, unknown>;
  const checklists: Record<string, string[]> = {};
  const tasbih: Record<string, number> = {};
  const checklistUpdatedAt: Record<string, string> = {};
  const tasbihUpdatedAt: Record<string, string> = {};
  if (source.checklists && typeof source.checklists === 'object' && !Array.isArray(source.checklists)) {
    for (const [day, prayers] of Object.entries(source.checklists as Record<string, unknown>)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && Array.isArray(prayers)) {
        checklists[day] = [...new Set(prayers.filter((prayer): prayer is string => ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'].includes(String(prayer))))];
      }
    }
  }
  if (source.tasbih && typeof source.tasbih === 'object' && !Array.isArray(source.tasbih)) {
    for (const [day, count] of Object.entries(source.tasbih as Record<string, unknown>)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && typeof count === 'number' && Number.isFinite(count) && count >= 0) tasbih[day] = Math.floor(count);
    }
  }
  for (const [key, target] of [['checklistUpdatedAt', checklistUpdatedAt], ['tasbihUpdatedAt', tasbihUpdatedAt]] as const) {
    const sourceMap = source[key];
    if (sourceMap && typeof sourceMap === 'object' && !Array.isArray(sourceMap)) {
      for (const [day, at] of Object.entries(sourceMap as Record<string, unknown>)) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(day) && typeof at === 'string' && !Number.isNaN(Date.parse(at))) target[day] = at;
      }
    }
  }
  return { checklists, tasbih, checklistUpdatedAt, tasbihUpdatedAt };
}

export function updatePrayerChecklist(data: PrayerProgressData, day: string, prayers: string[], at = new Date().toISOString()): PrayerProgressData {
  return {
    ...data,
    checklists: { ...data.checklists, [day]: [...new Set(prayers.filter(prayer => ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'].includes(prayer)))] },
    checklistUpdatedAt: { ...data.checklistUpdatedAt, [day]: at },
  };
}

export function updateTasbihCount(data: PrayerProgressData, day: string, count: number, at = new Date().toISOString()): PrayerProgressData {
  return {
    ...data,
    tasbih: { ...data.tasbih, [day]: Number.isFinite(count) && count >= 0 ? Math.floor(count) : 0 },
    tasbihUpdatedAt: { ...data.tasbihUpdatedAt, [day]: at },
  };
}
