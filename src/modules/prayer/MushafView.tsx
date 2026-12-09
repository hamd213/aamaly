import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Bookmark,
  BookOpen,
  Brain,
  CheckCircle2,
  ChevronDown,
  Columns2,
  Contrast,
  Eye,
  EyeOff,
  Headphones,
  List,
  Moon,
  Pause,
  Play,
  Plus,
  Repeat,
  Search,
  Share2,
  SlidersHorizontal,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type {
  KhatmaPlan,
  MemorizationItem,
  MushafThemeId,
  QuranBookmark,
  QuranReaderState,
} from '../../domain/prayer/types';
import {
  fetchSurahDetail,
  fetchSurahList,
  JUZ_START_MAP,
  searchQuranVerses,
  type QuranSearchMatch,
  type SurahDetail,
  type SurahMeta,
} from '../../domain/prayer/quran-api';

const MUSHAF_THEMES: Array<{ id: MushafThemeId; labelAr: string }> = [
  { id: 'madinah', labelAr: 'مصحف المدينة' },
  { id: 'modern', labelAr: 'عصري واضح' },
  { id: 'parchment', labelAr: 'ورق دافئ' },
  { id: 'high_contrast', labelAr: 'تباين عالٍ' },
];

const QUICK_SUNNAH_SURAHS: Array<{ labelAr: string; surah: number; ayah: number }> = [
  { labelAr: 'سورة الملك', surah: 67, ayah: 1 },
  { labelAr: 'سورة الكهف', surah: 18, ayah: 1 },
  { labelAr: 'سورة يس', surah: 36, ayah: 1 },
  { labelAr: 'آية الكرسي', surah: 2, ayah: 255 },
  { labelAr: 'سورة الواقعة', surah: 56, ayah: 1 },
];

const INLINE_RECITERS: Array<{ id: string; nameAr: string }> = [
  { id: 'ar.alafasy', nameAr: 'الشيخ مشاري العفاسي' },
  { id: 'ar.husary', nameAr: 'الشيخ محمود خليل الحصري' },
  { id: 'ar.minshawi', nameAr: 'الشيخ محمد صديق المنشاوي' },
  { id: 'ar.abdulbasitmurattal', nameAr: 'الشيخ عبد الباسط عبد الصمد' },
  { id: 'ar.mahermuaiqly', nameAr: 'الشيخ ماهر المعيقلي' },
  { id: 'ar.saoodshuraym', nameAr: 'الشيخ سعود الشريم' },
];

const ARABIC_INDIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

function toArabicIndic(num: number): string {
  return String(num).replace(/\d/g, d => ARABIC_INDIC_DIGITS[Number(d)] ?? d);
}

/**
 * Strips the leading Basmala from ayah 1 of surahs other than Al-Fatiha (1)
 * and At-Tawbah (9), since we display the calligraphic Basmala above the text.
 */
function cleanAyahText(text: string, surahNumber: number, ayahNumberInSurah: number): string {
  if (surahNumber === 1 || surahNumber === 9 || ayahNumberInSurah !== 1) {
    return text;
  }
  const basmalaVariants = [
    'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ ',
    'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ',
    'بسم الله الرحمن الرحيم ',
  ];
  for (const prefix of basmalaVariants) {
    if (text.startsWith(prefix)) {
      return text.slice(prefix.length).trim();
    }
  }
  return text;
}

function OrnateCorner({ position }: { position: 'tr' | 'tl' | 'br' | 'bl' }) {
  return (
    <svg
      className={`mushaf-corner-ornament is-${position}`}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M4 4H56M4 4V56M10 10H46M10 10V46"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeOpacity="0.65"
      />
      <path
        d="M12 12C22 12 28 18 28 28C18 28 12 22 12 12Z"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="currentColor"
        fillOpacity="0.12"
      />
      <path
        d="M28 12C38 12 45 15 50 20C42 20 35 23 30 28"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
      <path
        d="M12 28C12 38 15 45 20 50C20 42 23 35 28 30"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
      <circle cx="19" cy="19" r="2.2" fill="currentColor" fillOpacity="0.55" />
    </svg>
  );
}

function SurahHeaderCartouche({ surahName }: { surahName: string }) {
  return (
    <div className="mushaf-surah-cartouche" aria-label={surahName}>
      <svg
        className="mushaf-cartouche-wing is-right"
        viewBox="0 0 110 46"
        fill="none"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          d="M6 6H104M6 40H104M12 23C24 10 42 10 54 23C66 36 84 36 98 23"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeOpacity="0.72"
        />
        <path
          d="M12 23C24 36 42 36 54 23C66 10 84 10 98 23"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeOpacity="0.48"
        />
        <circle cx="33" cy="23" r="4.5" stroke="currentColor" strokeWidth="1.2" fill="currentColor" fillOpacity="0.16" />
        <circle cx="76" cy="23" r="4.5" stroke="currentColor" strokeWidth="1.2" fill="currentColor" fillOpacity="0.16" />
        <circle cx="54" cy="23" r="2.2" fill="currentColor" fillOpacity="0.6" />
      </svg>

      <div className="mushaf-cartouche-title-box">
        <strong>{surahName}</strong>
      </div>

      <svg
        className="mushaf-cartouche-wing is-left"
        viewBox="0 0 110 46"
        fill="none"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          d="M6 6H104M6 40H104M12 23C24 10 42 10 54 23C66 36 84 36 98 23"
          stroke="currentColor"
          strokeWidth="1.35"
          strokeOpacity="0.72"
        />
        <path
          d="M12 23C24 36 42 36 54 23C66 10 84 10 98 23"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeOpacity="0.48"
        />
        <circle cx="33" cy="23" r="4.5" stroke="currentColor" strokeWidth="1.2" fill="currentColor" fillOpacity="0.16" />
        <circle cx="76" cy="23" r="4.5" stroke="currentColor" strokeWidth="1.2" fill="currentColor" fillOpacity="0.16" />
        <circle cx="54" cy="23" r="2.2" fill="currentColor" fillOpacity="0.6" />
      </svg>
    </div>
  );
}

