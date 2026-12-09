import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Columns2,
  Contrast,
  Eye,
  EyeOff,
  Headphones,
  Pause,
  Play,
  Plus,
  Search,
  Share2,
  Trash2,
  Type,
  ZoomIn,
  ZoomOut,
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
  { labelAr: 'سورة الكهف', surah: 18, ayah: 1 },
  { labelAr: 'سورة الملك', surah: 67, ayah: 1 },
  { labelAr: 'سورة يس', surah: 36, ayah: 1 },
  { labelAr: 'آية الكرسي', surah: 2, ayah: 255 },
  { labelAr: 'سورة الواقعة', surah: 56, ayah: 1 },
];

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

  // Hifz memorization mask mode
  const [hifzMaskMode, setHifzMaskMode] = useState(false);
  const [revealedAyahs, setRevealedAyahs] = useState<Set<number>>(() => new Set());

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [verseMatches, setVerseMatches] = useState<QuranSearchMatch[]>([]);
  const [searchingVerses, setSearchingVerses] = useState(false);

  // Selected ayah for contextual actions
  const [selectedAyahNum, setSelectedAyahNum] = useState<number>(quranState.lastAyah || 1);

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
        if (!cancelled) setActiveSurah(detail);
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

  const openSurahAt = (surahNumber: number, ayahNumber = 1) => {
    setSelectedAyahNum(ayahNumber);
    setRevealedAyahs(new Set());
    onUpdateQuran(prev => ({ ...prev, lastSurah: surahNumber, lastAyah: ayahNumber }));
    setSubPanel('reader');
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

  const selectedAyahObj = useMemo(
    () => activeSurah?.ayahs.find(a => a.numberInSurah === selectedAyahNum) || activeSurah?.ayahs[0] || null,
    [activeSurah, selectedAyahNum],
  );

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

  return (
    <div className="prayer-stack">
      {/* Clean Underline Sub-Tabs (IMG_2414) */}
      <div className="mushaf-underline-tabs" role="tablist" aria-label="أقسام المصحف">
        <button type="button" role="tab" aria-selected={subPanel === 'reader'} className={`mushaf-underline-tab ${subPanel === 'reader' ? 'is-active' : ''}`} onClick={() => setSubPanel('reader')}>
          المصحف
        </button>
        <button type="button" role="tab" aria-selected={subPanel === 'index'} className={`mushaf-underline-tab ${subPanel === 'index' ? 'is-active' : ''}`} onClick={() => setSubPanel('index')}>
          الفهرس
        </button>
        <button type="button" role="tab" aria-selected={subPanel === 'bookmarks'} className={`mushaf-underline-tab ${subPanel === 'bookmarks' ? 'is-active' : ''}`} onClick={() => setSubPanel('bookmarks')}>
          العلامات ({quranState.bookmarks.length})
        </button>
        <button type="button" role="tab" aria-selected={subPanel === 'memorization'} className={`mushaf-underline-tab ${subPanel === 'memorization' ? 'is-active' : ''}`} onClick={() => setSubPanel('memorization')}>
          الحفظ
        </button>
        <button type="button" role="tab" aria-selected={subPanel === 'khatma'} className={`mushaf-underline-tab ${subPanel === 'khatma' ? 'is-active' : ''}`} onClick={() => setSubPanel('khatma')}>
          الختمة
        </button>
      </div>

      {/* READER PANEL */}
      {subPanel === 'reader' && (
        <div className="prayer-stack-sm">
          {/* Quick Sunnah Surahs Strip */}
          <div className="mushaf-quick-surahs" aria-label="سور وآيات مستحبة سريعة">
            {QUICK_SUNNAH_SURAHS.map(item => {
              const isCurrent =
                quranState.lastSurah === item.surah &&
                (item.ayah === 1 || selectedAyahNum === item.ayah);
              return (
                <button
                  key={`${item.surah}-${item.ayah}`}
                  type="button"
                  className={`prayer-mini-btn ${isCurrent ? 'is-active' : ''}`}
                  onClick={() => openSurahAt(item.surah, item.ayah)}
                >
                  {item.labelAr}
                </button>
              );
            })}
          </div>

          {/* Compact Single-Row Toolbar */}
          <div className="mushaf-compact-toolbar">
            <select
              className="mushaf-surah-select"
              aria-label="اختيار السورة"
              value={quranState.lastSurah}
              onChange={e => openSurahAt(Number(e.target.value), 1)}
            >
              {(surahs.length > 0
                ? surahs
                : [{ number: quranState.lastSurah, name: activeSurah?.name || `سورة ${quranState.lastSurah}`, numberOfAyahs: 7, englishName: '', revelationType: 'Meccan' as const }]
              ).map(s => (
                <option key={s.number} value={s.number}>
                  {s.number}. {s.name} ({s.numberOfAyahs})
                </option>
              ))}
            </select>

            <div className="mushaf-tool-icons">
              <button
                type="button"
                className={`prayer-icon-btn ${hifzMaskMode ? 'is-active' : ''}`}
                aria-label={hifzMaskMode ? 'إنهاء وضع اختبار الحفظ' : 'وضع اختبار الحفظ (إخفاء الآيات)'}
                title={hifzMaskMode ? 'إنهاء اختبار الحفظ' : 'وضع اختبار الحفظ'}
                onClick={() => {
                  setHifzMaskMode(v => !v);
                  setRevealedAyahs(new Set());
                }}
              >
                {hifzMaskMode ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>

              <button
                type="button"
                className={`prayer-icon-btn ${autoScroll ? 'is-active' : ''}`}
                aria-label={autoScroll ? 'إيقاف التمرير التلقائي' : 'تمرير تلقائي'}
                title={autoScroll ? 'إيقاف التمرير التلقائي' : 'تمرير تلقائي'}
                onClick={() => setAutoScroll(v => !v)}
              >
                {autoScroll ? <Pause size={16} /> : <Play size={16} />}
              </button>

              <button
                type="button"
                className={`prayer-icon-btn ${quranState.twoPageSpread ? 'is-active' : ''}`}
                aria-label="عرض صفحتين جنبًا إلى جنب"
                title="صفحتان جنبًا إلى جنب (iPad)"
                onClick={() => onUpdateQuran(prev => ({ ...prev, twoPageSpread: !prev.twoPageSpread }))}
              >
                <Columns2 size={16} />
              </button>

              <button
                type="button"
                className={`prayer-icon-btn ${quranState.scrollMode === 'horizontal' ? 'is-active' : ''}`}
                aria-label="تبديل التمرير الرأسي والأفقي"
                title={quranState.scrollMode === 'vertical' ? 'تمرير رأسي' : 'تمرير أفقي'}
                onClick={() =>
                  onUpdateQuran(prev => ({
                    ...prev,
                    scrollMode: prev.scrollMode === 'vertical' ? 'horizontal' : 'vertical',
                  }))
                }
              >
                {quranState.scrollMode === 'vertical' ? <ArrowUpDown size={16} /> : <ArrowLeftRight size={16} />}
              </button>

              <button
                type="button"
                className={`prayer-icon-btn ${quranState.nightMode ? 'is-active' : ''}`}
                aria-label="الوضع الليلي للمصحف"
                title="الوضع الليلي"
                onClick={() => onUpdateQuran(prev => ({ ...prev, nightMode: !prev.nightMode }))}
              >
                <Contrast size={16} />
              </button>

              <button
                type="button"
                className={`prayer-icon-btn ${showAppearance ? 'is-active' : ''}`}
                aria-label="حجم الخط وشكل المصحف"
                title="حجم الخط وشكل المصحف"
                onClick={() => setShowAppearance(v => !v)}
              >
                <Type size={16} />
              </button>
            </div>
          </div>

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

          {/* Inline Appearance & Speed Drawer */}
          {(showAppearance || autoScroll) && (
            <div className="mushaf-font-drawer">
              <div className="mushaf-font-controls">
                <button
                  type="button"
                  className="prayer-mini-btn"
                  aria-label="تصغير الخط"
                  onClick={() => onUpdateQuran(prev => ({ ...prev, fontSize: Math.max(18, prev.fontSize - 2) }))}
                >
                  <ZoomOut size={14} />
                </button>
                <span className="mushaf-font-badge">{quranState.fontSize}</span>
                <button
                  type="button"
                  className="prayer-mini-btn"
                  aria-label="تكبير الخط"
                  onClick={() => onUpdateQuran(prev => ({ ...prev, fontSize: Math.min(42, prev.fontSize + 2) }))}
                >
                  <ZoomIn size={14} />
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

              {autoScroll && (
                <select
                  aria-label="سرعة التمرير التلقائي"
                  className="mushaf-surah-select"
                  style={{ maxWidth: 140 }}
                  value={scrollSpeed}
                  onChange={e => setScrollSpeed(Number(e.target.value))}
                >
                  <option value={1}>سرعة بطيئة</option>
                  <option value={2}>سرعة متوسطة</option>
                  <option value={3}>سرعة عالية</option>
                </select>
              )}
            </div>
          )}

          {error && <div className="prayer-error">{error}</div>}

          {/* Double-Framed Luxury Mushaf Page Container */}
          <section className="mushaf-outer-shell">
            {loadingSurah ? (
              <div className="prayer-loading">جارٍ تحميل آيات السورة…</div>
            ) : activeSurah ? (
              <div
                ref={readerBoxRef}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
                className={`mushaf-surface theme-${quranState.theme} ${quranState.nightMode ? 'is-night' : ''} scroll-${quranState.scrollMode} ${quranState.twoPageSpread ? 'is-two-page' : ''}`}
              >
                {groupedPages.map((group, gIdx) => (
                  <div key={group.pageNumber} className="mushaf-page-frame">
                    <div className="mushaf-page-header">
                      <strong>{activeSurah.name}</strong>
                      <span>الجزء {group.ayahs[0]?.juz} · صفحة {group.pageNumber}</span>
                    </div>

                    {group.ayahs[0]?.numberInSurah === 1 && activeSurah.number !== 1 && activeSurah.number !== 9 && (
                      <div className="mushaf-basmala">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</div>
                    )}

                    <div className="mushaf-verses-flow" style={{ fontSize: `${quranState.fontSize}px` }}>
                      {group.ayahs.map(ayah => {
                        const isSelected = ayah.numberInSurah === selectedAyahNum;
                        const isMasked = hifzMaskMode && !revealedAyahs.has(ayah.numberInSurah);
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
                            {ayah.text}{' '}
                            <span className="mushaf-ayah-num">﴿{ayah.numberInSurah}﴾</span>{' '}
                          </span>
                        );
                      })}
                    </div>

                    {/* Inline 4-Button Ayah Action Strip inside Page Footer (IMG_2414) */}
                    {gIdx === groupedPages.length - 1 && selectedAyahObj && (
                      <div className="mushaf-ayah-strip">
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
                          <span>بطاقة</span>
                        </button>
                        <button type="button" onClick={() => onOpenAudioSurah(activeSurah.number)}>
                          <Headphones size={14} />
                          <span>استماع</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenTafsir(activeSurah.number, selectedAyahObj.numberInSurah)}
                        >
                          <BookOpen size={14} />
                          <span>التفسير</span>
                        </button>
                        <button
                          type="button"
                          className={isSelectedBookmarked ? 'is-active' : ''}
                          onClick={toggleBookmark}
                        >
                          <Bookmark size={14} />
                          <span>{isSelectedBookmarked ? 'محفوظة' : 'حفظ علامة'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : null}
          </section>

          {/* Two Clean Bottom Surah Navigation Buttons (IMG_2414) */}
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
            <button type="button" className={`prayer-seg-btn ${indexMode === 'surahs' ? 'is-active' : ''}`} onClick={() => setIndexMode('surahs')}>
              السور (114)
            </button>
            <button type="button" className={`prayer-seg-btn ${indexMode === 'juzs' ? 'is-active' : ''}`} onClick={() => setIndexMode('juzs')}>
              الأجزاء (30)
            </button>
            <button type="button" className={`prayer-seg-btn ${indexMode === 'hizbs' ? 'is-active' : ''}`} onClick={() => setIndexMode('hizbs')}>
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
                    <small>يبدأ من سورة {j.surah} آية {j.ayah}</small>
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
                      <small>الجزء {juzRef.juz} · {idx % 2 === 0 ? 'النصف الأول' : 'النصف الثاني'}</small>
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
            <p className="prayer-empty-note">لا توجد علامات مرجعية بعد. اضغط على أي آية داخل المصحف ثم اختر «حفظ علامة».</p>
          ) : (
            <div className="prayer-simple-list">
              {quranState.bookmarks.map(bm => (
                <div key={bm.id} className="prayer-list-row">
                  <button type="button" className="prayer-row-main" onClick={() => openSurahAt(bm.surahNumber, bm.ayahNumber)}>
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
              <input type="number" min={1} value={memFrom} onChange={e => setMemFrom(Number(e.target.value) || 1)} />
            </label>
            <label className="prayer-field">
              <span>إلى آية</span>
              <input type="number" min={1} value={memTo} onChange={e => setMemTo(Number(e.target.value) || 1)} />
            </label>
          </div>
          <button type="button" className="prayer-primary-btn" onClick={addMemorizationTarget}>
            <Plus size={15} />
            إضافة مقطع للحفظ والمراجعة
          </button>

          <div className="prayer-simple-list">
            {quranState.memorization.length === 0 ? (
              <p className="prayer-empty-note">أضف نطاق آيات لحفظه ومراجعته، وسيتم تتبع إنجازك اليومي والأسبوعي تلقائيًا.</p>
            ) : (
              quranState.memorization.map(item => (
                <div key={item.id} className="prayer-list-row">
                  <button type="button" className="prayer-row-main" onClick={() => openSurahAt(item.surahNumber, item.fromAyah)}>
                    <strong>
                      {item.surahName} (آية {item.fromAyah} – {item.toAyah})
                    </strong>
                    <small>
                      الحالة:{' '}
                      {item.status === 'mastered' ? 'متقن' : item.status === 'reviewing' ? 'قيد المراجعة' : 'قيد الحفظ'} ·
                      عدد المراجعات: {item.reviewCount}
                    </small>
                  </button>
                  <div className="prayer-row-actions">
                    <button type="button" className="prayer-mini-btn" onClick={() => markMemorizationReviewed(item)}>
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
                  <input type="text" value={khatmaTitle} onChange={e => setKhatmaTitle(e.target.value)} />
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
                الورد اليومي المقترح: {Math.ceil(604 / Math.max(3, khatmaDays || 30))} صفحة يوميًا (المصحف 604 صفحات).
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
                  {Math.round((quranState.khatma.completedPages / quranState.khatma.totalPages) * 100)}%)
                </span>
              </div>
              <div className="prayer-check-progress">
                <span style={{ width: `${Math.min(100, (quranState.khatma.completedPages / 604) * 100)}%` }} />
              </div>
              <p className="prayer-meta-inline">
                الورد اليومي المستهدف: {Math.ceil(604 / quranState.khatma.targetDays)} صفحة · المتبقي:{' '}
                {Math.max(0, 604 - quranState.khatma.completedPages)} صفحة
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
                <button type="button" className="prayer-primary-btn" onClick={() => logKhatmaPages(pagesReadInput)}>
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
