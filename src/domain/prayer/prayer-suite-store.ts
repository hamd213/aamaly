import type {
  AdhanSoundId,
  CalculationMethodId,
  DhikrItem,
  KhatmaPlan,
  MadhabId,
  MemorizationItem,
  MushafScrollMode,
  MushafThemeId,
  PrayerCompletionMode,
  PrayerKey,
  PrayerSettings,
  PrayerSuiteData,
  QadaaTrackerData,
  QuranBookmark,
  TafsirNote,
  VoiceRecordingMeta,
  WorshipDayLog,
} from './types';
import { DEFAULT_IQAMA_MINUTES } from './prayer-insights';

export const PRAYER_SUITE_KEY = 'aamaly-prayer-suite-v1';

const VALID_METHODS: readonly CalculationMethodId[] = [
  'Kuwait',
  'UmmAlQura',
  'Egyptian',
  'MuslimWorldLeague',
  'Qatar',
  'Dubai',
  'Karachi',
  'NorthAmerica',
  'Turkey',
  'Singapore',
];

const VALID_MADHABS: readonly MadhabId[] = ['shafi', 'hanafi'];
const VALID_SOUNDS: readonly AdhanSoundId[] = ['default', 'adhan_makkah', 'adhan_madinah', 'silent_visual'];
const VALID_THEMES: readonly MushafThemeId[] = ['madinah', 'modern', 'parchment', 'high_contrast'];
const VALID_SCROLLS: readonly MushafScrollMode[] = ['vertical', 'horizontal'];

export function createDefaultPrayerSettings(): PrayerSettings {
  return {
    locationMode: 'preset',
    cityId: 'hawally-kw',
    cityNameAr: 'حولي، الكويت',
    latitude: 29.3375,
    longitude: 48.0286,
    method: 'Kuwait',
    madhab: 'shafi',
    adjustments: {
      Fajr: 0,
      Sunrise: 0,
      Dhuhr: 0,
      Asr: 0,
      Maghrib: 0,
      Isha: 0,
    },
    iqamaMinutes: { ...DEFAULT_IQAMA_MINUTES },
    notifications: {
      enabled: false,
      preAdhanMinutes: 10,
      sound: 'default',
      perPrayer: {
        Fajr: true,
        Dhuhr: true,
        Asr: true,
        Maghrib: true,
        Isha: true,
      },
    },
  };
}

export function createDefaultQadaaData(): QadaaTrackerData {
  return {
    remaining: { Fajr: 0, Dhuhr: 0, Asr: 0, Maghrib: 0, Isha: 0 },
    completedTotal: 0,
    dailyGoal: 5,
    updatedAt: new Date(0).toISOString(),
  };
}

export function createDefaultWorshipDayLog(): WorshipDayLog {
  return {
    sunanRawatib: 0,
    duha: false,
    witr: false,
    qiyam: false,
    fasting: false,
    quranPages: 0,
    adhkarMorning: false,
    adhkarEvening: false,
  };
}

export function createDefaultPrayerSuiteData(): PrayerSuiteData {
  return {
    version: 1,
    updatedAt: new Date(0).toISOString(),
    settings: createDefaultPrayerSettings(),
    adhkarCountsByDay: {},
    customAdhkar: [],
    voiceRecordings: [],
    quran: {
      lastSurah: 1,
      lastAyah: 1,
      lastPage: 1,
      theme: 'madinah',
      nightMode: false,
      fontSize: 26,
      scrollMode: 'vertical',
      twoPageSpread: false,
      bookmarks: [],
      memorization: [],
      memorizationDailyLog: {},
      khatma: null,
    },
    tafsirNotes: [],
    audio: {
      selectedReciterId: null,
      selectedMoshafId: null,
      playbackRate: 1,
      favoriteReciterIds: [],
      favoriteRadioIds: [],
      lastPlayedSurah: null,
    },
    worshipLogs: {},
    prayerStatusesByDay: {},
    qadaa: createDefaultQadaaData(),
    fridaySunnahByDay: {},
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v && typeof v === 'object' && !Array.isArray(v));

const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
};

