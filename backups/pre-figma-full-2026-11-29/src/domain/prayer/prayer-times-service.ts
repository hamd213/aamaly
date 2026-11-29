import { CalculationMethod, Coordinates, Madhab, PrayerTimes, Qibla, SunnahTimes } from 'adhan';
import type {
  CalculationMethodId,
  DayPrayerSchedule,
  ExtendedPrayerKey,
  PrayerCityPreset,
  PrayerSettings,
  PrayerTimeEntry,
} from './types';

export const PRAYER_CITY_PRESETS: PrayerCityPreset[] = [
  { id: 'hawally-kw', nameAr: 'حولي', countryAr: 'الكويت', latitude: 29.3375, longitude: 48.0286, defaultMethod: 'Kuwait' },
  { id: 'kuwait-city', nameAr: 'مدينة الكويت', countryAr: 'الكويت', latitude: 29.3759, longitude: 47.9774, defaultMethod: 'Kuwait' },
  { id: 'makkah-sa', nameAr: 'مكة المكرمة', countryAr: 'السعودية', latitude: 21.4225, longitude: 39.8262, defaultMethod: 'UmmAlQura' },
  { id: 'madinah-sa', nameAr: 'المدينة المنورة', countryAr: 'السعودية', latitude: 24.4672, longitude: 39.6111, defaultMethod: 'UmmAlQura' },
  { id: 'riyadh-sa', nameAr: 'الرياض', countryAr: 'السعودية', latitude: 24.7136, longitude: 46.6753, defaultMethod: 'UmmAlQura' },
  { id: 'jeddah-sa', nameAr: 'جدة', countryAr: 'السعودية', latitude: 21.4858, longitude: 39.1925, defaultMethod: 'UmmAlQura' },
  { id: 'cairo-eg', nameAr: 'القاهرة', countryAr: 'مصر', latitude: 30.0444, longitude: 31.2357, defaultMethod: 'Egyptian' },
  { id: 'alexandria-eg', nameAr: 'الإسكندرية', countryAr: 'مصر', latitude: 31.2001, longitude: 29.9187, defaultMethod: 'Egyptian' },
  { id: 'dubai-ae', nameAr: 'دبي', countryAr: 'الإمارات', latitude: 25.2048, longitude: 55.2708, defaultMethod: 'Dubai' },
  { id: 'abudhabi-ae', nameAr: 'أبوظبي', countryAr: 'الإمارات', latitude: 24.4539, longitude: 54.3773, defaultMethod: 'Dubai' },
  { id: 'doha-qa', nameAr: 'الدوحة', countryAr: 'قطر', latitude: 25.2854, longitude: 51.531, defaultMethod: 'Qatar' },
  { id: 'manama-bh', nameAr: 'المنامة', countryAr: 'البحرين', latitude: 26.2285, longitude: 50.586, defaultMethod: 'UmmAlQura' },
  { id: 'muscat-om', nameAr: 'مسقط', countryAr: 'عُمان', latitude: 23.588, longitude: 58.3829, defaultMethod: 'UmmAlQura' },
  { id: 'amman-jo', nameAr: 'عمّان', countryAr: 'الأردن', latitude: 31.9454, longitude: 35.9284, defaultMethod: 'MuslimWorldLeague' },
  { id: 'beirut-lb', nameAr: 'بيروت', countryAr: 'لبنان', latitude: 33.8938, longitude: 35.5018, defaultMethod: 'MuslimWorldLeague' },
  { id: 'casablanca-ma', nameAr: 'الدار البيضاء', countryAr: 'المغرب', latitude: 33.5731, longitude: -7.5898, defaultMethod: 'MuslimWorldLeague' },
  { id: 'tunis-tn', nameAr: 'تونس', countryAr: 'تونس', latitude: 36.8065, longitude: 10.1815, defaultMethod: 'MuslimWorldLeague' },
  { id: 'istanbul-tr', nameAr: 'إسطنبول', countryAr: 'تركيا', latitude: 41.0082, longitude: 28.9784, defaultMethod: 'Turkey' },
  { id: 'london-uk', nameAr: 'لندن', countryAr: 'المملكة المتحدة', latitude: 51.5072, longitude: -0.1276, defaultMethod: 'MuslimWorldLeague' },
  { id: 'newyork-us', nameAr: 'نيويورك', countryAr: 'الولايات المتحدة', latitude: 40.7128, longitude: -74.006, defaultMethod: 'NorthAmerica' },
];

