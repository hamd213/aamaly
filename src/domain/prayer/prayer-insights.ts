import type {
  DayPrayerSchedule,
  IqamaMinutesMap,
  PrayerCompletionMode,
  PrayerKey,
  QadaaTrackerData,
} from './types';
import { applyMinuteOffset, atTime, formatDateKey } from './prayer-times-service';

export const FARDH_PRAYER_KEYS: PrayerKey[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

export const DEFAULT_IQAMA_MINUTES: IqamaMinutesMap = {
  Fajr: 20,
  Dhuhr: 15,
  Asr: 15,
  Maghrib: 10,
  Isha: 15,
};

export type SkyPhase = 'fajr' | 'sunrise' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export type ActiveIqamaWindow = {
  key: PrayerKey;
  ar: string;
  adhanTime: string;
  iqamaTime: string;
  iqamaTarget: Date;
  remainingSec: number;
  progressPercent: number;
};

export type SacredDayWindows = {
  duhaStart: string;
  duhaEnd: string;
  prohibitedMorningStart: string;
  prohibitedMorningEnd: string;
  prohibitedZenithStart: string;
  prohibitedZenithEnd: string;
  prohibitedAfternoonStart: string;
  prohibitedAfternoonEnd: string;
  midnight: string;
  lastThird: string;
  activeSpecialWindow: {
    id: 'duha' | 'last_third' | 'friday_hour' | 'prohibited_morning' | 'prohibited_zenith' | 'prohibited_afternoon';
    titleAr: string;
    detailAr: string;
    tone: 'blessed' | 'caution';
  } | null;
};

export type HijriParts = {
  year: number;
  month: number; // 1..12
  day: number; // 1..30
  monthNameAr: string;
};

export type UpcomingIslamicEvent = {
  id: string;
  titleAr: string;
  subtitleAr: string;
  dateKey: string;
  gregorianShort: string;
  daysUntil: number;
  category: 'major' | 'white_days' | 'sunnah';
};

export type DailyAyahReflection = {
  surahNumber: number;
  surahName: string;
  ayahNumber: number;
  text: string;
  reflectionAr: string;
};

export type FridaySunnahItem = {
  id: string;
  labelAr: string;
  hintAr: string;
  actionType?: 'kahf' | 'tasbih';
};

export const FRIDAY_SUNNAH_ITEMS: FridaySunnahItem[] = [
  { id: 'ghusl', labelAr: 'الاغتسال والتطيب ولبس أحسن الثياب', hintAr: 'سنة مؤكدة ليوم الجمعة' },
  { id: 'kahf', labelAr: 'قراءة سورة الكهف', hintAr: 'نورٌ ما بين الجمعتين', actionType: 'kahf' },
  { id: 'salawat', labelAr: 'الإكثار من الصلاة على النبي ﷺ', hintAr: 'تُعرض صلاتنا عليه يوم الجمعة', actionType: 'tasbih' },
  { id: 'early', labelAr: 'التبكير إلى المسجد والإنصات للخطبة', hintAr: 'أجر عظيم للمبكرين' },
  { id: 'dua_hour', labelAr: 'تحرّي ساعة الإجابة آخر العصر', hintAr: 'قبل غروب الشمس بدعاء خالص' },
];

export const DAILY_AYAH_REFLECTIONS: DailyAyahReflection[] = [
  {
    surahNumber: 2,
    surahName: 'سورة البقرة',
    ayahNumber: 152,
    text: 'فَاذْكُرُونِي أَذْكُرْكُمْ وَاشْكُرُوا لِي وَلَا تَكْفُرُونِ',
    reflectionAr: 'الذكر الصادق يفتح باب الطمأنينة والبركة في اليوم كله.',
  },
  {
    surahNumber: 13,
    surahName: 'سورة الرعد',
    ayahNumber: 28,
    text: 'أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ',
    reflectionAr: 'لحظات السكون بعد كل صلاة تعيد للقلب توازنه وصفاءه.',
  },
  {
    surahNumber: 29,
    surahName: 'سورة العنكبوت',
    ayahNumber: 45,
    text: 'إِنَّ الصَّلَاةَ تَنْهَىٰ عَنِ الْفَحْشَاءِ وَالْمُنكَرِ ۗ وَلَذِكْرُ اللَّهِ أَكْبَرُ',
    reflectionAr: 'الصلاة في وقتها بوصلة اليوم وميزان استقامته.',
  },
  {
    surahNumber: 2,
    surahName: 'سورة البقرة',
    ayahNumber: 286,
    text: 'لَا يُكَلِّفُ اللَّهُ نَفْسًا إِلَّا وُسْعَهَا',
    reflectionAr: 'رحمة الله أوسع من همومك؛ ابدأ بخطوة يسيرة وثابتة.',
  },
  {
    surahNumber: 94,
    surahName: 'سورة الشرح',
    ayahNumber: 5,
    text: 'فَإِنَّ مَعَ الْعُسْرِ يُسْرًا ۝ إِنَّ مَعَ الْعُسْرِ يُسْرًا',
    reflectionAr: 'مع كل ضيق مخرجٌ قريب، وحسن الظن بالله يبدّل القلق سكينة.',
  },
  {
    surahNumber: 3,
    surahName: 'سورة آل عمران',
    ayahNumber: 173,
    text: 'حَسْبُنَا اللَّهُ وَنِعْمَ الْوَكِيلُ',
    reflectionAr: 'التوكل الصادق يريح النفس ويثمّر التوفيق مع الأخذ بالأسباب.',
  },
  {
    surahNumber: 2,
    surahName: 'سورة البقرة',
    ayahNumber: 186,
    text: 'وَإِذَا سَأَلَكَ عِبَادِي عَنِّي فَإِنِّي قَرِيبٌ ۖ أُجِيبُ دَعْوَةَ الدَّاعِ إِذَا دَعَانِ',
    reflectionAr: 'باب الدعاء مفتوح بلا واسطة؛ ادعُ الله بيقين في السجود وبين الأذان والإقامة.',
  },
  {
    surahNumber: 65,
    surahName: 'سورة الطلاق',
    ayahNumber: 3,
    text: 'وَمَن يَتَوَكَّلْ عَلَى اللَّهِ فَهُوَ حَسْبُهُ',
    reflectionAr: 'من استعان بالله كفاه ويسّر له أمره من حيث لا يحتسب.',
  },
  {
    surahNumber: 39,
    surahName: 'سورة الزمر',
    ayahNumber: 53,
    text: 'لَا تَقْنَطُوا مِن رَّحْمَةِ اللَّهِ ۚ إِنَّ اللَّهَ يَغْفِرُ الذُّنُوبَ جَمِيعًا',
    reflectionAr: 'كل يوم فرصة جديدة للعودة والصفاء والاستغفار.',
  },
  {
    surahNumber: 14,
    surahName: 'سورة إبراهيم',
    ayahNumber: 7,
    text: 'لَئِن شَكَرْتُمْ لَأَزِيدَنَّكُمْ',
    reflectionAr: 'تأمّل نعمة واحدة اليوم واشكر الله عليها بلسانك وعملك.',
  },
  {
    surahNumber: 20,
    surahName: 'سورة طه',
    ayahNumber: 14,
    text: 'وَأَقِمِ الصَّلَاةَ لِذِكْرِي',
    reflectionAr: 'حضور القلب في الصلاة هو روحها وغايتها.',
  },
  {
    surahNumber: 55,
    surahName: 'سورة الرحمن',
    ayahNumber: 60,
    text: 'هَلْ جَزَاءُ الْإِحْسَانِ إِلَّا الْإِحْسَانُ',
    reflectionAr: 'إتقان العبادة والمعاملة يورث بركة ظاهرة في النفس والبيت.',
  },
];

export function getDailyAyahReflection(date: Date): DailyAyahReflection {
  const start = new Date(date.getFullYear(), 0, 0);
  const diffDays = Math.floor((date.getTime() - start.getTime()) / 86_400_000);
  const idx = ((diffDays % DAILY_AYAH_REFLECTIONS.length) + DAILY_AYAH_REFLECTIONS.length) % DAILY_AYAH_REFLECTIONS.length;
  return DAILY_AYAH_REFLECTIONS[idx];
}

export function getIqamaTime(adhanHHMM: string, key: PrayerKey, iqamaMap?: Partial<IqamaMinutesMap>): string {
  const offset = iqamaMap?.[key] ?? DEFAULT_IQAMA_MINUTES[key];
  return applyMinuteOffset(adhanHHMM, offset);
}

/**
 * Checks if `now` is currently between a prayer's Adhan and its Iqama time.
 */
export function resolveActiveIqamaWindow(
  today: DayPrayerSchedule | null,
  now: Date,
  iqamaMap?: Partial<IqamaMinutesMap>,
): ActiveIqamaWindow | null {
  if (!today) return null;
  const nowMs = now.getTime();
  for (const entry of today.entries) {
    if (!entry.isFardh) continue;
    const key = entry.key as PrayerKey;
    const offsetMin = iqamaMap?.[key] ?? DEFAULT_IQAMA_MINUTES[key];
    if (offsetMin <= 0) continue;
    const adhanAt = atTime(now, entry.time);
    const iqamaAt = new Date(adhanAt.getTime() + offsetMin * 60_000);
    if (nowMs >= adhanAt.getTime() && nowMs < iqamaAt.getTime()) {
      const remainingSec = Math.max(0, Math.ceil((iqamaAt.getTime() - nowMs) / 1000));
      const totalSec = offsetMin * 60;
      const elapsedSec = totalSec - remainingSec;
      return {
        key,
        ar: entry.ar,
        adhanTime: entry.time,
        iqamaTime: applyMinuteOffset(entry.time, offsetMin),
        iqamaTarget: iqamaAt,
        remainingSec,
        progressPercent: Math.min(100, Math.max(0, Math.round((elapsedSec / totalSec) * 100))),
      };
    }
  }
  return null;
}

/**
 * Resolves the atmospheric sky phase based on today's prayer boundaries.
 */
export function resolveSkyPhase(today: DayPrayerSchedule | null, now: Date): SkyPhase {
  if (!today) return 'dhuhr';
  const map = Object.fromEntries(today.entries.map(e => [e.key, atTime(now, e.time).getTime()]));
  const t = now.getTime();
  if (t < map.Fajr) return 'isha';
  if (t < map.Sunrise) return 'fajr';
  if (t < map.Dhuhr) return 'sunrise';
  if (t < map.Asr) return 'dhuhr';
  if (t < map.Maghrib) return 'asr';
  if (t < map.Isha) return 'maghrib';
  return 'isha';
}

/**
 * Computes day progression (0..100) from Fajr through Isha for the visual solar timeline.
 */
export function computeSolarArcProgress(today: DayPrayerSchedule | null, now: Date): number {
  if (!today) return 0;
  const fajr = today.entries.find(e => e.key === 'Fajr');
  const isha = today.entries.find(e => e.key === 'Isha');
  if (!fajr || !isha) return 0;
  const start = atTime(now, fajr.time).getTime();
  const end = atTime(now, isha.time).getTime();
  if (end <= start) return 0;
  const ratio = (now.getTime() - start) / (end - start);
  return Math.max(0, Math.min(100, Math.round(ratio * 100)));
}

/**
 * Calculates Duha window, prohibited voluntary prayer windows, and night thirds.
 */
export function computeSacredDayWindows(today: DayPrayerSchedule | null, now: Date): SacredDayWindows | null {
  if (!today) return null;
  const byKey = Object.fromEntries(today.entries.map(e => [e.key, e.time]));
  const sunrise = byKey.Sunrise || '06:00';
  const dhuhr = byKey.Dhuhr || '12:00';
  const asr = byKey.Asr || '15:00';
  const maghrib = byKey.Maghrib || '18:00';
  const fajr = byKey.Fajr || '04:30';

  const duhaStart = applyMinuteOffset(sunrise, 15);
  const duhaEnd = applyMinuteOffset(dhuhr, -10);
  const prohibitedMorningStart = sunrise;
  const prohibitedMorningEnd = duhaStart;
  const prohibitedZenithStart = duhaEnd;
  const prohibitedZenithEnd = dhuhr;
  const prohibitedAfternoonStart = asr;
  const prohibitedAfternoonEnd = maghrib;

  const nowMs = now.getTime();
  const inRange = (startHHMM: string, endHHMM: string): boolean => {
    const s = atTime(now, startHHMM).getTime();
    const e = atTime(now, endHHMM).getTime();
    return nowMs >= s && nowMs < e;
  };

  let activeSpecialWindow: SacredDayWindows['activeSpecialWindow'] = null;

  // Check Last Third of Night (may cross midnight: either after lastThird before Fajr, or late evening)
  const lastThirdMs = atTime(now, today.lastThird).getTime();
  const fajrMs = atTime(now, fajr).getTime();
  const isLastThird =
    lastThirdMs < fajrMs
      ? nowMs >= lastThirdMs && nowMs < fajrMs
      : nowMs >= lastThirdMs || nowMs < fajrMs;

  if (isLastThird) {
    activeSpecialWindow = {
      id: 'last_third',
      titleAr: 'وقت الثلث الأخير من الليل',
      detailAr: 'وقت مبارك لقيام الليل والوتر والاستغفار والدعاء.',
      tone: 'blessed',
    };
  } else if (now.getDay() === 5 && inRange(applyMinuteOffset(maghrib, -60), maghrib)) {
    activeSpecialWindow = {
      id: 'friday_hour',
      titleAr: 'ساعة الإجابة يوم الجمعة',
      detailAr: 'الساعة الأخيرة قبل غروب شمس الجمعة — أكثر من الدعاء.',
      tone: 'blessed',
    };
  } else if (inRange(prohibitedMorningStart, prohibitedMorningEnd)) {
    activeSpecialWindow = {
      id: 'prohibited_morning',
      titleAr: 'وقت الشروق (نهي عن النافلة المطلقة)',
      detailAr: `يبدأ وقت صلاة الضحى بعد ارتفاع الشمس عند ${duhaStart}.`,
      tone: 'caution',
    };
  } else if (inRange(prohibitedZenithStart, prohibitedZenithEnd)) {
    activeSpecialWindow = {
      id: 'prohibited_zenith',
      titleAr: 'وقت الاستواء قبل الظهر',
      detailAr: `تتوقف النافلة المطلقة قُبيل أذان الظهر (${dhuhr}).`,
      tone: 'caution',
    };
  } else if (inRange(duhaStart, duhaEnd)) {
    activeSpecialWindow = {
      id: 'duha',
      titleAr: 'وقت صلاة الضحى مفتوح الآن',
      detailAr: `يمتد حتى قبيل الظهر (${duhaEnd}) — ركعتان على الأقل.`,
      tone: 'blessed',
    };
  } else if (inRange(prohibitedAfternoonStart, prohibitedAfternoonEnd)) {
    activeSpecialWindow = {
      id: 'prohibited_afternoon',
      titleAr: 'ما بين العصر والمغرب',
      detailAr: 'وقت أذكار المساء؛ وتُكره فيه النافلة المطلقة غير ذات السبب.',
      tone: 'caution',
    };
  }

  return {
    duhaStart,
    duhaEnd,
    prohibitedMorningStart,
    prohibitedMorningEnd,
    prohibitedZenithStart,
    prohibitedZenithEnd,
    prohibitedAfternoonStart,
    prohibitedAfternoonEnd,
    midnight: today.midnight,
    lastThird: today.lastThird,
    activeSpecialWindow,
  };
}

const HIJRI_MONTHS_AR = [
  'محرم',
  'صفر',
  'ربيع الأول',
  'ربيع الآخر',
  'جمادى الأولى',
  'جمادى الآخرة',
  'رجب',
  'شعبان',
  'رمضان',
  'شوال',
  'ذو القعدة',
  'ذو الحجة',
];

export function getHijriParts(date: Date): HijriParts {
  try {
    const fmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
    });
    const parts = fmt.formatToParts(date);
    const day = Number(parts.find(p => p.type === 'day')?.value || 1);
    const month = Math.max(1, Math.min(12, Number(parts.find(p => p.type === 'month')?.value || 1)));
    const year = Number(parts.find(p => p.type === 'year')?.value || 1447);
    return {
      year,
      month,
      day,
      monthNameAr: HIJRI_MONTHS_AR[month - 1] || 'هجري',
    };
  } catch {
    return { year: 1447, month: 1, day: 1, monthNameAr: 'محرم' };
  }
}

