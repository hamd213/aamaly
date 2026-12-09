import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmClock,
  AudioLines,
  Download,
  Heart,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { AudioPreferences } from '../../domain/prayer/types';
import {
  buildSurahAudioUrl,
  fetchReciters,
  fetchSurahAyahTimings,
  fetchSurahDetail,
  fetchSurahList,
  fetchTimingReads,
  findActiveAyahByTimeMs,
  type AyahTimingEntry,
  type AyahTimingRead,
  type ReciterItem,
  type SurahDetail,
  type SurahMeta,
} from '../../domain/prayer/quran-api';
import {
  deleteDownloadedSurah,
  getDownloadedSurahUrl,
  listDownloadedSurahs,
  saveDownloadedSurah,
  type DownloadedSurahRecord,
} from '../../domain/prayer/media-storage';

export type AudioQuranViewProps = {
  audioPrefs: AudioPreferences;
  initialSurahNumber?: number | null;
  onUpdateAudioPrefs: (updater: (prev: AudioPreferences) => AudioPreferences) => void;
};

const SPEED_STEPS = [0.75, 1, 1.25, 1.5, 2];
const SLEEP_STEPS = [0, 10, 15, 30, 60];

function formatTimeSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function AudioQuranView({
  audioPrefs,
  initialSurahNumber,
  onUpdateAudioPrefs,
}: AudioQuranViewProps) {
  const [reciters, setReciters] = useState<ReciterItem[]>([]);
  const [surahs, setSurahs] = useState<SurahMeta[]>([]);
  const [timingReads, setTimingReads] = useState<AyahTimingRead[]>([]);
  const [downloads, setDownloads] = useState<DownloadedSurahRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [reciterSearch, setReciterSearch] = useState('');
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [rewayaFilter, setRewayaFilter] = useState('all');

  const [activeSurahNum, setActiveSurahNum] = useState<number>(initialSurahNumber || audioPrefs.lastPlayedSurah || 1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [repeatMode, setRepeatMode] = useState<'none' | 'surah' | 'ayah'>('none');
  const [sleepMinutes, setSleepMinutes] = useState<number>(0);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number>(0);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState('');

  const [ayahTimings, setAyahTimings] = useState<AyahTimingEntry[]>([]);
  const [surahDetail, setSurahDetail] = useState<SurahDetail | null>(null);
  const [activeAyahNum, setActiveAyahNum] = useState<number | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    if (initialSurahNumber && initialSurahNumber >= 1 && initialSurahNumber <= 114) {
      setActiveSurahNum(initialSurahNumber);
    }
  }, [initialSurahNumber]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([fetchReciters(), fetchSurahList(), fetchTimingReads().catch(() => []), listDownloadedSurahs()])
      .then(([recs, sList, tReads, dls]) => {
        if (cancelled) return;
        setReciters(recs);
        setSurahs(sList);
        setTimingReads(tReads);
        setDownloads(dls);
        if (!audioPrefs.selectedReciterId && recs.length > 0) {
          const preferred = recs.find(r => /مشاري|العفاسي|البراك|الحصري|المنشاوي/.test(r.name)) || recs[0];
          onUpdateAudioPrefs(prev => ({
            ...prev,
            selectedReciterId: preferred.id,
            selectedMoshafId: preferred.moshaf[0]?.id ?? null,
          }));
        }
      })
      .catch(() => {
        if (!cancelled) setError('تعذر تحميل قائمة القراء من MP3Quran. تحقق من الاتصال بالإنترنت.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (activeObjectUrlRef.current) URL.revokeObjectURL(activeObjectUrlRef.current);
    };
  }, []);

  const selectedReciter = useMemo(
    () => reciters.find(r => r.id === audioPrefs.selectedReciterId) || reciters[0] || null,
    [reciters, audioPrefs.selectedReciterId],
  );

  const selectedMoshaf = useMemo(() => {
    if (!selectedReciter) return null;
    return selectedReciter.moshaf.find(m => m.id === audioPrefs.selectedMoshafId) || selectedReciter.moshaf[0] || null;
  }, [selectedReciter, audioPrefs.selectedMoshafId]);

  const activeSurahMeta = useMemo(
    () => surahs.find(s => s.number === activeSurahNum) || null,
    [surahs, activeSurahNum],
  );

  const matchedTimingRead = useMemo(() => {
    if (!selectedReciter || !selectedMoshaf || timingReads.length === 0) return null;
    const normServer = selectedMoshaf.server.replace(/\/+$/, '');
    const byUrl = timingReads.find(r => r.folder_url.replace(/\/+$/, '') === normServer);
    if (byUrl) return byUrl;
    const firstWord = selectedReciter.name.split(' ').slice(0, 2).join(' ');
    return timingReads.find(r => r.name.includes(firstWord)) || null;
  }, [selectedReciter, selectedMoshaf, timingReads]);

  useEffect(() => {
    let cancelled = false;
    if (!matchedTimingRead) {
      setAyahTimings([]);
      return;
    }
    Promise.all([
      fetchSurahAyahTimings(matchedTimingRead.id, activeSurahNum).catch(() => []),
      fetchSurahDetail(activeSurahNum).catch(() => null),
    ]).then(([timings, detail]) => {
      if (cancelled) return;
      setAyahTimings(timings);
      setSurahDetail(detail);
    });
    return () => {
      cancelled = true;
    };
  }, [matchedTimingRead, activeSurahNum]);

  useEffect(() => {
    if (sleepRemainingSec <= 0) return;
    const timer = window.setInterval(() => {
      setSleepRemainingSec(prev => {
        if (prev <= 1) {
          audioRef.current?.pause();
          setIsPlaying(false);
          setSleepMinutes(0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sleepRemainingSec]);

  const downloadKey =
    selectedReciter && selectedMoshaf ? `${selectedReciter.id}-${selectedMoshaf.id}-${activeSurahNum}` : '';
  const isCurrentDownloaded = downloads.some(d => d.key === downloadKey);

  useEffect(() => {
    let cancelled = false;
    const audio = audioRef.current;
    if (!audio || !selectedMoshaf) return;

    const loadSrc = async () => {
      let src = '';
      if (downloadKey) {
        const localUrl = await getDownloadedSurahUrl(downloadKey);
        if (localUrl) {
          if (activeObjectUrlRef.current) URL.revokeObjectURL(activeObjectUrlRef.current);
          activeObjectUrlRef.current = localUrl.startsWith('blob:') ? localUrl : null;
          src = localUrl;
        }
      }
      if (!src) {
        src = buildSurahAudioUrl(selectedMoshaf.server, activeSurahNum);
      }
      if (cancelled || !src) return;
      if (audio.src !== src) {
        audio.src = src;
        audio.playbackRate = audioPrefs.playbackRate;
        setCurrentTime(0);
        setDuration(0);
        setActiveAyahNum(null);
        if (isPlaying) {
          audio.play().catch(() => setIsPlaying(false));
        }
      }
    };
    loadSrc();
    return () => {
      cancelled = true;
    };
  }, [selectedMoshaf, activeSurahNum, downloadKey]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const reciterName = selectedReciter?.name || 'القرآن الكريم';
    const surahLabel = activeSurahMeta?.name || `سورة ${activeSurahNum}`;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: surahLabel,
        artist: reciterName,
        album: selectedMoshaf?.name || 'أعمالي — القرآن الصوتي',
      });
      navigator.mediaSession.setActionHandler('play', () => {
        audioRef.current?.play();
        setIsPlaying(true);
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        audioRef.current?.pause();
        setIsPlaying(false);
      });
      navigator.mediaSession.setActionHandler('seekbackward', () => {
        if (audioRef.current) audioRef.current.currentTime = Math.max(0, audioRef.current.currentTime - 10);
      });
      navigator.mediaSession.setActionHandler('seekforward', () => {
        if (audioRef.current) audioRef.current.currentTime = Math.min(duration || 0, audioRef.current.currentTime + 10);
      });
    } catch {
      // Ignore unsupported mediaSession actions
    }
  }, [selectedReciter, selectedMoshaf, activeSurahMeta, activeSurahNum, duration]);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      try {
        audio.playbackRate = audioPrefs.playbackRate;
        await audio.play();
        setIsPlaying(true);
        onUpdateAudioPrefs(prev => ({ ...prev, lastPlayedSurah: activeSurahNum }));
      } catch {
        setStatusNote('تعذر تشغيل التلاوة. تأكد من الاتصال بالإنترنت أو حمّل السورة محليًا.');
      }
    }
  };

  const handleTimeUpdate = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const t = audio.currentTime;
    setCurrentTime(t);
    if (ayahTimings.length > 0) {
      const ms = t * 1000;
      const found = findActiveAyahByTimeMs(ayahTimings, ms);
      if (repeatMode === 'ayah' && activeAyahNum !== null) {
        const entry = ayahTimings.find(a => a.ayah === activeAyahNum);
        if (entry && ms >= entry.end_time - 80) {
          audio.currentTime = entry.start_time / 1000;
          return;
        }
      }
      if (found !== null && found !== activeAyahNum) {
        setActiveAyahNum(found);
      }
    }
  };

  const handleEnded = () => {
    if (repeatMode === 'surah' && audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => setIsPlaying(false));
      return;
    }
    setIsPlaying(false);
  };

  const handleDownloadCurrent = async () => {
    if (!selectedReciter || !selectedMoshaf || !downloadKey) return;
    const url = buildSurahAudioUrl(selectedMoshaf.server, activeSurahNum);
    if (!url) return;
    setDownloadingKey(downloadKey);
    setStatusNote('جارٍ تحميل السورة للاستماع دون إنترنت...');
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('Download failed');
      const blob = await res.blob();
      const rec = await saveDownloadedSurah(
        {
          key: downloadKey,
          reciterId: selectedReciter.id,
          reciterName: selectedReciter.name,
          moshafId: selectedMoshaf.id,
          surahNumber: activeSurahNum,
          surahName: activeSurahMeta?.name || `سورة ${activeSurahNum}`,
        },
        blob,
      );
      setDownloads(prev => [rec, ...prev.filter(d => d.key !== rec.key)]);
      setStatusNote(`تم تحميل ${rec.surahName} (${(rec.sizeBytes / (1024 * 1024)).toFixed(1)} ميجابايت) للاستماع أوفلاين.`);
    } catch {
      setStatusNote('تعذر تحميل الملف الصوتي حاليًا.');
    } finally {
      setDownloadingKey(null);
    }
  };

  const cycleSpeed = () => {
    const idx = SPEED_STEPS.indexOf(audioPrefs.playbackRate);
    const nextRate = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length];
    if (audioRef.current) audioRef.current.playbackRate = nextRate;
    onUpdateAudioPrefs(prev => ({ ...prev, playbackRate: nextRate }));
  };

  const cycleSleepTimer = () => {
    const idx = SLEEP_STEPS.indexOf(sleepMinutes);
    const nextMins = SLEEP_STEPS[(idx + 1) % SLEEP_STEPS.length];
    setSleepMinutes(nextMins);
    setSleepRemainingSec(nextMins * 60);
    setStatusNote(nextMins > 0 ? `تم ضبط مؤقت النوم على ${nextMins} دقيقة.` : 'تم إيقاف مؤقت النوم.');
  };

  const handleRemoveDownload = async (key: string) => {
    await deleteDownloadedSurah(key);
    setDownloads(prev => prev.filter(d => d.key !== key));
  };

  const filteredReciters = useMemo(() => {
    const q = reciterSearch.trim().toLowerCase();
    return reciters
      .filter(r => {
        if (showFavoritesOnly && !audioPrefs.favoriteReciterIds.includes(r.id)) return false;
        if (rewayaFilter !== 'all' && !r.moshaf.some(m => m.name.includes(rewayaFilter))) return false;
        if (q && !r.name.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice(0, 80);
  }, [reciters, reciterSearch, showFavoritesOnly, rewayaFilter, audioPrefs.favoriteReciterIds]);

  const activeAyahText = useMemo(() => {
    if (!activeAyahNum || !surahDetail) return null;
    return surahDetail.ayahs.find(a => a.numberInSurah === activeAyahNum)?.text || null;
  }, [activeAyahNum, surahDetail]);

  const isSelectedReciterFav = Boolean(selectedReciter && audioPrefs.favoriteReciterIds.includes(selectedReciter.id));

  return (
    <div className="prayer-stack">
      <audio
        ref={audioRef}
        preload="metadata"
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={e => setDuration(e.currentTarget.duration || 0)}
        onEnded={handleEnded}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
      />

      {/* Royal Emerald & Burnished Gold Audio Player Card */}
      <section className="audio-espresso-player">
        <svg className="ps-hero-mandala" viewBox="0 0 240 240" fill="none" aria-hidden="true">
          <circle cx="120" cy="120" r="106" stroke="currentColor" strokeWidth="1" strokeDasharray="3 4" />
          <circle cx="120" cy="120" r="82" stroke="currentColor" strokeWidth="1.2" />
          {Array.from({ length: 12 }, (_, idx) => (
            <path
              key={idx}
              transform={`rotate(${idx * 30} 120 120)`}
              d="M120 16 C131 38 134 56 120 72 C106 56 109 38 120 16 Z"
              stroke="currentColor"
              strokeWidth="1.1"
            />
          ))}
        </svg>
        <div className="audio-player-top" style={{ position: 'relative', zIndex: 1 }}>
          <div className="audio-player-title">
            <h4>{activeSurahMeta?.name || `سورة ${activeSurahNum}`}</h4>
            <p>
              {selectedReciter?.name || 'اختر قارئًا'}
              {selectedMoshaf ? ` · ${selectedMoshaf.name}` : ''}
              {isCurrentDownloaded ? ' · أوفلاين' : ''}
            </p>
          </div>
          <div className="audio-player-top-actions">
            <button
              type="button"
              className={`audio-dark-icon-btn ${isCurrentDownloaded ? 'is-active' : ''}`}
              aria-label="تحميل السورة للاستماع دون إنترنت"
              disabled={downloadingKey === downloadKey || isCurrentDownloaded}
              onClick={handleDownloadCurrent}
            >
              <Download size={17} />
            </button>
            {selectedReciter && (
              <button
                type="button"
                className={`audio-dark-icon-btn ${isSelectedReciterFav ? 'is-active' : ''}`}
                aria-label="إضافة القارئ للمفضلة"
                onClick={() =>
                  onUpdateAudioPrefs(prev => ({
                    ...prev,
                    favoriteReciterIds: isSelectedReciterFav
                      ? prev.favoriteReciterIds.filter(id => id !== selectedReciter.id)
                      : [...prev.favoriteReciterIds, selectedReciter.id],
                  }))
                }
              >
                <Heart size={17} />
              </button>
            )}
          </div>
        </div>

        {activeAyahText && (
          <div className="audio-ayah-sync-box" aria-live="polite">
            <span>الآية المتلوة الآن ({activeAyahNum})</span>
            <p>{activeAyahText}</p>
          </div>
        )}

        <div className="audio-scrubber">
          <span>{formatTimeSec(currentTime)}</span>
          <input
            type="range"
            min={0}
            max={Math.max(1, Math.floor(duration))}
            value={Math.floor(currentTime)}
            aria-label="موضع التلاوة"
            onChange={e => {
              const next = Number(e.target.value);
              if (audioRef.current) audioRef.current.currentTime = next;
              setCurrentTime(next);
            }}
          />
          <span>{formatTimeSec(duration)}</span>
        </div>

        <div className="audio-transport-row">
          <button
            type="button"
            className={`audio-transport-btn ${audioPrefs.playbackRate !== 1 ? 'is-active' : ''}`}
            aria-label="تغيير سرعة التشغيل"
            onClick={cycleSpeed}
          >
            {audioPrefs.playbackRate.toFixed(audioPrefs.playbackRate % 1 === 0 ? 1 : 2)}x
          </button>

          <button
            type="button"
            className="audio-transport-btn"
            aria-label="تقديم 10 ثوانٍ"
            onClick={() => {
              if (audioRef.current) audioRef.current.currentTime = Math.min(duration || 0, audioRef.current.currentTime + 10);
            }}
          >
            <SkipForward size={20} />
          </button>

          <button
            type="button"
            className="audio-play-circle"
            aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل التلاوة'}
            onClick={togglePlay}
          >
            {isPlaying ? <Pause size={24} /> : <Play size={24} />}
          </button>

          <button
            type="button"
            className="audio-transport-btn"
            aria-label="تأخير 10 ثوانٍ"
            onClick={() => {
              if (audioRef.current) audioRef.current.currentTime = Math.max(0, audioRef.current.currentTime - 10);
            }}
          >
            <SkipBack size={20} />
          </button>

          <button
            type="button"
            className={`audio-transport-btn ${repeatMode !== 'none' ? 'is-active' : ''}`}
            aria-label="وضع التكرار"
            title={repeatMode === 'surah' ? 'تكرار السورة' : repeatMode === 'ayah' ? 'تكرار الآية' : 'بدون تكرار'}
            onClick={() =>
              setRepeatMode(m =>
                m === 'none' ? 'surah' : m === 'surah' && ayahTimings.length > 0 ? 'ayah' : 'none',
              )
            }
          >
            <Repeat size={18} />
          </button>

          <button
            type="button"
            className={`audio-transport-btn ${sleepRemainingSec > 0 ? 'is-active' : ''}`}
            aria-label="مؤقت النوم"
            title={sleepRemainingSec > 0 ? `يتوقف بعد ${formatTimeSec(sleepRemainingSec)}` : 'مؤقت النوم'}
            onClick={cycleSleepTimer}
          >
            <AlarmClock size={18} />
          </button>
        </div>

        {(sleepRemainingSec > 0 || statusNote) && (
          <p className="prayer-meta-inline" style={{ color: '#d9cec2' }}>
            {sleepRemainingSec > 0 ? `مؤقت النوم: ${formatTimeSec(sleepRemainingSec)}` : statusNote}
          </p>
        )}
      </section>

      {error && <div className="prayer-error">{error}</div>}

      {/* Two Side-by-Side Dropdowns directly below player (IMG_2415) */}
      <div className="audio-selectors-pair">
        <select aria-label="اختيار السورة" value={activeSurahNum} onChange={e => setActiveSurahNum(Number(e.target.value))}>
          {surahs.map(s => {
            const available = !selectedMoshaf || selectedMoshaf.surah_list.includes(s.number);
            return (
              <option key={s.number} value={s.number} disabled={!available}>
                {s.number}. {s.name}
              </option>
            );
          })}
        </select>

        <select
          aria-label="اختيار الرواية والمصحف"
          value={selectedMoshaf?.id || ''}
          onChange={e =>
            onUpdateAudioPrefs(prev => ({
              ...prev,
              selectedMoshafId: Number(e.target.value),
            }))
          }
        >
          {(selectedReciter?.moshaf || []).map(m => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </div>

      {/* Unified Reciters Directory Card with Hairline Rows (IMG_2415) */}
      <section className="prayer-panel">
        <div className="prayer-panel-head">
          <h4>قائمة القراء (MP3Quran — {reciters.length} قارئًا)</h4>
          <button
            type="button"
            className={`prayer-mini-btn ${showFavoritesOnly ? 'is-active' : ''}`}
            onClick={() => setShowFavoritesOnly(v => !v)}
          >
            <Heart size={13} />
            <span>المفضلة ({audioPrefs.favoriteReciterIds.length})</span>
          </button>
        </div>

        <div className="prayer-search-row">
          <input
            type="search"
            placeholder="ابحث باسم القارئ... مثال الحصري، العفاسي"
            value={reciterSearch}
            onChange={e => setReciterSearch(e.target.value)}
          />
          <select aria-label="تصفية حسب الرواية" value={rewayaFilter} onChange={e => setRewayaFilter(e.target.value)}>
            <option value="all">جميع الروايات</option>
            <option value="حفص">حفص عن عاصم</option>
            <option value="ورش">ورش عن نافع</option>
            <option value="قالون">قالون عن نافع</option>
            <option value="الدوري">الدوري</option>
            <option value="المعلم">المصحف المعلم</option>
            <option value="المجود">المصحف المجود</option>
          </select>
        </div>

        {loading ? (
          <div className="prayer-loading">جارٍ تحميل قائمة القراء…</div>
        ) : (
          <div className="prayer-reciter-list">
            {filteredReciters.map(reciter => {
              const isSelected = selectedReciter?.id === reciter.id;
              const isFav = audioPrefs.favoriteReciterIds.includes(reciter.id);
              return (
                <div key={reciter.id} className={`prayer-reciter-row ${isSelected ? 'is-active' : ''}`}>
                  <button
                    type="button"
                    className="prayer-reciter-pick"
                    onClick={() =>
                      onUpdateAudioPrefs(prev => ({
                        ...prev,
                        selectedReciterId: reciter.id,
                        selectedMoshafId: reciter.moshaf[0]?.id ?? null,
                      }))
                    }
                  >
                    {isSelected ? <AudioLines size={18} /> : <Volume2 size={17} />}
                    <div>
                      <strong>{reciter.name}</strong>
                      <small>{reciter.moshaf[0]?.name || ''}</small>
                    </div>
                  </button>
                  <button
                    type="button"
                    className={`prayer-icon-btn ${isFav ? 'is-active' : ''}`}
                    style={{ width: 38, height: 38, minWidth: 38, minHeight: 38 }}
                    aria-label="تفضيل القارئ"
                    onClick={() =>
                      onUpdateAudioPrefs(prev => ({
                        ...prev,
                        favoriteReciterIds: isFav
                          ? prev.favoriteReciterIds.filter(id => id !== reciter.id)
                          : [...prev.favoriteReciterIds, reciter.id],
                      }))
                    }
                  >
                    <Heart size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Offline Downloaded Surahs */}
      {downloads.length > 0 && (
        <section className="prayer-panel">
          <div className="prayer-panel-head">
            <h4>السور المحمّلة للاستماع دون إنترنت ({downloads.length})</h4>
          </div>
          <div className="prayer-simple-list">
            {downloads.map(dl => (
              <div key={dl.key} className="prayer-list-row">
                <button
                  type="button"
                  className="prayer-row-main"
                  onClick={() => {
                    onUpdateAudioPrefs(prev => ({
                      ...prev,
                      selectedReciterId: dl.reciterId,
                      selectedMoshafId: dl.moshafId,
                    }));
                    setActiveSurahNum(dl.surahNumber);
                  }}
                >
                  <strong>
                    {dl.surahName} — {dl.reciterName}
                  </strong>
                  <small>{(dl.sizeBytes / (1024 * 1024)).toFixed(1)} ميجابايت · أوفلاين</small>
                </button>
                <button type="button" className="prayer-mini-btn danger" onClick={() => handleRemoveDownload(dl.key)}>
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
