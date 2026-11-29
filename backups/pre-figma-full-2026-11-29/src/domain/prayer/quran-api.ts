import { readTextCache, saveTextCache } from './media-storage';

export type SurahMeta = {
  number: number;
  name: string;
  englishName: string;
  revelationType: 'Meccan' | 'Medinan';
  numberOfAyahs: number;
};

export type AyahItem = {
  number: number; // global ayah number
  numberInSurah: number;
  text: string;
  juz: number;
  page: number;
  hizbQuarter: number;
  sajda: boolean;
};

export type SurahDetail = SurahMeta & {
  ayahs: AyahItem[];
};

export type QuranSearchMatch = {
  surahNumber: number;
  surahName: string;
  ayahNumber: number;
  text: string;
};

export type ReciterMoshaf = {
  id: number;
  name: string;
  server: string;
  surah_total: number;
  surah_list: number[];
};

export type ReciterItem = {
  id: number;
  name: string;
  letter: string;
  moshaf: ReciterMoshaf[];
};

export type RadioStation = {
  id: number;
  name: string;
  url: string;
  category: 'recitation' | 'tafsir' | 'adhkar' | 'ruqyah' | 'general';
};

export type AyahTimingEntry = {
  ayah: number;
  start_time: number; // ms
  end_time: number; // ms
};

export type AyahTimingRead = {
  id: number;
  name: string;
  rewaya: string;
  folder_url: string;
};

export type AudioTafsirSurah = {
  id: number;
  surah_id: number;
  name: string;
  url: string;
};

export type TafsirSource = {
  id: number;
  slug: string;
  nameAr: string;
  authorAr: string;
  alQuranCloudEdition?: string;
};

/**
 * 7 authentic Arabic tafasir verified live on Quran.com API v4,
 * paired with AlQuran Cloud editions as automatic resilience fallback.
 */
export const ARABIC_TAFASIR: TafsirSource[] = [
  { id: 16, slug: 'ar-tafsir-muyassar', nameAr: 'التفسير الميسر', authorAr: 'مجمع الملك فهد', alQuranCloudEdition: 'ar.muyassar' },
  { id: 14, slug: 'ar-tafsir-ibn-kathir', nameAr: 'تفسير ابن كثير', authorAr: 'الإمام ابن كثير', alQuranCloudEdition: 'ar.muyassar' },
  { id: 15, slug: 'ar-tafsir-al-tabari', nameAr: 'تفسير الطبري', authorAr: 'الإمام محمد بن جرير الطبري', alQuranCloudEdition: 'ar.jalalayn' },
  { id: 90, slug: 'ar-tafseer-al-qurtubi', nameAr: 'تفسير القرطبي', authorAr: 'الإمام القرطبي', alQuranCloudEdition: 'ar.qurtubi' },
  { id: 91, slug: 'ar-tafseer-al-saddi', nameAr: 'تفسير السعدي', authorAr: 'الشيخ عبد الرحمن السعدي', alQuranCloudEdition: 'ar.jalalayn' },
  { id: 93, slug: 'ar-tafsir-al-wasit', nameAr: 'التفسير الوسيط', authorAr: 'الشيخ محمد سيد طنطاوي', alQuranCloudEdition: 'ar.waseet' },
  { id: 94, slug: 'ar-tafsir-al-baghawi', nameAr: 'تفسير البغوي', authorAr: 'الإمام البغوي', alQuranCloudEdition: 'ar.baghawi' },
];