export function getTodayFastingGuidance(date: Date): {
  isWhiteDay: boolean;
  isMonThu: boolean;
  isFriday: boolean;
  badgeAr: string | null;
  detailAr: string | null;
} {
  const hijri = getHijriParts(date);
  const dow = date.getDay();
  const isWhiteDay = hijri.day === 13 || hijri.day === 14 || hijri.day === 15;
  const isMonThu = dow === 1 || dow === 4;
  const isFriday = dow === 5;

  if (hijri.month === 9) {
    return {
      isWhiteDay,
      isMonThu,
      isFriday,
      badgeAr: `رمضان ${hijri.day}`,
      detailAr: 'شهر الصيام والقرآن — تقبّل الله طاعاتكم.',
    };
  }
  if (hijri.month === 12 && hijri.day === 9) {
    return {
      isWhiteDay,
      isMonThu,
      isFriday,
      badgeAr: 'يوم عرفة',
      detailAr: 'صيامه يكفّر السنة الماضية والباقية بإذن الله.',
    };
  }
  if (hijri.month === 1 && (hijri.day === 9 || hijri.day === 10)) {
    return {
      isWhiteDay,
      isMonThu,
      isFriday,
      badgeAr: hijri.day === 10 ? 'يوم عاشوراء' : 'تاسوعاء',
      detailAr: 'يُستحب صيامه اتباعًا لسنة النبي ﷺ.',
    };
  }
  if (isWhiteDay) {
    return {
      isWhiteDay,
      isMonThu,
      isFriday,
      badgeAr: `الأيام البيض (${hijri.day} ${hijri.monthNameAr})`,
      detailAr: 'من أيام الصيام المستحبة في كل شهر هجري (13 و14 و15).',
    };
  }
  if (isMonThu) {
    return {
      isWhiteDay,
      isMonThu,
      isFriday,
      badgeAr: dow === 1 ? 'صيام الإثنين' : 'صيام الخميس',
      detailAr: 'تُعرض فيه الأعمال؛ يُستحب صيامه تطوعًا.',
    };
  }
  if (isFriday) {
    return {
      isWhiteDay,
      isMonThu,
      isFriday,
      badgeAr: 'يوم الجمعة المبارك',
      detailAr: 'لا تنسَ سورة الكهف والإكثار من الصلاة على النبي ﷺ وساعة الإجابة.',
    };
  }
  return { isWhiteDay: false, isMonThu: false, isFriday: false, badgeAr: null, detailAr: null };
}