function AyahEndRosette({ num }: { num: number }) {
  const indic = toArabicIndic(num);
  return (
    <span className="mushaf-ayah-rosette" aria-label={`آية ${num}`}>
      <svg viewBox="0 0 36 36" className="mushaf-rosette-svg" aria-hidden="true">
        <path
          d="M18 2L22.2 6.8L28.6 6.2L29.2 12.6L34 18L29.2 23.4L28.6 29.8L22.2 29.2L18 34L13.8 29.2L7.4 29.8L6.8 23.4L2 18L6.8 12.6L7.4 6.2L13.8 6.8Z"
          fill="currentColor"
          fillOpacity="0.14"
          stroke="currentColor"
          strokeWidth="1.5"
        />
        <circle cx="18" cy="18" r="10.2" fill="none" stroke="currentColor" strokeWidth="1" strokeOpacity="0.65" />
      </svg>
      <span className="mushaf-rosette-num">{indic}</span>
    </span>
  );
}

export type MushafViewProps = {
  dayKey: string;
  quranState: QuranReaderState;
  onUpdateQuran: (updater: (prev: QuranReaderState) => QuranReaderState) => void;
  onOpenTafsir: (surahNumber: number, ayahNumber: number) => void;
  onOpenAudioSurah: (surahNumber: number) => void;
  onOpenReelForAyah: (surahNumber: number, surahName: string, ayahNumber: number, ayahText: string) => void;
};