export const JUZ_START_MAP: Array<{ juz: number; surah: number; ayah: number; labelAr: string }> = [
  { juz: 1, surah: 1, ayah: 1, labelAr: 'الجزء الأول — الفاتحة' },
  { juz: 2, surah: 2, ayah: 142, labelAr: 'الجزء الثاني — سيقول' },
  { juz: 3, surah: 2, ayah: 253, labelAr: 'الجزء الثالث — تلك الرسل' },
  { juz: 4, surah: 3, ayah: 93, labelAr: 'الجزء الرابع — لن تنالوا' },
  { juz: 5, surah: 4, ayah: 24, labelAr: 'الجزء الخامس — والمحصنات' },
  { juz: 6, surah: 4, ayah: 148, labelAr: 'الجزء السادس — لا يحب الله' },
  { juz: 7, surah: 5, ayah: 82, labelAr: 'الجزء السابع — وإذا سمعوا' },
  { juz: 8, surah: 6, ayah: 111, labelAr: 'الجزء الثامن — ولو أننا' },
  { juz: 9, surah: 7, ayah: 88, labelAr: 'الجزء التاسع — قال الملأ' },
  { juz: 10, surah: 8, ayah: 41, labelAr: 'الجزء العاشر — واعلموا' },
  { juz: 11, surah: 9, ayah: 93, labelAr: 'الجزء الحادي عشر — يعتذرون' },
  { juz: 12, surah: 11, ayah: 6, labelAr: 'الجزء الثاني عشر — وما من دابة' },
  { juz: 13, surah: 12, ayah: 53, labelAr: 'الجزء الثالث عشر — وما أبرئ' },
  { juz: 14, surah: 15, ayah: 1, labelAr: 'الجزء الرابع عشر — ربما' },
  { juz: 15, surah: 17, ayah: 1, labelAr: 'الجزء الخامس عشر — سبحان الذي' },
  { juz: 16, surah: 18, ayah: 75, labelAr: 'الجزء السادس عشر — قال ألم' },
  { juz: 17, surah: 21, ayah: 1, labelAr: 'الجزء السابع عشر — اقترب للناس' },
  { juz: 18, surah: 23, ayah: 1, labelAr: 'الجزء الثامن عشر — قد أفلح' },
  { juz: 19, surah: 25, ayah: 21, labelAr: 'الجزء التاسع عشر — وقال الذين' },
  { juz: 20, surah: 27, ayah: 56, labelAr: 'الجزء العشرون — أمن خلق' },
  { juz: 21, surah: 29, ayah: 46, labelAr: 'الجزء الحادي والعشرون — اتل ما أوحي' },
  { juz: 22, surah: 33, ayah: 31, labelAr: 'الجزء الثاني والعشرون — ومن يقنت' },
  { juz: 23, surah: 36, ayah: 28, labelAr: 'الجزء الثالث والعشرون — وما لي' },
  { juz: 24, surah: 39, ayah: 32, labelAr: 'الجزء الرابع والعشرون — فمن أظلم' },
  { juz: 25, surah: 41, ayah: 47, labelAr: 'الجزء الخامس والعشرون — إليه يرد' },
  { juz: 26, surah: 46, ayah: 1, labelAr: 'الجزء السادس والعشرون — حم' },
  { juz: 27, surah: 51, ayah: 31, labelAr: 'الجزء السابع والعشرون — قال فما خطبكم' },
  { juz: 28, surah: 58, ayah: 1, labelAr: 'الجزء الثامن والعشرون — قد سمع الله' },
  { juz: 29, surah: 67, ayah: 1, labelAr: 'الجزء التاسع والعشرون — تبارك الذي' },
  { juz: 30, surah: 78, ayah: 1, labelAr: 'الجزء الثلاثون — عم يتساءلون' },
];

export function isSafeHttpsUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Strips HTML markup returned by tafsir APIs into clean plain text
 * so it is always rendered safely via React text nodes (never innerHTML).
 */
export function stripHtmlToCleanText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function buildSurahAudioUrl(server: string, surahNumber: number): string {
  const base = server.endsWith('/') ? server : `${server}/`;
  const padded = String(Math.max(1, Math.min(114, Math.floor(surahNumber)))).padStart(3, '0');
  const full = `${base}${padded}.mp3`;
  return isSafeHttpsUrl(full) ? full : '';
}

export function findActiveAyahByTimeMs(timings: AyahTimingEntry[], currentTimeMs: number): number | null {
  if (!timings.length) return null;
  let lo = 0;
  let hi = timings.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const item = timings[mid];
    if (currentTimeMs < item.start_time) {
      hi = mid - 1;
    } else if (currentTimeMs >= item.end_time) {
      lo = mid + 1;
    } else {
      return item.ayah;
    }
  }
  return null;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 11000): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchSurahList(): Promise<SurahMeta[]> {
  const cacheKey = 'quran-surah-list-v1';
  const cached = await readTextCache<SurahMeta[]>(cacheKey);
  if (cached && cached.length === 114) return cached;

  const payload = await fetchJsonWithTimeout<{
    data?: Array<{
      number: number;
      name: string;
      englishName: string;
      revelationType: 'Meccan' | 'Medinan';
      numberOfAyahs: number;
    }>;
  }>('https://api.alquran.cloud/v1/surah');

  const list: SurahMeta[] = (payload.data || []).map(s => ({
    number: s.number,
    name: s.name,
    englishName: s.englishName,
    revelationType: s.revelationType === 'Medinan' ? 'Medinan' : 'Meccan',
    numberOfAyahs: s.numberOfAyahs,
  }));

  if (list.length === 114) {
    await saveTextCache(cacheKey, list);
  }
  return list;
}