/**
 * Scans forward up to 360 days using the Umm al-Qura calendar to compute accurate
 * upcoming White Days and major Islamic dates.
 */
export function getUpcomingIslamicEvents(fromDate: Date, maxItems = 5): UpcomingIslamicEvent[] {
  const base = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  const events: UpcomingIslamicEvent[] = [];
  const seen = new Set<string>();

  const targets: Array<{ id: string; month: number; day: number; titleAr: string; subtitleAr: string; category: UpcomingIslamicEvent['category'] }> = [
    { id: 'ramadan', month: 9, day: 1, titleAr: 'غرة شهر رمضان المبارك', subtitleAr: '1 رمضان', category: 'major' },
    { id: 'eid-fitr', month: 10, day: 1, titleAr: 'عيد الفطر المبارك', subtitleAr: '1 شوال', category: 'major' },
    { id: 'arafah', month: 12, day: 9, titleAr: 'يوم عرفة', subtitleAr: '9 ذو الحجة', category: 'major' },
    { id: 'eid-adha', month: 12, day: 10, titleAr: 'عيد الأضحى المبارك', subtitleAr: '10 ذو الحجة', category: 'major' },
    { id: 'hijri-ny', month: 1, day: 1, titleAr: 'رأس السنة الهجرية', subtitleAr: '1 محرم', category: 'major' },
    { id: 'ashura', month: 1, day: 10, titleAr: 'يوم عاشوراء', subtitleAr: '10 محرم', category: 'major' },
  ];

  let foundWhiteDays = false;

  for (let offset = 0; offset <= 360; offset++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
    const h = getHijriParts(d);
    const gregorianShort = d.toLocaleDateString('ar-KW', { day: 'numeric', month: 'short' });
    const dKey = formatDateKey(d);

    if (!foundWhiteDays && h.day === 13 && h.month !== 9) {
      foundWhiteDays = true;
      events.push({
        id: `white-days-${h.year}-${h.month}`,
        titleAr: `الأيام البيض لشهر ${h.monthNameAr}`,
        subtitleAr: `13 – 15 ${h.monthNameAr}`,
        dateKey: dKey,
        gregorianShort,
        daysUntil: offset,
        category: 'white_days',
      });
    }

    for (const target of targets) {
      if (h.month === target.month && h.day === target.day && !seen.has(target.id)) {
        seen.add(target.id);
        events.push({
          id: target.id,
          titleAr: target.titleAr,
          subtitleAr: `${target.subtitleAr} ${h.year}هـ`,
          dateKey: dKey,
          gregorianShort,
          daysUntil: offset,
          category: target.category,
        });
      }
    }

    if (events.length >= maxItems + 2) break;
  }

  return events.sort((a, b) => a.daysUntil - b.daysUntil).slice(0, maxItems);
}