export default function MushafView({
  dayKey,
  quranState,
  onUpdateQuran,
  onOpenTafsir,
  onOpenAudioSurah,
  onOpenReelForAyah,
}: MushafViewProps) {
  const [subPanel, setSubPanel] = useState<'reader' | 'index' | 'bookmarks' | 'memorization' | 'khatma'>('reader');
  const [indexMode, setIndexMode] = useState<'surahs' | 'juzs' | 'hizbs'>('surahs');
  const [surahs, setSurahs] = useState<SurahMeta[]>([]);
  const [activeSurah, setActiveSurah] = useState<SurahDetail | null>(null);
  const [loadingSurah, setLoadingSurah] = useState(false);
  const [error, setError] = useState('');
  const [showAppearance, setShowAppearance] = useState(false);
  const [showQuickSearch, setShowQuickSearch] = useState(false);
  const [showReciterMenu, setShowReciterMenu] = useState(false);

  // Hifz memorization mask mode
  const [hifzMaskMode, setHifzMaskMode] = useState(false);
  const [revealedAyahs, setRevealedAyahs] = useState<Set<number>>(() => new Set());

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [verseMatches, setVerseMatches] = useState<QuranSearchMatch[]>([]);
  const [searchingVerses, setSearchingVerses] = useState(false);

  // Selected ayah for contextual actions & audio playback
  const [selectedAyahNum, setSelectedAyahNum] = useState<number>(quranState.lastAyah || 1);

  // Inline Ayah-by-Ayah Recitation Player state
  const [reciterId, setReciterId] = useState<string>(INLINE_RECITERS[0].id);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [repeatAyah, setRepeatAyah] = useState(false);
  const [audioProgressPct, setAudioProgressPct] = useState(0);
  const [audioError, setAudioError] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Auto-scroll state
  const [autoScroll, setAutoScroll] = useState(false);
  const [scrollSpeed, setScrollSpeed] = useState(1);
  const readerBoxRef = useRef<HTMLDivElement | null>(null);

  // Pinch-to-zoom refs
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartFontRef = useRef<number>(quranState.fontSize);

  // Memorization form
  const [memFrom, setMemFrom] = useState(1);
  const [memTo, setMemTo] = useState(5);

  // Khatma form
  const [khatmaTitle, setKhatmaTitle] = useState('ختمة شخصية');
  const [khatmaDays, setKhatmaDays] = useState(30);
  const [pagesReadInput, setPagesReadInput] = useState(20);

  const currentReciter = useMemo(
    () => INLINE_RECITERS.find(r => r.id === reciterId) ?? INLINE_RECITERS[0],
    [reciterId],
  );

  useEffect(() => {
    let cancelled = false;
    fetchSurahList()
      .then(list => {
        if (!cancelled) setSurahs(list);
      })
      .catch(() => {
        if (!cancelled) setError('تعذر تحميل فهرس السور. تحقق من الاتصال بالإنترنت.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoadingSurah(true);
    setError('');
    setRevealedAyahs(new Set());
    fetchSurahDetail(quranState.lastSurah)
      .then(detail => {
        if (!cancelled) {
          setActiveSurah(detail);
          setSelectedAyahNum(prev =>
            prev >= 1 && prev <= detail.numberOfAyahs ? prev : 1,
          );
        }
      })
      .catch(() => {
        if (!cancelled) setError('تعذر تحميل نص السورة حاليًا. تحقق من الاتصال ثم أعد المحاولة.');
      })
      .finally(() => {
        if (!cancelled) setLoadingSurah(false);
      });
    return () => {
      cancelled = true;
    };
  }, [quranState.lastSurah]);

  // Stop inline audio on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  useEffect(() => {
    if (!autoScroll) return;
    const interval = window.setInterval(() => {
      const box = readerBoxRef.current;
      if (!box) return;
      if (quranState.scrollMode === 'horizontal') {
        box.scrollLeft -= scrollSpeed * 1.4;
      } else {
        box.scrollTop += scrollSpeed * 1.2;
      }
    }, 35);
    return () => window.clearInterval(interval);
  }, [autoScroll, scrollSpeed, quranState.scrollMode]);

  const stopInlineAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setIsPlayingAudio(false);
  }, []);

  const openSurahAt = (surahNumber: number, ayahNumber = 1) => {
    stopInlineAudio();
    setAudioProgressPct(0);
    setSelectedAyahNum(ayahNumber);
    setRevealedAyahs(new Set());
    setShowQuickSearch(false);
    onUpdateQuran(prev => ({ ...prev, lastSurah: surahNumber, lastAyah: ayahNumber }));
    setSubPanel('reader');
  };

  const selectedAyahObj = useMemo(
    () => activeSurah?.ayahs.find(a => a.numberInSurah === selectedAyahNum) || activeSurah?.ayahs[0] || null,
    [activeSurah, selectedAyahNum],
  );

  // Play specific ayah using AlQuran Cloud CDN (global ayah number)
  const playAyahAudio = useCallback(
    (ayahNumberInSurah: number, overrideReciterId?: string) => {
      if (!activeSurah) return;
      const target = activeSurah.ayahs.find(a => a.numberInSurah === ayahNumberInSurah);
      if (!target) return;

      const chosenReciter = overrideReciterId ?? reciterId;
      const url = `https://cdn.islamic.network/quran/audio/128/${chosenReciter}/${target.number}.mp3`;

      if (!audioRef.current) {
        audioRef.current = new Audio();
      }
      const audio = audioRef.current;
      setAudioError('');
      setSelectedAyahNum(target.numberInSurah);
      onUpdateQuran(prev => ({
        ...prev,
        lastSurah: activeSurah.number,
        lastAyah: target.numberInSurah,
        lastPage: target.page,
      }));

      audio.src = url;
      audio.currentTime = 0;
      setAudioProgressPct(0);
      setIsPlayingAudio(true);

      audio
        .play()
        .catch(() => {
          setIsPlayingAudio(false);
          setAudioError('تعذر تشغيل التلاوة الآن؛ تحقق من الاتصال بالإنترنت.');
        });
    },
    [activeSurah, onUpdateQuran, reciterId],
  );

  // Wire audio progress & auto-advance listeners
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const handleTimeUpdate = () => {
      if (audio.duration && Number.isFinite(audio.duration)) {
        setAudioProgressPct(Math.min(100, Math.round((audio.currentTime / audio.duration) * 100)));
      }
    };

    const handleEnded = () => {
      if (!activeSurah) {
        setIsPlayingAudio(false);
        return;
      }
      if (repeatAyah) {
        audio.currentTime = 0;
        void audio.play().catch(() => setIsPlayingAudio(false));
        return;
      }
      const nextNum = selectedAyahNum + 1;
      if (nextNum <= activeSurah.numberOfAyahs) {
        playAyahAudio(nextNum);
      } else {
        setIsPlayingAudio(false);
        setAudioProgressPct(100);
      }
    };

    const handleError = () => {
      setIsPlayingAudio(false);
      setAudioError('تعذر تحميل صوت الآية لهذا القارئ.');
    };

    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);
    return () => {
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
    };
  }, [activeSurah, playAyahAudio, repeatAyah, selectedAyahNum]);

  const handleTogglePlay = () => {
    if (!activeSurah) return;
    if (isPlayingAudio) {
      stopInlineAudio();
      return;
    }
    const targetNum = selectedAyahObj?.numberInSurah || 1;
    playAyahAudio(targetNum);
  };

  const handleSearch = async () => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setVerseMatches([]);
      return;
    }
    setSearchingVerses(true);
    try {
      const matches = await searchQuranVerses(q);
      setVerseMatches(matches);
    } catch {
      setVerseMatches([]);
    } finally {
      setSearchingVerses(false);
    }
  };

  const filteredSurahs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return surahs;
    return surahs.filter(
      s => s.name.includes(q) || s.englishName.toLowerCase().includes(q) || String(s.number) === q,
    );
  }, [surahs, searchQuery]);

  const groupedPages = useMemo(() => {
    if (!activeSurah) return [];
    const map = new Map<number, typeof activeSurah.ayahs>();
    for (const a of activeSurah.ayahs) {
      const existing = map.get(a.page) || [];
      existing.push(a);
      map.set(a.page, existing);
    }
    return [...map.entries()].map(([pageNumber, ayahs]) => ({ pageNumber, ayahs }));
  }, [activeSurah]);

  const toggleBookmark = () => {
    if (!activeSurah || !selectedAyahObj) return;
    const exists = quranState.bookmarks.find(
      b => b.surahNumber === activeSurah.number && b.ayahNumber === selectedAyahObj.numberInSurah,
    );
    if (exists) {
      onUpdateQuran(prev => ({
        ...prev,
        bookmarks: prev.bookmarks.filter(b => b.id !== exists.id),
      }));
    } else {
      const bm: QuranBookmark = {
        id: `bm-${activeSurah.number}-${selectedAyahObj.numberInSurah}`,
        surahNumber: activeSurah.number,
        surahName: activeSurah.name,
        ayahNumber: selectedAyahObj.numberInSurah,
        page: selectedAyahObj.page,
        createdAt: new Date().toISOString(),
      };
      onUpdateQuran(prev => ({ ...prev, bookmarks: [bm, ...prev.bookmarks] }));
    }
  };

  const isSelectedBookmarked = Boolean(
    activeSurah &&
      selectedAyahObj &&
      quranState.bookmarks.some(
        b => b.surahNumber === activeSurah.number && b.ayahNumber === selectedAyahObj.numberInSurah,
      ),
  );

  // Pinch-to-Zoom handlers
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
      pinchStartFontRef.current = quranState.fontSize;
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const scale = dist / pinchStartDistRef.current;
      const nextSize = Math.max(18, Math.min(42, Math.round(pinchStartFontRef.current * scale)));
      if (nextSize !== quranState.fontSize) {
        onUpdateQuran(prev => ({ ...prev, fontSize: nextSize }));
      }
    }
  };

  const handleTouchEnd = () => {
    pinchStartDistRef.current = null;
  };

  const memStats = useMemo(() => {
    const todayCount = quranState.memorizationDailyLog[dayKey] || 0;
    const nowDate = new Date();
    let weekCount = 0;
    for (let i = 0; i < 7; i++) {
      const d = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      weekCount += quranState.memorizationDailyLog[key] || 0;
    }
    return { todayCount, weekCount };
  }, [quranState.memorizationDailyLog, dayKey]);

  const addMemorizationTarget = () => {
    if (!activeSurah) return;
    const from = Math.max(1, Math.min(activeSurah.numberOfAyahs, memFrom));
    const to = Math.max(from, Math.min(activeSurah.numberOfAyahs, memTo));
    const item: MemorizationItem = {
      id: `mem-${Date.now()}`,
      surahNumber: activeSurah.number,
      surahName: activeSurah.name,
      fromAyah: from,
      toAyah: to,
      status: 'memorizing',
      reviewCount: 0,
      createdAt: new Date().toISOString(),
    };
    onUpdateQuran(prev => ({ ...prev, memorization: [item, ...prev.memorization] }));
  };

  const markMemorizationReviewed = (item: MemorizationItem) => {
    const ayahCount = Math.max(1, item.toAyah - item.fromAyah + 1);
    onUpdateQuran(prev => ({
      ...prev,
      memorization: prev.memorization.map(m =>
        m.id === item.id
          ? {
              ...m,
              reviewCount: m.reviewCount + 1,
              lastReviewedAt: new Date().toISOString(),
              status: m.reviewCount + 1 >= 3 ? 'mastered' : 'reviewing',
            }
          : m,
      ),
      memorizationDailyLog: {
        ...prev.memorizationDailyLog,
        [dayKey]: (prev.memorizationDailyLog[dayKey] || 0) + ayahCount,
      },
    }));
  };

  const createKhatma = () => {
    const plan: KhatmaPlan = {
      id: `khatma-${Date.now()}`,
      title: khatmaTitle.trim() || 'ختمتي الشخصية',
      startDate: dayKey,
      targetDays: Math.max(3, Math.min(365, khatmaDays || 30)),
      completedPages: 0,
      totalPages: 604,
      dailyLog: {},
      updatedAt: new Date().toISOString(),
    };
    onUpdateQuran(prev => ({ ...prev, khatma: plan }));
  };

  const logKhatmaPages = (pages: number) => {
    if (!quranState.khatma || pages <= 0) return;
    onUpdateQuran(prev => {
      if (!prev.khatma) return prev;
      const completedPages = Math.min(604, prev.khatma.completedPages + pages);
      return {
        ...prev,
        khatma: {
          ...prev.khatma,
          completedPages,
          dailyLog: {
            ...prev.khatma.dailyLog,
            [dayKey]: (prev.khatma.dailyLog[dayKey] || 0) + pages,
          },
          updatedAt: new Date().toISOString(),
        },
      };
    });
  };

  const currentJuz = selectedAyahObj?.juz ?? activeSurah?.ayahs[0]?.juz ?? 1;
  const currentPage = selectedAyahObj?.page ?? activeSurah?.ayahs[0]?.page ?? quranState.lastPage ?? 1;
  const totalAyahsCount = activeSurah?.numberOfAyahs ?? 1;
  const displayProgressPct = isPlayingAudio
    ? audioProgressPct
    : Math.max(4, Math.round(((selectedAyahObj?.numberInSurah ?? 1) / Math.max(1, totalAyahsCount)) * 100));

  return (
    <div className="prayer-stack">
      {/* Unified Segmented Sub-Tab Bar */}
      <div className="mushaf-seg-bar" role="tablist" aria-label="أقسام المصحف">
        <button
          type="button"
          role="tab"
          aria-selected={subPanel === 'reader'}
          className={`mushaf-seg-tab ${subPanel === 'reader' ? 'is-active' : ''}`}
          onClick={() => setSubPanel('reader')}
        >
          <BookOpen size={15} />
          <span>المصحف</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subPanel === 'index'}
          className={`mushaf-seg-tab ${subPanel === 'index' ? 'is-active' : ''}`}
          onClick={() => setSubPanel('index')}
        >
          <List size={15} />
          <span>الفهرس</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subPanel === 'bookmarks'}
          className={`mushaf-seg-tab ${subPanel === 'bookmarks' ? 'is-active' : ''}`}
          onClick={() => setSubPanel('bookmarks')}
        >
          <Bookmark size={15} />
          <span>العلامات ({quranState.bookmarks.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subPanel === 'memorization'}
          className={`mushaf-seg-tab ${subPanel === 'memorization' ? 'is-active' : ''}`}
          onClick={() => setSubPanel('memorization')}
        >
          <Brain size={15} />
          <span>الحفظ</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subPanel === 'khatma'}
          className={`mushaf-seg-tab ${subPanel === 'khatma' ? 'is-active' : ''}`}
          onClick={() => setSubPanel('khatma')}
        >
          <Moon size={15} />
          <span>الختمة</span>
        </button>
      </div>

      {/* READER PANEL */}
      {subPanel === 'reader' && (
        <div className="mushaf-reader-stack">
          {/* Quick Sunnah Surahs Row */}
          <div className="mushaf-quick-surahs" aria-label="سور وآيات مستحبة سريعة">
            {QUICK_SUNNAH_SURAHS.map(item => {
              const isCurrent =
                quranState.lastSurah === item.surah &&
                (item.ayah === 1 || selectedAyahNum === item.ayah);
              return (
                <button
                  key={`${item.surah}-${item.ayah}`}
                  type="button"
                  className={`mushaf-quick-pill ${isCurrent ? 'is-active' : ''}`}
                  onClick={() => openSurahAt(item.surah, item.ayah)}
                >
                  {item.labelAr}
                </button>
              );
            })}
          </div>

          {/* Rich Surah Selector Card */}
          <div className="mushaf-surah-card">
            <div className="mushaf-surah-card-info">
              <strong>
                {quranState.lastSurah}. {activeSurah?.name || `سورة ${quranState.lastSurah}`} •{' '}
                {activeSurah?.numberOfAyahs ?? '—'} آية
              </strong>
              <span>
                الجزء {currentJuz} • صفحة {currentPage}
              </span>
            </div>
            <ChevronDown size={18} className="mushaf-surah-card-chevron" aria-hidden="true" />
            <select
              className="mushaf-surah-native-select"
              aria-label="اختيار السورة"
              value={quranState.lastSurah}
              onChange={e => openSurahAt(Number(e.target.value), 1)}
            >
              {(surahs.length > 0
                ? surahs
                : [
                    {
                      number: quranState.lastSurah,
                      name: activeSurah?.name || `سورة ${quranState.lastSurah}`,
                      numberOfAyahs: activeSurah?.numberOfAyahs || 7,
                      englishName: '',
                      revelationType: 'Meccan' as const,
                    },
                  ]
              ).map(s => (
                <option key={s.number} value={s.number}>
                  {s.number}. {s.name} ({s.numberOfAyahs} آية)
                </option>
              ))}
            </select>
          </div>

          {/* Sleek Single-Row Reader Controls Bar */}
          <div className="mushaf-controls-row" role="toolbar" aria-label="أدوات قراءة المصحف">
            <button
              type="button"
              className={`mushaf-ctrl-circle ${showQuickSearch ? 'is-active' : ''}`}
              aria-label="بحث في السور والآيات"
              title="بحث في القرآن"
              onClick={() => setShowQuickSearch(v => !v)}
            >
              <Search size={17} />
            </button>

            <button
              type="button"
              className={`mushaf-ctrl-circle ${quranState.scrollMode === 'horizontal' ? 'is-active' : ''}`}
              aria-label="تبديل اتجاه التمرير"
              title={quranState.scrollMode === 'vertical' ? 'تمرير رأسي' : 'تصفح أفقي'}
              onClick={() =>
                onUpdateQuran(prev => ({
                  ...prev,
                  scrollMode: prev.scrollMode === 'vertical' ? 'horizontal' : 'vertical',
                }))
              }
            >
              {quranState.scrollMode === 'vertical' ? <ArrowUpDown size={17} /> : <ArrowLeftRight size={17} />}
            </button>

            <button
              type="button"
              className={`mushaf-ctrl-circle ${showAppearance ? 'is-active' : ''}`}
              aria-label="إعدادات العرض والمصحف"
              title="مظهر المصحف ووضع الحفظ"
              onClick={() => setShowAppearance(v => !v)}
            >
              <BookOpen size={17} />
            </button>

            <div className="mushaf-audio-pill" role="group" aria-label="التحكم في التلاوة">
              <button
                type="button"
                className={repeatAyah ? 'is-active' : ''}
                aria-label="تكرار الآية"
                title="تكرار الآية الحالية"
                onClick={() => setRepeatAyah(v => !v)}
              >
                <Repeat size={15} />
              </button>
              <button
                type="button"
                className={!isPlayingAudio ? '' : 'is-active'}
                aria-label="إيقاف مؤقت"
                title="إيقاف مؤقت"
                onClick={stopInlineAudio}
              >
                <Pause size={15} />
              </button>
              <button
                type="button"
                className={isPlayingAudio ? 'is-active' : ''}
                aria-label="تشغيل التلاوة"
                title="تشغيل التلاوة من الآية المحددة"
                onClick={() => {
                  const targetNum = selectedAyahObj?.numberInSurah || 1;
                  playAyahAudio(targetNum);
                }}
              >
                <Play size={15} fill="currentColor" />
              </button>
            </div>

            <button
              type="button"
              className={`mushaf-ctrl-circle ${isSelectedBookmarked ? 'is-active' : ''}`}
              aria-label={isSelectedBookmarked ? 'إزالة العلامة المرجعية' : 'حفظ علامة مرجعية'}
              title={isSelectedBookmarked ? 'علامة محفوظة' : 'حفظ علامة للآية'}
              onClick={toggleBookmark}
            >
              <Bookmark size={17} fill={isSelectedBookmarked ? 'currentColor' : 'none'} />
            </button>

            <div className="mushaf-font-pill" aria-label="حجم خط المصحف">
              <button
                type="button"
                className="mushaf-font-step"
                aria-label="تكبير الخط"
                onClick={() =>
                  onUpdateQuran(prev => ({ ...prev, fontSize: Math.min(42, prev.fontSize + 2) }))
                }
              >
                A+
              </button>
              <input
                type="range"
                min={18}
                max={42}
                step={1}
                value={quranState.fontSize}
                aria-label="شريط حجم الخط"
                className="mushaf-font-slider"
                onChange={e => onUpdateQuran(prev => ({ ...prev, fontSize: Number(e.target.value) }))}
              />
              <button
                type="button"
                className="mushaf-font-step"
                aria-label="تصغير الخط"
                onClick={() =>
                  onUpdateQuran(prev => ({ ...prev, fontSize: Math.max(18, prev.fontSize - 2) }))
                }
              >
                A-
              </button>
            </div>
          </div>

          {/* Inline Quick Search Popover */}
          {showQuickSearch && (
            <div className="mushaf-popover-card">
              <div className="prayer-search-row">
                <input
                  type="search"
                  placeholder="ابحث بكلمة في الآيات أو اسم السورة..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleSearch()}
                />
                <button
                  type="button"
                  className="prayer-primary-btn"
                  onClick={handleSearch}
                  disabled={searchingVerses}
                >
                  <Search size={15} />
                  <span>{searchingVerses ? 'جارٍ البحث...' : 'بحث'}</span>
                </button>
                <button
                  type="button"
                  className="mushaf-ctrl-circle"
                  aria-label="إغلاق البحث"
                  onClick={() => setShowQuickSearch(false)}
                >
                  <X size={16} />
                </button>
              </div>
              {verseMatches.length > 0 && (
                <div className="prayer-search-results">
                  {verseMatches.slice(0, 6).map((m, i) => (
                    <button
                      key={`${m.surahNumber}-${m.ayahNumber}-${i}`}
                      type="button"
                      className="prayer-list-row"
                      onClick={() => openSurahAt(m.surahNumber, m.ayahNumber)}
                    >
                      <div>
                        <strong>
                          {m.surahName} — آية {m.ayahNumber}
                        </strong>
                        <p>{m.text}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Display, Theme, Hifz Mask & Auto-Scroll Popover */}
          {showAppearance && (
            <div className="mushaf-popover-card">
              <div className="mushaf-popover-head">
                <strong>
                  <SlidersHorizontal size={14} /> خيارات العرض والقراءة
                </strong>
                <button
                  type="button"
                  className="prayer-mini-btn"
                  onClick={() => setShowAppearance(false)}
                >
                  إغلاق
                </button>
              </div>

              <div className="prayer-cat-strip">
                {MUSHAF_THEMES.map(t => (
                  <button
                    key={t.id}
                    type="button"
                    className={`prayer-mini-btn ${quranState.theme === t.id ? 'is-active' : ''}`}
                    onClick={() => onUpdateQuran(prev => ({ ...prev, theme: t.id }))}
                  >
                    {t.labelAr}
                  </button>
                ))}
              </div>

              <div className="prayer-cat-strip">
                <button
                  type="button"
                  className={`prayer-mini-btn ${quranState.nightMode ? 'is-active' : ''}`}
                  onClick={() => onUpdateQuran(prev => ({ ...prev, nightMode: !prev.nightMode }))}
                >
                  <Contrast size={14} />
                  <span>الوضع الليلي للمصحف</span>
                </button>

                <button
                  type="button"
                  className={`prayer-mini-btn ${quranState.twoPageSpread ? 'is-active' : ''}`}
                  onClick={() => onUpdateQuran(prev => ({ ...prev, twoPageSpread: !prev.twoPageSpread }))}
                >
                  <Columns2 size={14} />
                  <span>عرض صفحتين</span>
                </button>

                <button
                  type="button"
                  className={`prayer-mini-btn ${hifzMaskMode ? 'is-active' : ''}`}
                  onClick={() => {
                    setHifzMaskMode(v => !v);
                    setRevealedAyahs(new Set());
                  }}
                >
                  {hifzMaskMode ? <EyeOff size={14} /> : <Eye size={14} />}
                  <span>اختبار الحفظ</span>
                </button>

                <button
                  type="button"
                  className={`prayer-mini-btn ${autoScroll ? 'is-active' : ''}`}
                  onClick={() => setAutoScroll(v => !v)}
                >
                  {autoScroll ? <Pause size={14} /> : <Play size={14} />}
                  <span>تمرير تلقائي</span>
                </button>

                {autoScroll && (
                  <select
                    aria-label="سرعة التمرير التلقائي"
                    className="mushaf-speed-select"
                    value={scrollSpeed}
                    onChange={e => setScrollSpeed(Number(e.target.value))}
                  >
                    <option value={1}>سرعة بطيئة</option>
                    <option value={2}>سرعة متوسطة</option>
                    <option value={3}>سرعة عالية</option>
                  </select>
                )}
              </div>
            </div>
          )}

          {hifzMaskMode && (
            <div className="ps-active-window-bar">
              <div>
                <strong>وضع اختبار الحفظ مفعّل</strong>
                <p>اضغط على أي آية مخفية لكشفها ومراجعة حفظك، أو استخدم أزرار الكشف السريع.</p>
              </div>
              <div className="prayer-inline-actions">
                <button
                  type="button"
                  className="prayer-mini-btn"
                  onClick={() => {
                    if (!activeSurah) return;
                    setRevealedAyahs(new Set(activeSurah.ayahs.map(a => a.numberInSurah)));
                  }}
                >
                  إظهار الكل
                </button>
                <button
                  type="button"
                  className="prayer-mini-btn"
                  onClick={() => setRevealedAyahs(new Set())}
                >
                  إخفاء الكل
                </button>
              </div>
            </div>
          )}

          {error && <div className="prayer-error">{error}</div>}
          {audioError && <div className="prayer-error">{audioError}</div>}

          {/* Illuminated Madinah Mushaf Page Container */}
          <section
            className={`mushaf-manuscript-shell theme-${quranState.theme} ${quranState.nightMode ? 'is-night' : ''}`}
          >
            <div className="mushaf-ornate-inner">
              <OrnateCorner position="tr" />
              <OrnateCorner position="tl" />
              <OrnateCorner position="br" />
              <OrnateCorner position="bl" />

              {loadingSurah ? (
                <div className="prayer-loading">جارٍ تحميل آيات السورة…</div>
              ) : activeSurah ? (
                <div
                  ref={readerBoxRef}
                  onTouchStart={handleTouchStart}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleTouchEnd}
                  className={`mushaf-scroll-viewport scroll-${quranState.scrollMode} ${quranState.twoPageSpread ? 'is-two-page' : ''}`}
                >
                  {groupedPages.map((group, gIdx) => {
                    const isStartOfSurah = group.ayahs[0]?.numberInSurah === 1;
                    return (
                      <article key={group.pageNumber} className="mushaf-page-sheet">
                        {isStartOfSurah ? (
                          <SurahHeaderCartouche surahName={activeSurah.name} />
                        ) : (
                          <div className="mushaf-page-divider">
                            <span>{activeSurah.name}</span>
                            <span>
                              الجزء {group.ayahs[0]?.juz} • صفحة {group.pageNumber}
                            </span>
                          </div>
                        )}

                        {isStartOfSurah && activeSurah.number !== 1 && activeSurah.number !== 9 && (
                          <div className="mushaf-basmala">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</div>
                        )}

                        <div
                          className="mushaf-verses-flow"
                          style={{ fontSize: `${quranState.fontSize}px` }}
                        >
                          {group.ayahs.map(ayah => {
                            const isSelected = ayah.numberInSurah === selectedAyahNum;
                            const isMasked = hifzMaskMode && !revealedAyahs.has(ayah.numberInSurah);
                            const displayText = cleanAyahText(
                              ayah.text,
                              activeSurah.number,
                              ayah.numberInSurah,
                            );

                            const handleAyahActivate = () => {
                              if (hifzMaskMode) {
                                setRevealedAyahs(prev => {
                                  const next = new Set(prev);
                                  if (next.has(ayah.numberInSurah)) next.delete(ayah.numberInSurah);
                                  else next.add(ayah.numberInSurah);
                                  return next;
                                });
                              }
                              setSelectedAyahNum(ayah.numberInSurah);
                              onUpdateQuran(prev => ({
                                ...prev,
                                lastSurah: activeSurah.number,
                                lastAyah: ayah.numberInSurah,
                                lastPage: ayah.page,
                              }));
                              if (isPlayingAudio) {
                                playAyahAudio(ayah.numberInSurah);
                              }
                            };

                            return (
                              <span
                                key={ayah.number}
                                role="button"
                                tabIndex={0}
                                className={`mushaf-ayah-span ${isSelected ? 'is-selected' : ''} ${isMasked ? 'is-masked' : ''}`}
                                onClick={handleAyahActivate}
                                onKeyDown={e => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    handleAyahActivate();
                                  }
                                }}
                              >
                                {displayText}{' '}
                                <AyahEndRosette num={ayah.numberInSurah} />{' '}
                              </span>
                            );
                          })}
                        </div>

                        {gIdx === groupedPages.length - 1 && selectedAyahObj && (
                          <div className="mushaf-ayah-strip">
                            <button
                              type="button"
                              onClick={() => onOpenTafsir(activeSurah.number, selectedAyahObj.numberInSurah)}
                            >
                              <BookOpen size={14} />
                              <span>التفسير</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenAudioSurah(activeSurah.number)}
                            >
                              <Headphones size={14} />
                              <span>السورة كاملة</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onOpenReelForAyah(
                                  activeSurah.number,
                                  activeSurah.name,
                                  selectedAyahObj.numberInSurah,
                                  selectedAyahObj.text,
                                )
                              }
                            >
                              <Share2 size={14} />
                              <span>بطاقة آية</span>
                            </button>
                            <button
                              type="button"
                              className={isSelectedBookmarked ? 'is-active' : ''}
                              onClick={toggleBookmark}
                            >
                              <Bookmark size={14} />
                              <span>{isSelectedBookmarked ? 'محفوظة' : 'علامة'}</span>
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              ) : null}

              {/* Docked Frosted Mini Recitation Player inside the Mushaf Card */}
              {activeSurah && (
                <div className="mushaf-mini-player-wrap">
                  {showReciterMenu && (
                    <div className="mushaf-reciter-popover" role="menu" aria-label="اختيار القارئ">
                      {INLINE_RECITERS.map(reciter => (
                        <button
                          key={reciter.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={reciter.id === reciterId}
                          className={`mushaf-reciter-opt ${reciter.id === reciterId ? 'is-active' : ''}`}
                          onClick={() => {
                            setReciterId(reciter.id);
                            setShowReciterMenu(false);
                            if (isPlayingAudio) {
                              playAyahAudio(selectedAyahObj?.numberInSurah || 1, reciter.id);
                            }
                          }}
                        >
                          {reciter.nameAr}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="mushaf-mini-player">
                    <button
                      type="button"
                      className="mushaf-mini-play-btn"
                      aria-label={isPlayingAudio ? 'إيقاف التلاوة' : 'تشغيل التلاوة'}
                      onClick={handleTogglePlay}
                    >
                      {isPlayingAudio ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
                    </button>

                    <div className="mushaf-mini-meta">
                      <div className="mushaf-mini-top">
                        <strong>{currentReciter.nameAr}</strong>
                        <span>
                          الآية {selectedAyahObj?.numberInSurah ?? 1} / {totalAyahsCount}
                        </span>
                      </div>
                      <div className="mushaf-mini-progress-track" aria-hidden="true">
                        <span
                          className="mushaf-mini-progress-fill"
                          style={{ width: `${displayProgressPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="mushaf-mini-actions">
                      <button
                        type="button"
                        className={`mushaf-mini-icon-btn ${showReciterMenu ? 'is-active' : ''}`}
                        aria-label="تغيير القارئ"
                        title="اختيار القارئ"
                        onClick={() => setShowReciterMenu(v => !v)}
                      >
                        <Volume2 size={17} />
                      </button>
                      <button
                        type="button"
                        className={`mushaf-mini-icon-btn ${repeatAyah ? 'is-active' : ''}`}
                        aria-label="تكرار الآية"
                        title="تكرار الآية"
                        onClick={() => setRepeatAyah(v => !v)}
                      >
                        <Repeat size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Two Clean Bottom Surah Navigation Buttons */}
          <div className="mushaf-nav-pair">
            <button
              type="button"
              disabled={quranState.lastSurah <= 1}
              onClick={() => openSurahAt(Math.max(1, quranState.lastSurah - 1), 1)}
            >
              السورة السابقة
            </button>
            <button
              type="button"
              disabled={quranState.lastSurah >= 114}
              onClick={() => openSurahAt(Math.min(114, quranState.lastSurah + 1), 1)}
            >
              السورة التالية
            </button>
          </div>
        </div>
      )}

      {/* INDEX & SEARCH PANEL */}
      {subPanel === 'index' && (
        <section className="prayer-panel">
          <div className="prayer-search-row">
            <input
              type="search"
              placeholder="ابحث باسم السورة أو بكلمة داخل الآيات (مثال: الصبر، الرحمن)..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSearch()}
            />
            <button type="button" className="prayer-primary-btn" onClick={handleSearch} disabled={searchingVerses}>
              <Search size={15} />
              <span>{searchingVerses ? 'جارٍ البحث...' : 'بحث في الآيات'}</span>
            </button>
          </div>

          {verseMatches.length > 0 && (
            <div className="prayer-search-results">
              <h5>نتائج البحث في الآيات ({verseMatches.length})</h5>
              {verseMatches.map((m, i) => (
                <button
                  key={`${m.surahNumber}-${m.ayahNumber}-${i}`}
                  type="button"
                  className="prayer-list-row"
                  onClick={() => openSurahAt(m.surahNumber, m.ayahNumber)}
                >
                  <div>
                    <strong>
                      {m.surahName} — آية {m.ayahNumber}
                    </strong>
                    <p>{m.text}</p>
                  </div>
                </button>
              ))}
            </div>
          )}

          <div className="prayer-cat-strip">
            <button
              type="button"
              className={`prayer-seg-btn ${indexMode === 'surahs' ? 'is-active' : ''}`}
              onClick={() => setIndexMode('surahs')}
            >
              السور (114)
            </button>
            <button
              type="button"
              className={`prayer-seg-btn ${indexMode === 'juzs' ? 'is-active' : ''}`}
              onClick={() => setIndexMode('juzs')}
            >
              الأجزاء (30)
            </button>
            <button
              type="button"
              className={`prayer-seg-btn ${indexMode === 'hizbs' ? 'is-active' : ''}`}
              onClick={() => setIndexMode('hizbs')}
            >
              الأحزاب (60)
            </button>
          </div>

          {indexMode === 'surahs' && (
            <div className="prayer-surah-grid">
              {filteredSurahs.map(s => (
                <button
                  key={s.number}
                  type="button"
                  className={`prayer-surah-tile ${quranState.lastSurah === s.number ? 'is-active' : ''}`}
                  onClick={() => openSurahAt(s.number, 1)}
                >
                  <span className="prayer-surah-num">{s.number}</span>
                  <div>
                    <strong>{s.name}</strong>
                    <small>
                      {s.revelationType === 'Meccan' ? 'مكية' : 'مدنية'} · {s.numberOfAyahs} آية
                    </small>
                  </div>
                </button>
              ))}
            </div>
          )}

          {indexMode === 'juzs' && (
            <div className="prayer-surah-grid">
              {JUZ_START_MAP.map(j => (
                <button
                  key={j.juz}
                  type="button"
                  className="prayer-surah-tile"
                  onClick={() => openSurahAt(j.surah, j.ayah)}
                >
                  <span className="prayer-surah-num">{j.juz}</span>
                  <div>
                    <strong>{j.labelAr}</strong>
                    <small>
                      يبدأ من سورة {j.surah} آية {j.ayah}
                    </small>
                  </div>
                </button>
              ))}
            </div>
          )}

          {indexMode === 'hizbs' && (
            <div className="prayer-surah-grid">
              {Array.from({ length: 60 }, (_, idx) => {
                const hizbNum = idx + 1;
                const juzIdx = Math.floor(idx / 2);
                const juzRef = JUZ_START_MAP[juzIdx];
                return (
                  <button
                    key={hizbNum}
                    type="button"
                    className="prayer-surah-tile"
                    onClick={() => openSurahAt(juzRef.surah, juzRef.ayah)}
                  >
                    <span className="prayer-surah-num">{hizbNum}</span>
                    <div>
                      <strong>الحزب {hizbNum}</strong>
                      <small>
                        الجزء {juzRef.juz} · {idx % 2 === 0 ? 'النصف الأول' : 'النصف الثاني'}
                      </small>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* BOOKMARKS PANEL */}
      {subPanel === 'bookmarks' && (
        <section className="prayer-panel">
          <div className="prayer-panel-head">
            <h4>العلامات المرجعية للآيات والصفحات</h4>
            <button type="button" className="prayer-soft-btn" onClick={() => setSubPanel('reader')}>
              العودة لآخر موضع
            </button>
          </div>
          {quranState.bookmarks.length === 0 ? (
            <p className="prayer-empty-note">
              لا توجد علامات مرجعية بعد. اضغط على أي آية داخل المصحف ثم اضغط زر العلامة المرجعية.
            </p>
          ) : (
            <div className="prayer-simple-list">
              {quranState.bookmarks.map(bm => (
                <div key={bm.id} className="prayer-list-row">
                  <button
                    type="button"
                    className="prayer-row-main"
                    onClick={() => openSurahAt(bm.surahNumber, bm.ayahNumber)}
                  >
                    <strong>
                      {bm.surahName} — آية {bm.ayahNumber}
                    </strong>
                    <small>{bm.page ? `صفحة ${bm.page}` : ''}</small>
                  </button>
                  <button
                    type="button"
                    className="prayer-mini-btn danger"
                    onClick={() =>
                      onUpdateQuran(prev => ({
                        ...prev,
                        bookmarks: prev.bookmarks.filter(b => b.id !== bm.id),
                      }))
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* MEMORIZATION & REVIEW PANEL */}
      {subPanel === 'memorization' && (
        <section className="prayer-panel">
          <div className="prayer-panel-head">
            <h4>الحفظ والمراجعة</h4>
            <span className="prayer-meta-inline">
              اليوم: {memStats.todayCount} آية · آخر 7 أيام: {memStats.weekCount} آية
            </span>
          </div>

          <div className="prayer-form-grid">
            <label className="prayer-field">
              <span>السورة</span>
              <select
                value={quranState.lastSurah}
                onChange={e => onUpdateQuran(prev => ({ ...prev, lastSurah: Number(e.target.value) }))}
              >
                {surahs.map(s => (
                  <option key={s.number} value={s.number}>
                    {s.number}. {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="prayer-field">
              <span>من آية</span>
              <input
                type="number"
                min={1}
                value={memFrom}
                onChange={e => setMemFrom(Number(e.target.value) || 1)}
              />
            </label>
            <label className="prayer-field">
              <span>إلى آية</span>
              <input
                type="number"
                min={1}
                value={memTo}
                onChange={e => setMemTo(Number(e.target.value) || 1)}
              />
            </label>
          </div>
          <div className="prayer-inline-actions">
            <button type="button" className="prayer-primary-btn" onClick={addMemorizationTarget}>
              <Plus size={15} />
              إضافة مقطع للحفظ والمراجعة
            </button>
            <button
              type="button"
              className="prayer-soft-btn"
              onClick={() => {
                setHifzMaskMode(true);
                setRevealedAyahs(new Set());
                setSubPanel('reader');
              }}
            >
              <EyeOff size={15} />
              بدء اختبار الحفظ في المصحف
            </button>
          </div>

          <div className="prayer-simple-list">
            {quranState.memorization.length === 0 ? (
              <p className="prayer-empty-note">
                أضف نطاق آيات لحفظه ومراجعته، وسيتم تتبع إنجازك اليومي والأسبوعي تلقائيًا.
              </p>
            ) : (
              quranState.memorization.map(item => (
                <div key={item.id} className="prayer-list-row">
                  <button
                    type="button"
                    className="prayer-row-main"
                    onClick={() => openSurahAt(item.surahNumber, item.fromAyah)}
                  >
                    <strong>
                      {item.surahName} (آية {item.fromAyah} – {item.toAyah})
                    </strong>
                    <small>
                      الحالة:{' '}
                      {item.status === 'mastered'
                        ? 'متقن'
                        : item.status === 'reviewing'
                          ? 'قيد المراجعة'
                          : 'قيد الحفظ'}{' '}
                      · عدد المراجعات: {item.reviewCount}
                    </small>
                  </button>
                  <div className="prayer-row-actions">
                    <button
                      type="button"
                      className="prayer-mini-btn"
                      onClick={() => markMemorizationReviewed(item)}
                    >
                      <CheckCircle2 size={14} />
                      تمت المراجعة
                    </button>
                    <button
                      type="button"
                      className="prayer-mini-btn danger"
                      onClick={() =>
                        onUpdateQuran(prev => ({
                          ...prev,
                          memorization: prev.memorization.filter(m => m.id !== item.id),
                        }))
                      }
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* PERSONAL KHATMA PLANNER */}
      {subPanel === 'khatma' && (
        <section className="prayer-panel">
          <div className="prayer-panel-head">
            <h4>الختمة الشخصية</h4>
          </div>
          {!quranState.khatma ? (
            <div className="prayer-stack-sm">
              <div className="prayer-form-grid">
                <label className="prayer-field">
                  <span>اسم الختمة</span>
                  <input
                    type="text"
                    value={khatmaTitle}
                    onChange={e => setKhatmaTitle(e.target.value)}
                  />
                </label>
                <label className="prayer-field">
                  <span>عدد الأيام المستهدف</span>
                  <input
                    type="number"
                    min={3}
                    max={365}
                    value={khatmaDays}
                    onChange={e => setKhatmaDays(Math.max(3, Number(e.target.value) || 30))}
                  />
                </label>
              </div>
              <p className="prayer-meta-inline">
                الورد اليومي المقترح: {Math.ceil(604 / Math.max(3, khatmaDays || 30))} صفحة يوميًا
                (المصحف 604 صفحات).
              </p>
              <button type="button" className="prayer-primary-btn" onClick={createKhatma}>
                بدء ختمة جديدة
              </button>
            </div>
          ) : (
            <div className="prayer-stack-sm">
              <div className="prayer-khatma-summary">
                <strong>{quranState.khatma.title}</strong>
                <span>
                  {quranState.khatma.completedPages} / {quranState.khatma.totalPages} صفحة (
                  {Math.round(
                    (quranState.khatma.completedPages / quranState.khatma.totalPages) * 100,
                  )}
                  %)
                </span>
              </div>
              <div className="prayer-check-progress">
                <span
                  style={{
                    width: `${Math.min(100, (quranState.khatma.completedPages / 604) * 100)}%`,
                  }}
                />
              </div>
              <p className="prayer-meta-inline">
                الورد اليومي المستهدف: {Math.ceil(604 / quranState.khatma.targetDays)} صفحة ·
                المتبقي: {Math.max(0, 604 - quranState.khatma.completedPages)} صفحة
              </p>
              <div className="prayer-custom-form-row">
                <label className="prayer-inline-num">
                  <span>سجّل صفحات اليوم</span>
                  <input
                    type="number"
                    min={1}
                    max={604}
                    value={pagesReadInput}
                    onChange={e => setPagesReadInput(Math.max(1, Number(e.target.value) || 1))}
                  />
                </label>
                <button
                  type="button"
                  className="prayer-primary-btn"
                  onClick={() => logKhatmaPages(pagesReadInput)}
                >
                  تسجيل الإنجاز
                </button>
                <button
                  type="button"
                  className="prayer-mini-btn danger"
                  onClick={() => onUpdateQuran(prev => ({ ...prev, khatma: null }))}
                >
                  إنهاء / ختمة جديدة
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