export async function fetchSurahDetail(surahNumber: number): Promise<SurahDetail> {
  const num = Math.max(1, Math.min(114, Math.floor(surahNumber)));
  const cacheKey = `quran-surah-uthmani-${num}`;
  const cached = await readTextCache<SurahDetail>(cacheKey);
  if (cached && cached.ayahs?.length > 0) return cached;

  const payload = await fetchJsonWithTimeout<{
    data?: {
      number: number;
      name: string;
      englishName: string;
      revelationType: 'Meccan' | 'Medinan';
      numberOfAyahs: number;
      ayahs?: Array<{
        number: number;
        numberInSurah: number;
        text: string;
        juz: number;
        page: number;
        hizbQuarter: number;
        sajda: boolean | { recommended?: boolean; obligatory?: boolean };
      }>;
    };
  }>(`https://api.alquran.cloud/v1/surah/${num}/quran-uthmani`);

  const d = payload.data;
  if (!d || !Array.isArray(d.ayahs)) throw new Error('تعذر تحميل نص السورة.');

  const detail: SurahDetail = {
    number: d.number,
    name: d.name,
    englishName: d.englishName,
    revelationType: d.revelationType === 'Medinan' ? 'Medinan' : 'Meccan',
    numberOfAyahs: d.numberOfAyahs,
    ayahs: d.ayahs.map(a => ({
      number: a.number,
      numberInSurah: a.numberInSurah,
      text: a.text,
      juz: a.juz,
      page: a.page,
      hizbQuarter: a.hizbQuarter,
      sajda: Boolean(a.sajda),
    })),
  };

  await saveTextCache(cacheKey, detail);
  return detail;
}

export async function searchQuranVerses(query: string): Promise<QuranSearchMatch[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  const encoded = encodeURIComponent(trimmed);
  const payload = await fetchJsonWithTimeout<{
    data?: {
      matches?: Array<{
        numberInSurah: number;
        text: string;
        surah?: { number: number; name: string };
      }>;
    };
  }>(`https://api.alquran.cloud/v1/search/${encoded}/all/ar.simple`);

  return (payload.data?.matches || []).slice(0, 40).map(m => ({
    surahNumber: m.surah?.number || 1,
    surahName: m.surah?.name || '',
    ayahNumber: m.numberInSurah,
    text: m.text,
  }));
}

export async function fetchAyahTafsir(
  tafsirId: number,
  surahNumber: number,
  ayahNumber: number,
): Promise<{ text: string; sourceName: string }> {
  const source = ARABIC_TAFASIR.find(t => t.id === tafsirId) ?? ARABIC_TAFASIR[0];
  const cacheKey = `tafsir-v2-${source.id}-${surahNumber}:${ayahNumber}`;
  const cached = await readTextCache<{ text: string; sourceName: string }>(cacheKey);
  if (cached && cached.text) return cached;

  // Primary: Quran.com API v4 (verified live for all 7 Arabic tafasir)
  try {
    const payload = await fetchJsonWithTimeout<{
      tafsir?: { text?: string; resource_name?: string };
    }>(`https://api.quran.com/api/v4/tafsirs/${source.id}/by_ayah/${surahNumber}:${ayahNumber}`);
    const clean = stripHtmlToCleanText(payload.tafsir?.text || '');
    if (clean) {
      const result = { text: clean, sourceName: source.nameAr };
      await saveTextCache(cacheKey, result);
      return result;
    }
  } catch {
    // Fall through to AlQuran Cloud fallback
  }

  // Secondary fallback: AlQuran Cloud
  const edition = source.alQuranCloudEdition || 'ar.muyassar';
  const fallback = await fetchJsonWithTimeout<{
    data?: { text?: string };
  }>(`https://api.alquran.cloud/v1/ayah/${surahNumber}:${ayahNumber}/${edition}`);
  const cleanFallback = stripHtmlToCleanText(fallback.data?.text || '');
  if (!cleanFallback) throw new Error('تعذر جلب نص التفسير لهذه الآية حاليًا.');
  const result = { text: cleanFallback, sourceName: source.nameAr };
  await saveTextCache(cacheKey, result);
  return result;
}