/**
 * Computes consecutive streak of 5/5 completed prayer days (including today if completed,
 * or up through yesterday so the user's ongoing streak isn't prematurely zeroed midday).
 */
export function computePrayerStreak(fardhByDay: Record<string, string[]>, today: Date): {
  currentStreak: number;
  bestStreak: number;
  todayCount: number;
} {
  const todayKey = formatDateKey(today);
  const todayCount = (fardhByDay[todayKey] || []).length;

  let currentStreak = 0;
  const startOffset = todayCount >= 5 ? 0 : 1;
  for (let offset = startOffset; offset < 365; offset++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    const key = formatDateKey(d);
    if ((fardhByDay[key] || []).length >= 5) {
      currentStreak++;
    } else {
      break;
    }
  }

  // Compute best streak across recorded keys
  const fullDays = Object.entries(fardhByDay)
    .filter(([, list]) => Array.isArray(list) && list.length >= 5)
    .map(([k]) => k)
    .sort();

  let bestStreak = currentStreak;
  let running = 0;
  let prevMs: number | null = null;
  for (const key of fullDays) {
    const [y, m, d] = key.split('-').map(Number);
    const ms = Date.UTC(y, m - 1, d);
    if (prevMs !== null && ms - prevMs === 86_400_000) {
      running++;
    } else {
      running = 1;
    }
    if (running > bestStreak) bestStreak = running;
    prevMs = ms;
  }

  return { currentStreak, bestStreak, todayCount };
}