export const CALCULATION_METHODS: Array<{ id: CalculationMethodId; labelAr: string; aladhanId: number }> = [
  { id: 'Kuwait', labelAr: 'الكويت', aladhanId: 9 },
  { id: 'UmmAlQura', labelAr: 'أم القرى (مكة المكرمة)', aladhanId: 4 },
  { id: 'Egyptian', labelAr: 'الهيئة المصرية العامة للمساحة', aladhanId: 5 },
  { id: 'MuslimWorldLeague', labelAr: 'رابطة العالم الإسلامي', aladhanId: 3 },
  { id: 'Qatar', labelAr: 'قطر', aladhanId: 10 },
  { id: 'Dubai', labelAr: 'دبي', aladhanId: 16 },
  { id: 'Karachi', labelAr: 'جامعة العلوم الإسلامية بكراتشي', aladhanId: 1 },
  { id: 'NorthAmerica', labelAr: 'الجمعية الإسلامية بأمريكا الشمالية (ISNA)', aladhanId: 2 },
  { id: 'Turkey', labelAr: 'رئاسة الشؤون الدينية التركية', aladhanId: 13 },
  { id: 'Singapore', labelAr: 'سنغافورة', aladhanId: 11 },
];

export const PRAYER_LABELS_AR: Record<ExtendedPrayerKey, string> = {
  Fajr: 'الفجر',
  Sunrise: 'الشروق',
  Dhuhr: 'الظهر',
  Asr: 'العصر',
  Maghrib: 'المغرب',
  Isha: 'العشاء',
};

const MONTH_CACHE_KEY = 'aamaly-prayer-month-cache-v1';

export function formatDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