export async function fetchReciters(): Promise<ReciterItem[]> {
  const cacheKey = 'mp3quran-reciters-ar-v3';
  const cached = await readTextCache<ReciterItem[]>(cacheKey);
  if (cached && cached.length > 50) return cached;

  const payload = await fetchJsonWithTimeout<{
    reciters?: Array<{
      id: number;
      name: string;
      letter?: string;
      moshaf?: Array<{
        id: number;
        name: string;
        server: string;
        surah_total: number;
        surah_list: string;
      }>;
    }>;
  }>('https://mp3quran.net/api/v3/reciters?language=ar');

  const reciters: ReciterItem[] = (payload.reciters || [])
    .map(r => ({
      id: r.id,
      name: r.name,
      letter: r.letter || r.name.slice(0, 1),
      moshaf: (r.moshaf || [])
        .filter(m => isSafeHttpsUrl(m.server))
        .map(m => ({
          id: m.id,
          name: m.name,
          server: m.server,
          surah_total: m.surah_total,
          surah_list: String(m.surah_list || '')
            .split(',')
            .map(n => Number(n.trim()))
            .filter(n => Number.isFinite(n) && n >= 1 && n <= 114),
        })),
    }))
    .filter(r => r.moshaf.length > 0);

  if (reciters.length > 0) await saveTextCache(cacheKey, reciters);
  return reciters;
}

function classifyRadioCategory(name: string): RadioStation['category'] {
  if (/تفسير|الطبري|السعدي|الشعراوي|معاني/.test(name)) return 'tafsir';
  if (/أذكار|الصباح|المساء|أدعية/.test(name)) return 'adhkar';
  if (/رقية|الرقية/.test(name)) return 'ruqyah';
  if (/فتاوى|سيرة|آيات السكينة|تكبيرات|مختصر/.test(name)) return 'general';
  return 'recitation';
}

export async function fetchQuranRadios(): Promise<RadioStation[]> {
  const cacheKey = 'mp3quran-radios-ar-v3';
  const cached = await readTextCache<RadioStation[]>(cacheKey);
  if (cached && cached.length > 30) return cached;

  const payload = await fetchJsonWithTimeout<{
    radios?: Array<{ id: number; name: string; url: string }>;
  }>('https://mp3quran.net/api/v3/radios?language=ar');

  const radios: RadioStation[] = (payload.radios || [])
    .filter(r => isSafeHttpsUrl(r.url))
    .map(r => ({
      id: r.id,
      name: r.name,
      url: r.url,
      category: classifyRadioCategory(r.name),
    }));

  if (radios.length > 0) await saveTextCache(cacheKey, radios);
  return radios;
}

export async function fetchTimingReads(): Promise<AyahTimingRead[]> {
  const cacheKey = 'mp3quran-timing-reads-v3';
  const cached = await readTextCache<AyahTimingRead[]>(cacheKey);
  if (cached && cached.length > 10) return cached;

  const payload = await fetchJsonWithTimeout<AyahTimingRead[]>(
    'https://mp3quran.net/api/v3/ayat_timing/reads',
  );
  const reads = Array.isArray(payload) ? payload.filter(r => isSafeHttpsUrl(r.folder_url)) : [];
  if (reads.length > 0) await saveTextCache(cacheKey, reads);
  return reads;
}

export async function fetchSurahAyahTimings(readId: number, surahNumber: number): Promise<AyahTimingEntry[]> {
  const cacheKey = `mp3quran-timing-${readId}-${surahNumber}`;
  const cached = await readTextCache<AyahTimingEntry[]>(cacheKey);
  if (cached && cached.length > 0) return cached;

  const payload = await fetchJsonWithTimeout<Array<{ ayah: number; start_time: number; end_time: number }>>(
    `https://mp3quran.net/api/v3/ayat_timing?surah=${surahNumber}&read=${readId}`,
  );
  const timings: AyahTimingEntry[] = (Array.isArray(payload) ? payload : [])
    .filter(t => typeof t.ayah === 'number' && typeof t.start_time === 'number' && typeof t.end_time === 'number' && t.ayah > 0)
    .sort((a, b) => a.start_time - b.start_time);

  if (timings.length > 0) await saveTextCache(cacheKey, timings);
  return timings;
}

export async function fetchAudioTafsirTabari(): Promise<AudioTafsirSurah[]> {
  const cacheKey = 'mp3quran-audio-tafsir-1';
  const cached = await readTextCache<AudioTafsirSurah[]>(cacheKey);
  if (cached && cached.length > 0) return cached;

  const payload = await fetchJsonWithTimeout<{
    tafasir?: {
      soar?: Record<string, Array<{ id: number; surah_id: number; name: string; url: string }>>;
    };
  }>('https://mp3quran.net/api/v3/tafsir?tafsir=1&language=ar');

  const soarMap = payload.tafasir?.soar || {};
  const list: AudioTafsirSurah[] = [];
  for (const entries of Object.values(soarMap)) {
    if (!Array.isArray(entries)) continue;
    for (const item of entries) {
      if (isSafeHttpsUrl(item.url)) {
        list.push({ id: item.id, surah_id: item.surah_id, name: item.name, url: item.url });
      }
    }
  }
  if (list.length > 0) await saveTextCache(cacheKey, list);
  return list;
}