export function summarizeQadaa(qadaa: QadaaTrackerData): {
  totalRemaining: number;
  estimatedDays: number;
  completionPercent: number;
} {
  const totalRemaining = FARDH_PRAYER_KEYS.reduce((sum, k) => sum + Math.max(0, qadaa.remaining[k] || 0), 0);
  const dailyGoal = Math.max(1, qadaa.dailyGoal || 5);
  const estimatedDays = totalRemaining > 0 ? Math.ceil(totalRemaining / dailyGoal) : 0;
  const totalEver = totalRemaining + Math.max(0, qadaa.completedTotal || 0);
  const completionPercent = totalEver > 0 ? Math.round((qadaa.completedTotal / totalEver) * 100) : 100;
  return { totalRemaining, estimatedDays, completionPercent };
}

export function summarizePrayerModesForDays(
  prayerStatusesByDay: Record<string, Partial<Record<PrayerKey, PrayerCompletionMode>>>,
  fardhByDay: Record<string, string[]>,
  dayKeys: string[],
): { jamaah: number; ontime: number; qadaa: number; total: number } {
  let jamaah = 0;
  let ontime = 0;
  let qadaa = 0;
  for (const dk of dayKeys) {
    const done = fardhByDay[dk] || [];
    const modes = prayerStatusesByDay[dk] || {};
    for (const key of done as PrayerKey[]) {
      const mode = modes[key] || 'ontime';
      if (mode === 'jamaah') jamaah++;
      else if (mode === 'qadaa') qadaa++;
      else ontime++;
    }
  }
  return { jamaah, ontime, qadaa, total: jamaah + ontime + qadaa };
}

