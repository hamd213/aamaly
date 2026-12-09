export type PrayerKey = 'Fajr' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha';
export type ExtendedPrayerKey = PrayerKey | 'Sunrise';

export type CalculationMethodId =
  | 'Kuwait'
  | 'UmmAlQura'
  | 'Egyptian'
  | 'MuslimWorldLeague'
  | 'Qatar'
  | 'Dubai'
  | 'Karachi'
  | 'NorthAmerica'
  | 'Turkey'
  | 'Singapore';

export type MadhabId = 'shafi' | 'hanafi';

export type AdhanSoundId = 'default' | 'adhan_makkah' | 'adhan_madinah' | 'silent_visual';

export type PrayerCityPreset = {
  id: string;
  nameAr: string;
  countryAr: string;
  latitude: number;
  longitude: number;
  defaultMethod: CalculationMethodId;
};

export type PrayerNotificationSettings = {
  enabled: boolean;
  preAdhanMinutes: 0 | 5 | 10 | 15 | 30;
  sound: AdhanSoundId;
  perPrayer: Record<PrayerKey, boolean>;
};

export type PrayerCompletionMode = 'jamaah' | 'ontime' | 'qadaa';

export type IqamaMinutesMap = Record<PrayerKey, number>;

export type QadaaTrackerData = {
  remaining: Record<PrayerKey, number>;
  completedTotal: number;
  dailyGoal: number;
  updatedAt: string;
};

export type PrayerSettings = {
  locationMode: 'preset' | 'gps';
  cityId: string;
  cityNameAr: string;
  latitude: number;
  longitude: number;
  method: CalculationMethodId;
  madhab: MadhabId;
  adjustments: Record<ExtendedPrayerKey, number>;
  iqamaMinutes: IqamaMinutesMap;
  notifications: PrayerNotificationSettings;
};

export type PrayerTimeEntry = {
  key: ExtendedPrayerKey;
  ar: string;
  time: string; // HH:mm (24h)
  isFardh: boolean;
};

export type DayPrayerSchedule = {
  dateKey: string; // YYYY-MM-DD
  hijriDate: string;
  gregorianLabel: string;
  source: 'aladhan' | 'offline-adhan';
  entries: PrayerTimeEntry[];
  midnight: string;
  lastThird: string;
};

export type AdhkarCategoryId =
  | 'morning'
  | 'evening'
  | 'after_prayer'
  | 'sleep'
  | 'travel_home'
  | 'duas'
  | 'custom';

export type DhikrItem = {
  id: string;
  category: AdhkarCategoryId;
  text: string;
  count: number;
  source?: string;
  benefit?: string;
  isCustom?: boolean;
};

export type VoiceRecordingMeta = {
  id: string;
  dhikrId: string;
  label: string;
  createdAt: string;
  durationSec: number;
  mimeType: string;
};

export type MushafThemeId = 'madinah' | 'modern' | 'parchment' | 'high_contrast';
export type MushafScrollMode = 'vertical' | 'horizontal';

export type QuranBookmark = {
  id: string;
  surahNumber: number;
  surahName: string;
  ayahNumber: number;
  page?: number;
  note?: string;
  createdAt: string;
};

export type MemorizationItem = {
  id: string;
  surahNumber: number;
  surahName: string;
  fromAyah: number;
  toAyah: number;
  status: 'memorizing' | 'reviewing' | 'mastered';
  lastReviewedAt?: string;
  reviewCount: number;
  createdAt: string;
};

export type KhatmaPlan = {
  id: string;
  title: string;
  startDate: string; // YYYY-MM-DD
  targetDays: number;
  completedPages: number;
  totalPages: number; // 604
  dailyLog: Record<string, number>; // dateKey -> pages read
  updatedAt: string;
};

export type QuranReaderState = {
  lastSurah: number;
  lastAyah: number;
  lastPage: number;
  theme: MushafThemeId;
  nightMode: boolean;
  fontSize: number; // 18..42
  scrollMode: MushafScrollMode;
  twoPageSpread: boolean;
  bookmarks: QuranBookmark[];
  memorization: MemorizationItem[];
  memorizationDailyLog: Record<string, number>; // dateKey -> ayahs memorized/reviewed
  khatma: KhatmaPlan | null;
};

export type TafsirNote = {
  id: string;
  surahNumber: number;
  ayahNumber: number;
  tafsirId: number;
  note: string;
  updatedAt: string;
};

export type AudioPreferences = {
  selectedReciterId: number | null;
  selectedMoshafId: number | null;
  playbackRate: number;
  favoriteReciterIds: number[];
  favoriteRadioIds: number[];
  lastPlayedSurah: number | null;
};

export type WorshipDayLog = {
  sunanRawatib: number; // 0..12
  duha: boolean;
  witr: boolean;
  qiyam: boolean;
  fasting: boolean;
  quranPages: number;
  adhkarMorning: boolean;
  adhkarEvening: boolean;
  notes?: string;
};

export type PrayerSuiteData = {
  version: 1;
  updatedAt: string;
  settings: PrayerSettings;
  adhkarCountsByDay: Record<string, Record<string, number>>; // dateKey -> { dhikrId: remaining }
  customAdhkar: DhikrItem[];
  voiceRecordings: VoiceRecordingMeta[];
  quran: QuranReaderState;
  tafsirNotes: TafsirNote[];
  audio: AudioPreferences;
  worshipLogs: Record<string, WorshipDayLog>; // dateKey -> WorshipDayLog
  prayerStatusesByDay: Record<string, Partial<Record<PrayerKey, PrayerCompletionMode>>>;
  qadaa: QadaaTrackerData;
  fridaySunnahByDay: Record<string, string[]>;
};

export type PrayerSectionTab =
  | 'times'
  | 'mushaf'
  | 'audio'
  | 'tafsir'
  | 'adhkar'
  | 'radios'
  | 'qibla'
  | 'tracker';

export type FamilyPrivacyLevel = 'summary' | 'detailed' | 'private';

export type FamilyPrayerGroup = {
  id: string;
  name: string;
  invite_code: string;
  owner_id: string;
  created_at: string;
};

export type FamilyPrayerMember = {
  group_id: string;
  user_id: string;
  display_name: string;
  role: 'owner' | 'member';
  privacy_level: FamilyPrivacyLevel;
  consent_given: boolean;
  joined_at: string;
};

export type FamilyPrayerCheckin = {
  group_id: string;
  user_id: string;
  day_key: string;
  prayers_done: PrayerKey[];
  completed_count: number;
  updated_at: string;
};

export type FamilyPrayerNudge = {
  id: string;
  group_id: string;
  sender_id: string;
  sender_name: string;
  recipient_id: string | null;
  prayer_key: PrayerKey;
  message: string;
  created_at: string;
};