export function formatHHMM(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function cleanApiTime(value?: string): string {
  if (!value) return '--:--';
  const match = value.match(/(\d{1,2}):(\d{2})/);
  if (!match) return '--:--';
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

export function applyMinuteOffset(hhmm: string, offsetMinutes: number): string {
  if (!/^\d{2}:\d{2}$/.test(hhmm) || !offsetMinutes) return hhmm;
  const [h, m] = hhmm.split(':').map(Number);
  const total = ((h * 60 + m + offsetMinutes) % 1440 + 1440) % 1440;
  const nh = Math.floor(total / 60);
  const nm = total % 60;
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
}

export function atTime(date: Date, hhmm: string): Date {
  const [hours, minutes] = hhmm.split(':').map(Number);
  const result = new Date(date);
  result.setHours(Number.isFinite(hours) ? hours : 0, Number.isFinite(minutes) ? minutes : 0, 0, 0);
  return result;
}

export function formatHijriOffline(date: Date): string {
  try {
    return new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return date.toLocaleDateString('ar-KW', { day: 'numeric', month: 'long', year: 'numeric' });
  }
}

export function formatGregorianAr(date: Date): string {
  return date.toLocaleDateString('ar-KW', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

function getAdhanParams(settings: PrayerSettings) {
  let params;
  switch (settings.method) {
    case 'UmmAlQura':
      params = CalculationMethod.UmmAlQura();
      break;
    case 'Egyptian':
      params = CalculationMethod.Egyptian();
      break;
    case 'MuslimWorldLeague':
      params = CalculationMethod.MuslimWorldLeague();
      break;
    case 'Qatar':
      params = CalculationMethod.Qatar();
      break;
    case 'Dubai':
      params = CalculationMethod.Dubai();
      break;
    case 'Karachi':
      params = CalculationMethod.Karachi();
      break;
    case 'NorthAmerica':
      params = CalculationMethod.NorthAmerica();
      break;
    case 'Turkey':
      params = CalculationMethod.Turkey();
      break;
    case 'Singapore':
      params = CalculationMethod.Singapore();
      break;
    case 'Kuwait':
    default:
      params = CalculationMethod.Kuwait();
      break;
  }
  params.madhab = settings.madhab === 'hanafi' ? Madhab.Hanafi : Madhab.Shafi;
  params.adjustments.fajr = settings.adjustments.Fajr || 0;
  params.adjustments.sunrise = settings.adjustments.Sunrise || 0;
  params.adjustments.dhuhr = settings.adjustments.Dhuhr || 0;
  params.adjustments.asr = settings.adjustments.Asr || 0;
  params.adjustments.maghrib = settings.adjustments.Maghrib || 0;
  params.adjustments.isha = settings.adjustments.Isha || 0;
  return params;
}

/**
 * Pure offline astronomical calculation using `adhan`.
 * Always available even with zero network connectivity.
 */
export function calculateDayScheduleOffline(date: Date, settings: PrayerSettings): DayPrayerSchedule {
  const coords = new Coordinates(settings.latitude, settings.longitude);
  const params = getAdhanParams(settings);
  const pt = new PrayerTimes(coords, date, params);
  const sunnah = new SunnahTimes(pt);

  const entries: PrayerTimeEntry[] = [
    { key: 'Fajr', ar: 'الفجر', time: formatHHMM(pt.fajr), isFardh: true },
    { key: 'Sunrise', ar: 'الشروق', time: formatHHMM(pt.sunrise), isFardh: false },
    { key: 'Dhuhr', ar: 'الظهر', time: formatHHMM(pt.dhuhr), isFardh: true },
    { key: 'Asr', ar: 'العصر', time: formatHHMM(pt.asr), isFardh: true },
    { key: 'Maghrib', ar: 'المغرب', time: formatHHMM(pt.maghrib), isFardh: true },
    { key: 'Isha', ar: 'العشاء', time: formatHHMM(pt.isha), isFardh: true },
  ];

  return {
    dateKey: formatDateKey(date),
    hijriDate: formatHijriOffline(date),
    gregorianLabel: formatGregorianAr(date),
    source: 'offline-adhan',
    entries,
    midnight: formatHHMM(sunnah.middleOfTheNight),
    lastThird: formatHHMM(sunnah.lastThirdOfTheNight),
  };
}

export function calculateMonthScheduleOffline(year: number, month1To12: number, settings: PrayerSettings): DayPrayerSchedule[] {
  const daysInMonth = new Date(year, month1To12, 0).getDate();
  const list: DayPrayerSchedule[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    list.push(calculateDayScheduleOffline(new Date(year, month1To12 - 1, d), settings));
  }
  return list;
}

type MonthCacheEntry = {
  cacheKey: string;
  fetchedAt: string;
  days: DayPrayerSchedule[];
};

function buildMonthCacheKey(year: number, month1To12: number, settings: PrayerSettings): string {
  const lat = settings.latitude.toFixed(2);
  const lon = settings.longitude.toFixed(2);
  const adj = Object.values(settings.adjustments).join(',');
  return `${year}-${month1To12}|${lat},${lon}|${settings.method}|${settings.madhab}|${adj}`;
}

function readMonthCache(cacheKey: string): DayPrayerSchedule[] | null {
  try {
    const raw = localStorage.getItem(MONTH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, MonthCacheEntry>;
    const hit = parsed[cacheKey];
    if (!hit || !Array.isArray(hit.days) || hit.days.length < 28) return null;
    return hit.days;
  } catch {
    return null;
  }
}

function writeMonthCache(cacheKey: string, days: DayPrayerSchedule[]): void {
  try {
    const raw = localStorage.getItem(MONTH_CACHE_KEY);
    const parsed: Record<string, MonthCacheEntry> = raw ? (JSON.parse(raw) as Record<string, MonthCacheEntry>) : {};
    // Keep up to 4 cached months to keep storage lean
    const keys = Object.keys(parsed);
    if (keys.length >= 4 && !parsed[cacheKey]) {
      delete parsed[keys[0]];
    }
    parsed[cacheKey] = { cacheKey, fetchedAt: new Date().toISOString(), days };
    localStorage.setItem(MONTH_CACHE_KEY, JSON.stringify(parsed));
  } catch {
    // Ignore quota errors
  }
}

type AladhanCalendarDay = {
  timings?: Record<string, string>;
  date?: {
    gregorian?: { day?: string; month?: { number?: number }; year?: string };
    hijri?: { day?: string; month?: { ar?: string }; year?: string };
  };
};

/**
 * Loads full month prayer schedule from Aladhan API with local cache,
 * falling back seamlessly to offline `adhan` astronomical calculation if offline.
 */
export async function loadMonthPrayerSchedule(
  year: number,
  month1To12: number,
  settings: PrayerSettings,
  forceRefresh = false,
): Promise<DayPrayerSchedule[]> {
  const cacheKey = buildMonthCacheKey(year, month1To12, settings);
  if (!forceRefresh) {
    const cached = readMonthCache(cacheKey);
    if (cached) return cached;
  }

  const methodMeta = CALCULATION_METHODS.find(m => m.id === settings.method) ?? CALCULATION_METHODS[0];
  const url = new URL(`https://api.aladhan.com/v1/calendar/${year}/${month1To12}`);
  url.searchParams.set('latitude', String(settings.latitude));
  url.searchParams.set('longitude', String(settings.longitude));
  url.searchParams.set('method', String(methodMeta.aladhanId));
  url.searchParams.set('school', settings.madhab === 'hanafi' ? '1' : '0');

  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(url.toString(), { signal: controller.signal });
    if (!res.ok) throw new Error('Aladhan calendar HTTP error');
    const json = (await res.json()) as { data?: AladhanCalendarDay[] };
    if (!Array.isArray(json.data) || json.data.length === 0) throw new Error('Empty calendar payload');

    const days: DayPrayerSchedule[] = json.data.map((row, idx) => {
      const gDay = Number(row.date?.gregorian?.day || idx + 1);
      const d = new Date(year, month1To12 - 1, gDay);
      const t = row.timings || {};
      const entries: PrayerTimeEntry[] = (['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'] as const).map(key => ({
        key,
        ar: PRAYER_LABELS_AR[key],
        time: applyMinuteOffset(cleanApiTime(t[key]), settings.adjustments[key] || 0),
        isFardh: key !== 'Sunrise',
      }));
      const hijri = [row.date?.hijri?.day, row.date?.hijri?.month?.ar, row.date?.hijri?.year].filter(Boolean).join(' ') || formatHijriOffline(d);
      return {
        dateKey: formatDateKey(d),
        hijriDate: hijri,
        gregorianLabel: formatGregorianAr(d),
        source: 'aladhan',
        entries,
        midnight: cleanApiTime(t.Midnight),
        lastThird: cleanApiTime(t.Lastthird),
      };
    });

    writeMonthCache(cacheKey, days);
    return days;
  } catch {
    return calculateMonthScheduleOffline(year, month1To12, settings);
  } finally {
    window.clearTimeout(timeout);
  }
}

export type NextPrayerResolution = {
  entry: PrayerTimeEntry;
  target: Date;
  previousTime: Date;
  isTomorrow: boolean;
  progressPercent: number;
};

/**
 * Resolves the next upcoming Fardh prayer (and accurately computes elapsed %
 * between the previous prayer and the next prayer — fixing the old 5-hour guess).
 */
export function resolveNextPrayer(
  today: DayPrayerSchedule | null,
  tomorrow: DayPrayerSchedule | null,
  now: Date,
): NextPrayerResolution | null {
  if (!today) return null;
  const fardhToday = today.entries.filter(e => e.isFardh);
  for (let i = 0; i < fardhToday.length; i++) {
    const entry = fardhToday[i];
    const target = atTime(now, entry.time);
    if (target.getTime() > now.getTime()) {
      const prevEntry = i > 0 ? fardhToday[i - 1] : null;
      const previousTime = prevEntry
        ? atTime(now, prevEntry.time)
        : new Date(target.getTime() - 6 * 3600 * 1000);
      const span = Math.max(60_000, target.getTime() - previousTime.getTime());
      const elapsed = Math.max(0, Math.min(span, now.getTime() - previousTime.getTime()));
      return {
        entry,
        target,
        previousTime,
        isTomorrow: false,
        progressPercent: Math.round((elapsed / span) * 100),
      };
    }
  }

  if (tomorrow) {
    const fajrTomorrow = tomorrow.entries.find(e => e.key === 'Fajr');
    const ishaToday = fardhToday[fardhToday.length - 1];
    if (fajrTomorrow) {
      const tomorrowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      const target = atTime(tomorrowDate, fajrTomorrow.time);
      const previousTime = ishaToday ? atTime(now, ishaToday.time) : new Date(target.getTime() - 8 * 3600 * 1000);
      const span = Math.max(60_000, target.getTime() - previousTime.getTime());
      const elapsed = Math.max(0, Math.min(span, now.getTime() - previousTime.getTime()));
      return {
        entry: fajrTomorrow,
        target,
        previousTime,
        isTomorrow: true,
        progressPercent: Math.round((elapsed / span) * 100),
      };
    }
  }
  return null;
}

export function formatCountdownParts(target: Date, now: Date): [string, string, string] {
  const total = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return [
    String(hours).padStart(2, '0'),
    String(minutes).padStart(2, '0'),
    String(seconds).padStart(2, '0'),
  ];
}

export function calculateQiblaBearing(latitude: number, longitude: number): number {
  const angle = Qibla(new Coordinates(latitude, longitude));
  return Math.round(((angle % 360) + 360) % 360);
}

/**
 * Great-circle Haversine distance to the Holy Kaaba in kilometers.
 */
export function calculateDistanceToKaabaKm(latitude: number, longitude: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(21.4225 - latitude);
  const dLon = toRad(39.8262 - longitude);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(latitude)) * Math.cos(toRad(21.4225)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}