export function getArabicCardinalDirection(degrees: number): string {
  const norm = ((degrees % 360) + 360) % 360;
  if (norm >= 337.5 || norm < 22.5) return 'الشمال';
  if (norm < 67.5) return 'الشمال الشرقي';
  if (norm < 112.5) return 'الشرق';
  if (norm < 157.5) return 'الجنوب الشرقي';
  if (norm < 202.5) return 'الجنوب';
  if (norm < 247.5) return 'الجنوب الغربي';
  if (norm < 292.5) return 'الغرب';
  return 'الشمال الغربي';
}

export type SequentialTasbihStep = {
  phrase: string;
  target: number;
  index: number;
};

export const POST_PRAYER_TASBIH_SEQUENCE: SequentialTasbihStep[] = [
  { index: 0, phrase: 'سبحان الله', target: 33 },
  { index: 1, phrase: 'الحمد لله', target: 33 },
  { index: 2, phrase: 'الله أكبر', target: 33 },
  { index: 3, phrase: 'لا إله إلا الله وحده لا شريك له، له الملك وله الحمد وهو على كل شيء قدير', target: 1 },
];

export function resolveSequentialTasbihState(countInCycle: number): {
  step: SequentialTasbihStep;
  stepCount: number;
  totalInCycle: number;
  completedRound: boolean;
} {
  const totalInCycle = Math.max(0, countInCycle);
  if (totalInCycle >= 100) {
    return {
      step: POST_PRAYER_TASBIH_SEQUENCE[3],
      stepCount: 1,
      totalInCycle: 100,
      completedRound: true,
    };
  }
  if (totalInCycle < 33) {
    return { step: POST_PRAYER_TASBIH_SEQUENCE[0], stepCount: totalInCycle, totalInCycle, completedRound: false };
  }
  if (totalInCycle < 66) {
    return { step: POST_PRAYER_TASBIH_SEQUENCE[1], stepCount: totalInCycle - 33, totalInCycle, completedRound: false };
  }
  if (totalInCycle < 99) {
    return { step: POST_PRAYER_TASBIH_SEQUENCE[2], stepCount: totalInCycle - 66, totalInCycle, completedRound: false };
  }
  return { step: POST_PRAYER_TASBIH_SEQUENCE[3], stepCount: 0, totalInCycle, completedRound: false };
}