export function normalizePrayerSuiteData(input: unknown): PrayerSuiteData {
  const defaults = createDefaultPrayerSuiteData();
  if (!isRecord(input)) return defaults;

  const updatedAt =
    typeof input.updatedAt === 'string' && !Number.isNaN(Date.parse(input.updatedAt))
      ? input.updatedAt
      : defaults.updatedAt;

  // Settings
  const rawSettings = isRecord(input.settings) ? input.settings : {};
  const rawAdj = isRecord(rawSettings.adjustments) ? rawSettings.adjustments : {};
  const rawNotif = isRecord(rawSettings.notifications) ? rawSettings.notifications : {};
  const rawPerPrayer = isRecord(rawNotif.perPrayer) ? rawNotif.perPrayer : {};

  const preMin = Number(rawNotif.preAdhanMinutes);
  const validPreMin = ([0, 5, 10, 15, 30] as const).includes(preMin as 0 | 5 | 10 | 15 | 30)
    ? (preMin as 0 | 5 | 10 | 15 | 30)
    : 10;

  const settings: PrayerSettings = {
    locationMode: rawSettings.locationMode === 'gps' ? 'gps' : 'preset',
    cityId: typeof rawSettings.cityId === 'string' && rawSettings.cityId.trim() ? rawSettings.cityId : defaults.settings.cityId,
    cityNameAr:
      typeof rawSettings.cityNameAr === 'string' && rawSettings.cityNameAr.trim()
        ? rawSettings.cityNameAr.slice(0, 80)
        : defaults.settings.cityNameAr,
    latitude:
      typeof rawSettings.latitude === 'number' && Number.isFinite(rawSettings.latitude) && Math.abs(rawSettings.latitude) <= 90
        ? rawSettings.latitude
        : defaults.settings.latitude,
    longitude:
      typeof rawSettings.longitude === 'number' && Number.isFinite(rawSettings.longitude) && Math.abs(rawSettings.longitude) <= 180
        ? rawSettings.longitude
        : defaults.settings.longitude,
    method: VALID_METHODS.includes(rawSettings.method as CalculationMethodId)
      ? (rawSettings.method as CalculationMethodId)
      : defaults.settings.method,
    madhab: VALID_MADHABS.includes(rawSettings.madhab as MadhabId)
      ? (rawSettings.madhab as MadhabId)
      : defaults.settings.madhab,
    adjustments: {
      Fajr: clampInt(rawAdj.Fajr, -60, 60, 0),
      Sunrise: clampInt(rawAdj.Sunrise, -60, 60, 0),
      Dhuhr: clampInt(rawAdj.Dhuhr, -60, 60, 0),
      Asr: clampInt(rawAdj.Asr, -60, 60, 0),
      Maghrib: clampInt(rawAdj.Maghrib, -60, 60, 0),
      Isha: clampInt(rawAdj.Isha, -60, 60, 0),
    },
    iqamaMinutes: (() => {
      const rawIq = isRecord(rawSettings.iqamaMinutes) ? rawSettings.iqamaMinutes : {};
      return {
        Fajr: clampInt(rawIq.Fajr, 0, 60, DEFAULT_IQAMA_MINUTES.Fajr),
        Dhuhr: clampInt(rawIq.Dhuhr, 0, 60, DEFAULT_IQAMA_MINUTES.Dhuhr),
        Asr: clampInt(rawIq.Asr, 0, 60, DEFAULT_IQAMA_MINUTES.Asr),
        Maghrib: clampInt(rawIq.Maghrib, 0, 60, DEFAULT_IQAMA_MINUTES.Maghrib),
        Isha: clampInt(rawIq.Isha, 0, 60, DEFAULT_IQAMA_MINUTES.Isha),
      };
    })(),
    notifications: {
      enabled: Boolean(rawNotif.enabled),
      preAdhanMinutes: validPreMin,
      sound: VALID_SOUNDS.includes(rawNotif.sound as AdhanSoundId) ? (rawNotif.sound as AdhanSoundId) : 'default',
      perPrayer: {
        Fajr: rawPerPrayer.Fajr !== false,
        Dhuhr: rawPerPrayer.Dhuhr !== false,
        Asr: rawPerPrayer.Asr !== false,
        Maghrib: rawPerPrayer.Maghrib !== false,
        Isha: rawPerPrayer.Isha !== false,
      },
    },
  };

  // Adhkar counts by day (keep last 45 days to stay compact)
  const adhkarCountsByDay: Record<string, Record<string, number>> = {};
  if (isRecord(input.adhkarCountsByDay)) {
    const days = Object.keys(input.adhkarCountsByDay)
      .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort()
      .slice(-45);
    for (const day of days) {
      const entry = input.adhkarCountsByDay[day];
      if (!isRecord(entry)) continue;
      const clean: Record<string, number> = {};
      for (const [k, v] of Object.entries(entry)) {
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          clean[k] = Math.floor(v);
        }
      }
      adhkarCountsByDay[day] = clean;
    }
  }

  // Custom Adhkar
  const customAdhkar: DhikrItem[] = Array.isArray(input.customAdhkar)
    ? input.customAdhkar
        .filter((item): item is DhikrItem => isRecord(item) && typeof item.id === 'string' && typeof item.text === 'string' && item.text.trim().length > 0)
        .slice(0, 100)
        .map(item => ({
          id: item.id,
          category: 'custom',
          text: item.text.trim().slice(0, 500),
          count: clampInt(item.count, 1, 1000, 1),
          source: typeof item.source === 'string' ? item.source.slice(0, 120) : undefined,
          benefit: typeof item.benefit === 'string' ? item.benefit.slice(0, 240) : undefined,
          isCustom: true,
        }))
    : [];

  // Voice recordings metadata (actual audio blob stays local in IndexedDB / Filesystem)
  const voiceRecordings: VoiceRecordingMeta[] = Array.isArray(input.voiceRecordings)
    ? input.voiceRecordings
        .filter((item): item is VoiceRecordingMeta => isRecord(item) && typeof item.id === 'string' && typeof item.dhikrId === 'string')
        .slice(0, 60)
        .map(item => ({
          id: item.id,
          dhikrId: item.dhikrId,
          label: typeof item.label === 'string' ? item.label.slice(0, 100) : 'تسجيل صوتي',
          createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
          durationSec: clampInt(item.durationSec, 0, 600, 0),
          mimeType: typeof item.mimeType === 'string' ? item.mimeType : 'audio/webm',
        }))
    : [];

  // Quran state
  const rawQuran = isRecord(input.quran) ? input.quran : {};
  const bookmarks: QuranBookmark[] = Array.isArray(rawQuran.bookmarks)
    ? rawQuran.bookmarks
        .filter((b): b is QuranBookmark => isRecord(b) && typeof b.id === 'string' && typeof b.surahNumber === 'number')
        .slice(0, 300)
        .map(b => ({
          id: b.id,
          surahNumber: clampInt(b.surahNumber, 1, 114, 1),
          surahName: typeof b.surahName === 'string' ? b.surahName : '',
          ayahNumber: clampInt(b.ayahNumber, 1, 286, 1),
          page: typeof b.page === 'number' ? clampInt(b.page, 1, 604, 1) : undefined,
          note: typeof b.note === 'string' ? b.note.slice(0, 300) : undefined,
          createdAt: typeof b.createdAt === 'string' ? b.createdAt : new Date().toISOString(),
        }))
    : [];

  const memorization: MemorizationItem[] = Array.isArray(rawQuran.memorization)
    ? rawQuran.memorization
        .filter((m): m is MemorizationItem => isRecord(m) && typeof m.id === 'string' && typeof m.surahNumber === 'number')
        .slice(0, 300)
        .map(m => ({
          id: m.id,
          surahNumber: clampInt(m.surahNumber, 1, 114, 1),
          surahName: typeof m.surahName === 'string' ? m.surahName : '',
          fromAyah: clampInt(m.fromAyah, 1, 286, 1),
          toAyah: clampInt(m.toAyah, 1, 286, 1),
          status: m.status === 'reviewing' || m.status === 'mastered' ? m.status : 'memorizing',
          lastReviewedAt: typeof m.lastReviewedAt === 'string' ? m.lastReviewedAt : undefined,
          reviewCount: clampInt(m.reviewCount, 0, 10000, 0),
          createdAt: typeof m.createdAt === 'string' ? m.createdAt : new Date().toISOString(),
        }))
    : [];

  const memorizationDailyLog: Record<string, number> = {};
  if (isRecord(rawQuran.memorizationDailyLog)) {
    for (const [day, count] of Object.entries(rawQuran.memorizationDailyLog)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && typeof count === 'number' && Number.isFinite(count) && count >= 0) {
        memorizationDailyLog[day] = Math.floor(count);
      }
    }
  }

  let khatma: KhatmaPlan | null = null;
  if (isRecord(rawQuran.khatma) && typeof rawQuran.khatma.id === 'string') {
    const rawDaily = isRecord(rawQuran.khatma.dailyLog) ? rawQuran.khatma.dailyLog : {};
    const dailyLog: Record<string, number> = {};
    for (const [day, pages] of Object.entries(rawDaily)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && typeof pages === 'number' && pages >= 0) {
        dailyLog[day] = Math.floor(pages);
      }
    }
    khatma = {
      id: rawQuran.khatma.id,
      title: typeof rawQuran.khatma.title === 'string' ? rawQuran.khatma.title.slice(0, 100) : 'ختمتي الشخصية',
      startDate: typeof rawQuran.khatma.startDate === 'string' ? rawQuran.khatma.startDate : new Date().toISOString().slice(0, 10),
      targetDays: clampInt(rawQuran.khatma.targetDays, 3, 365, 30),
      completedPages: clampInt(rawQuran.khatma.completedPages, 0, 604, 0),
      totalPages: 604,
      dailyLog,
      updatedAt: typeof rawQuran.khatma.updatedAt === 'string' ? rawQuran.khatma.updatedAt : new Date().toISOString(),
    };
  }

  // Tafsir notes
  const tafsirNotes: TafsirNote[] = Array.isArray(input.tafsirNotes)
    ? input.tafsirNotes
        .filter((n): n is TafsirNote => isRecord(n) && typeof n.id === 'string' && typeof n.note === 'string')
        .slice(0, 500)
        .map(n => ({
          id: n.id,
          surahNumber: clampInt(n.surahNumber, 1, 114, 1),
          ayahNumber: clampInt(n.ayahNumber, 1, 286, 1),
          tafsirId: clampInt(n.tafsirId, 1, 999, 16),
          note: n.note.trim().slice(0, 2000),
          updatedAt: typeof n.updatedAt === 'string' ? n.updatedAt : new Date().toISOString(),
        }))
    : [];

  // Audio prefs
  const rawAudio = isRecord(input.audio) ? input.audio : {};
  const audio = {
    selectedReciterId: typeof rawAudio.selectedReciterId === 'number' ? rawAudio.selectedReciterId : null,
    selectedMoshafId: typeof rawAudio.selectedMoshafId === 'number' ? rawAudio.selectedMoshafId : null,
    playbackRate:
      typeof rawAudio.playbackRate === 'number' && rawAudio.playbackRate >= 0.5 && rawAudio.playbackRate <= 2
        ? rawAudio.playbackRate
        : 1,
    favoriteReciterIds: Array.isArray(rawAudio.favoriteReciterIds)
      ? [...new Set(rawAudio.favoriteReciterIds.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)))]
      : [],
    favoriteRadioIds: Array.isArray(rawAudio.favoriteRadioIds)
      ? [...new Set(rawAudio.favoriteRadioIds.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)))]
      : [],
    lastPlayedSurah: typeof rawAudio.lastPlayedSurah === 'number' ? clampInt(rawAudio.lastPlayedSurah, 1, 114, 1) : null,
  };

  // Worship logs
  const worshipLogs: Record<string, WorshipDayLog> = {};
  if (isRecord(input.worshipLogs)) {
    for (const [day, rawLog] of Object.entries(input.worshipLogs)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isRecord(rawLog)) continue;
      worshipLogs[day] = {
        sunanRawatib: clampInt(rawLog.sunanRawatib, 0, 12, 0),
        duha: Boolean(rawLog.duha),
        witr: Boolean(rawLog.witr),
        qiyam: Boolean(rawLog.qiyam),
        fasting: Boolean(rawLog.fasting),
        quranPages: clampInt(rawLog.quranPages, 0, 604, 0),
        adhkarMorning: Boolean(rawLog.adhkarMorning),
        adhkarEvening: Boolean(rawLog.adhkarEvening),
        notes: typeof rawLog.notes === 'string' ? rawLog.notes.slice(0, 300) : undefined,
      };
    }
  }

  // Prayer completion modes by day (jamaah | ontime | qadaa)
  const prayerStatusesByDay: Record<string, Partial<Record<PrayerKey, PrayerCompletionMode>>> = {};
  if (isRecord(input.prayerStatusesByDay)) {
    const validModes: readonly PrayerCompletionMode[] = ['jamaah', 'ontime', 'qadaa'];
    const validKeys: readonly PrayerKey[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
    for (const [day, rawDay] of Object.entries(input.prayerStatusesByDay)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isRecord(rawDay)) continue;
      const cleanDay: Partial<Record<PrayerKey, PrayerCompletionMode>> = {};
      for (const key of validKeys) {
        if (validModes.includes(rawDay[key] as PrayerCompletionMode)) {
          cleanDay[key] = rawDay[key] as PrayerCompletionMode;
        }
      }
      if (Object.keys(cleanDay).length > 0) prayerStatusesByDay[day] = cleanDay;
    }
  }

  // Qadaa missed-prayers tracker
  const rawQadaa = isRecord(input.qadaa) ? input.qadaa : {};
  const rawRem = isRecord(rawQadaa.remaining) ? rawQadaa.remaining : {};
  const qadaa: QadaaTrackerData = {
    remaining: {
      Fajr: clampInt(rawRem.Fajr, 0, 50000, 0),
      Dhuhr: clampInt(rawRem.Dhuhr, 0, 50000, 0),
      Asr: clampInt(rawRem.Asr, 0, 50000, 0),
      Maghrib: clampInt(rawRem.Maghrib, 0, 50000, 0),
      Isha: clampInt(rawRem.Isha, 0, 50000, 0),
    },
    completedTotal: clampInt(rawQadaa.completedTotal, 0, 250000, 0),
    dailyGoal: clampInt(rawQadaa.dailyGoal, 1, 50, 5),
    updatedAt:
      typeof rawQadaa.updatedAt === 'string' && !Number.isNaN(Date.parse(rawQadaa.updatedAt))
        ? rawQadaa.updatedAt
        : defaults.qadaa.updatedAt,
  };

  // Friday Sunnah checklist by day
  const fridaySunnahByDay: Record<string, string[]> = {};
  if (isRecord(input.fridaySunnahByDay)) {
    const days = Object.keys(input.fridaySunnahByDay)
      .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort()
      .slice(-24);
    for (const day of days) {
      const arr = input.fridaySunnahByDay[day];
      if (Array.isArray(arr)) {
        fridaySunnahByDay[day] = [...new Set(arr.filter((v): v is string => typeof v === 'string').slice(0, 20))];
      }
    }
  }

  return {
    version: 1,
    updatedAt,
    settings,
    adhkarCountsByDay,
    customAdhkar,
    voiceRecordings,
    quran: {
      lastSurah: clampInt(rawQuran.lastSurah, 1, 114, 1),
      lastAyah: clampInt(rawQuran.lastAyah, 1, 286, 1),
      lastPage: clampInt(rawQuran.lastPage, 1, 604, 1),
      theme: VALID_THEMES.includes(rawQuran.theme as MushafThemeId) ? (rawQuran.theme as MushafThemeId) : 'madinah',
      nightMode: Boolean(rawQuran.nightMode),
      fontSize: clampInt(rawQuran.fontSize, 18, 42, 26),
      scrollMode: VALID_SCROLLS.includes(rawQuran.scrollMode as MushafScrollMode) ? (rawQuran.scrollMode as MushafScrollMode) : 'vertical',
      twoPageSpread: Boolean(rawQuran.twoPageSpread),
      bookmarks,
      memorization,
      memorizationDailyLog,
      khatma,
    },
    tafsirNotes,
    audio,
    worshipLogs,
    prayerStatusesByDay,
    qadaa,
    fridaySunnahByDay,
  };
}

export function readPrayerSuiteData(): PrayerSuiteData {
  try {
    const raw = localStorage.getItem(PRAYER_SUITE_KEY);
    if (!raw) return createDefaultPrayerSuiteData();
    return normalizePrayerSuiteData(JSON.parse(raw));
  } catch {
    return createDefaultPrayerSuiteData();
  }
}

export function savePrayerSuiteData(data: PrayerSuiteData): PrayerSuiteData {
  const stamped: PrayerSuiteData = {
    ...data,
    version: 1,
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(PRAYER_SUITE_KEY, JSON.stringify(stamped));
    window.dispatchEvent(new Event('aamaly-workspace-updated'));
  } catch {
    // Keep app usable even if storage quota is temporarily full.
  }
  return stamped;
}

export function mergePrayerSuiteData(localRaw: unknown, cloudRaw: unknown): PrayerSuiteData {
  const local = normalizePrayerSuiteData(localRaw);
  const cloud = normalizePrayerSuiteData(cloudRaw);
  const localTime = Date.parse(local.updatedAt) || 0;
  const cloudTime = Date.parse(cloud.updatedAt) || 0;
  const primary = localTime >= cloudTime ? local : cloud;
  const secondary = localTime >= cloudTime ? cloud : local;

  const mergeById = <T extends { id: string }>(a: T[], b: T[]): T[] => {
    const map = new Map<string, T>();
    for (const item of b) map.set(item.id, item);
    for (const item of a) map.set(item.id, item);
    return [...map.values()];
  };

  return {
    ...primary,
    updatedAt: new Date(Math.max(localTime, cloudTime)).toISOString(),
    adhkarCountsByDay: { ...secondary.adhkarCountsByDay, ...primary.adhkarCountsByDay },
    customAdhkar: mergeById(primary.customAdhkar, secondary.customAdhkar),
    voiceRecordings: mergeById(primary.voiceRecordings, secondary.voiceRecordings),
    tafsirNotes: mergeById(primary.tafsirNotes, secondary.tafsirNotes),
    worshipLogs: { ...secondary.worshipLogs, ...primary.worshipLogs },
    prayerStatusesByDay: { ...secondary.prayerStatusesByDay, ...primary.prayerStatusesByDay },
    qadaa:
      (Date.parse(primary.qadaa.updatedAt) || 0) >= (Date.parse(secondary.qadaa.updatedAt) || 0)
        ? primary.qadaa
        : secondary.qadaa,
    fridaySunnahByDay: { ...secondary.fridaySunnahByDay, ...primary.fridaySunnahByDay },
    quran: {
      ...primary.quran,
      bookmarks: mergeById(primary.quran.bookmarks, secondary.quran.bookmarks),
      memorization: mergeById(primary.quran.memorization, secondary.quran.memorization),
      memorizationDailyLog: {
        ...secondary.quran.memorizationDailyLog,
        ...primary.quran.memorizationDailyLog,
      },
    },
    audio: {
      ...primary.audio,
      favoriteReciterIds: [...new Set([...primary.audio.favoriteReciterIds, ...secondary.audio.favoriteReciterIds])],
      favoriteRadioIds: [...new Set([...primary.audio.favoriteRadioIds, ...secondary.audio.favoriteRadioIds])],
    },
  };
}
