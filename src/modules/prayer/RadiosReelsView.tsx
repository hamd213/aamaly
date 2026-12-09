import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Download, Film, Heart, Image as ImageIcon, Pause, Play, Radio } from 'lucide-react';
import type { AudioPreferences } from '../../domain/prayer/types';
import {
  fetchAyahTafsir,
  fetchQuranRadios,
  fetchSurahDetail,
  fetchSurahList,
  type RadioStation,
  type SurahDetail,
  type SurahMeta,
} from '../../domain/prayer/quran-api';

type ReelTemplateId = 'espresso' | 'parchment' | 'midnight_gold' | 'dawn';
type ReelRatioId = '9:16' | '1:1' | '4:5';

const REEL_TEMPLATES: Record<
  ReelTemplateId,
  { labelAr: string; bgTop: string; bgBottom: string; text: string; accent: string; frame: string }
> = {
  espresso: {
    labelAr: 'أعمالي الداكن',
    bgTop: '#2D2622',
    bgBottom: '#1C1714',
    text: '#FFFFFF',
    accent: '#C8AB86',
    frame: 'rgba(200, 171, 134, 0.35)',
  },
  parchment: {
    labelAr: 'رقّ عاجي دافئ',
    bgTop: '#FBF7EE',
    bgBottom: '#EFE6D8',
    text: '#2A2421',
    accent: '#7D644B',
    frame: 'rgba(125, 100, 75, 0.28)',
  },
  midnight_gold: {
    labelAr: 'ليلي ذهبي',
    bgTop: '#161413',
    bgBottom: '#26211E',
    text: '#FAF7F2',
    accent: '#DFC199',
    frame: 'rgba(223, 193, 153, 0.35)',
  },
  dawn: {
    labelAr: 'فجر هادئ',
    bgTop: '#243140',
    bgBottom: '#35495E',
    text: '#FFFFFF',
    accent: '#E8D1AD',
    frame: 'rgba(232, 209, 173, 0.35)',
  },
};

const RATIO_DIMS: Record<ReelRatioId, { w: number; h: number; labelAr: string }> = {
  '9:16': { w: 1080, h: 1920, labelAr: 'ستوري / ريلز (9:16)' },
  '1:1': { w: 1080, h: 1080, labelAr: 'مربع (1:1)' },
  '4:5': { w: 1080, h: 1350, labelAr: 'بورتريه (4:5)' },
};

export type ReelSeed = {
  surahNumber: number;
  surahName: string;
  ayahNumber: number;
  ayahText: string;
};

export type RadiosReelsViewProps = {
  audioPrefs: AudioPreferences;
  reelSeed: ReelSeed | null;
  onUpdateAudioPrefs: (updater: (prev: AudioPreferences) => AudioPreferences) => void;
};

function wrapArabicCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export default function RadiosReelsView({
  audioPrefs,
  reelSeed,
  onUpdateAudioPrefs,
}: RadiosReelsViewProps) {
  const [section, setSection] = useState<'radios' | 'reels'>(reelSeed ? 'reels' : 'radios');

  // Radios state
  const [radios, setRadios] = useState<RadioStation[]>([]);
  const [radioLoading, setRadioLoading] = useState(true);
  const [radioSearch, setRadioSearch] = useState('');
  const [radioCategory, setRadioCategory] = useState<'all' | RadioStation['category'] | 'favorites'>('all');
  const [activeRadio, setActiveRadio] = useState<RadioStation | null>(null);
  const [radioPlaying, setRadioPlaying] = useState(false);
  const [sleepSec, setSleepSec] = useState(0);
  const [radioError, setRadioError] = useState('');
  const radioAudioRef = useRef<HTMLAudioElement | null>(null);

  // Reels Studio state
  const [surahs, setSurahs] = useState<SurahMeta[]>([]);
  const [reelSurah, setReelSurah] = useState(reelSeed?.surahNumber || 1);
  const [reelAyah, setReelAyah] = useState(reelSeed?.ayahNumber || 1);
  const [reelSurahDetail, setReelSurahDetail] = useState<SurahDetail | null>(null);
  const [reelText, setReelText] = useState(
    reelSeed?.ayahText || 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ۝ الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ',
  );
  const [includeTafsir, setIncludeTafsir] = useState(false);
  const [shortTafsir, setShortTafsir] = useState('');
  const [template, setTemplate] = useState<ReelTemplateId>('espresso');
  const [ratio, setRatio] = useState<ReelRatioId>('9:16');
  const [fontSize, setFontSize] = useState(52);
  const [exportStatus, setExportStatus] = useState('');
  const [exportingVideo, setExportingVideo] = useState(false);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (reelSeed) {
      setSection('reels');
      setReelSurah(reelSeed.surahNumber);
      setReelAyah(reelSeed.ayahNumber);
      setReelText(reelSeed.ayahText);
    }
  }, [reelSeed]);

  useEffect(() => {
    fetchQuranRadios()
      .then(list => setRadios(list))
      .catch(() => setRadioError('تعذر تحميل إذاعات القرآن الكريم. تحقق من الاتصال بالإنترنت.'))
      .finally(() => setRadioLoading(false));
    fetchSurahList().then(setSurahs).catch(() => {});
  }, []);

  useEffect(() => {
    if (sleepSec <= 0) return;
    const t = window.setInterval(() => {
      setSleepSec(s => {
        if (s <= 1) {
          radioAudioRef.current?.pause();
          setRadioPlaying(false);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [sleepSec]);

  useEffect(() => {
    let cancelled = false;
    fetchSurahDetail(reelSurah)
      .then(detail => {
        if (cancelled) return;
        setReelSurahDetail(detail);
        const ayahObj = detail.ayahs.find(a => a.numberInSurah === reelAyah) || detail.ayahs[0];
        if (ayahObj && (!reelSeed || reelSeed.surahNumber !== reelSurah || reelSeed.ayahNumber !== reelAyah)) {
          setReelText(ayahObj.text);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [reelSurah, reelAyah]);

  useEffect(() => {
    if (!includeTafsir) {
      setShortTafsir('');
      return;
    }
    let cancelled = false;
    fetchAyahTafsir(16, reelSurah, reelAyah)
      .then(res => {
        if (!cancelled) setShortTafsir(res.text.slice(0, 220) + (res.text.length > 220 ? '…' : ''));
      })
      .catch(() => {
        if (!cancelled) setShortTafsir('');
      });
    return () => {
      cancelled = true;
    };
  }, [includeTafsir, reelSurah, reelAyah]);

  const drawReelCanvas = (canvas: HTMLCanvasElement, progress01 = 1) => {
    const dims = RATIO_DIMS[ratio];
    canvas.width = dims.w;
    canvas.height = dims.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const tpl = REEL_TEMPLATES[template];
    const grad = ctx.createLinearGradient(0, 0, dims.w, dims.h);
    grad.addColorStop(0, tpl.bgTop);
    grad.addColorStop(1, tpl.bgBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, dims.w, dims.h);

    // Subtle geometric inner border
    const pad = 64;
    ctx.strokeStyle = tpl.frame;
    ctx.lineWidth = 3;
    ctx.strokeRect(pad, pad, dims.w - pad * 2, dims.h - pad * 2);

    ctx.direction = 'rtl';
    ctx.textAlign = 'center';

    // Top ornament
    ctx.fillStyle = tpl.accent;
    ctx.font = 'bold 42px "Amiri", "Geeza Pro", serif';
    ctx.fillText('۞', dims.w / 2, pad + 90);

    // Surah title
    const surahName = reelSurahDetail?.name || surahs.find(s => s.number === reelSurah)?.name || `سورة ${reelSurah}`;
    ctx.font = 'bold 34px "Amiri", "Geeza Pro", serif';
    ctx.fillText(`${surahName} · آية ${reelAyah}`, dims.w / 2, pad + 150);

    // Main Quranic verse
    ctx.fillStyle = tpl.text;
    ctx.font = `${fontSize}px "Amiri Quran", "Amiri", "Geeza Pro", serif`;
    const maxW = dims.w - pad * 3.2;
    const lines = wrapArabicCanvasText(ctx, `﴿ ${reelText} ﴾`, maxW);
    const lineHeight = Math.round(fontSize * 1.75);
    const totalTextHeight = lines.length * lineHeight;
    const startY = Math.max(pad + 260, (dims.h - totalTextHeight) / 2 - (includeTafsir && shortTafsir ? 70 : 0));

    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0.15, progress01));
    lines.forEach((line, idx) => {
      ctx.fillText(line, dims.w / 2, startY + idx * lineHeight);
    });
    ctx.restore();

    // Optional short Tafsir snippet
    if (includeTafsir && shortTafsir) {
      ctx.fillStyle = tpl.accent;
      ctx.font = '30px "Amiri", "Geeza Pro", serif';
      const tafLines = wrapArabicCanvasText(ctx, `التفسير الميسر: ${shortTafsir}`, maxW).slice(0, 4);
      const tafStartY = Math.min(dims.h - pad - 240, startY + totalTextHeight + 70);
      tafLines.forEach((line, idx) => {
        ctx.fillText(line, dims.w / 2, tafStartY + idx * 46);
      });
    }

    // Quiet footer watermark
    ctx.fillStyle = tpl.accent;
    ctx.font = '26px "Amiri", "Geeza Pro", serif';
    ctx.fillText('أعمالي · القرآن الكريم', dims.w / 2, dims.h - pad - 42);
  };

  useEffect(() => {
    if (section === 'reels' && previewCanvasRef.current) {
      drawReelCanvas(previewCanvasRef.current, 1);
    }
  }, [section, reelText, shortTafsir, includeTafsir, template, ratio, fontSize, reelSurahDetail, reelAyah]);

  const handlePlayRadio = async (station: RadioStation) => {
    setRadioError('');
    const audio = radioAudioRef.current;
    if (!audio) return;

    if (activeRadio?.id === station.id && radioPlaying) {
      audio.pause();
      setRadioPlaying(false);
      return;
    }
    setActiveRadio(station);
    audio.src = station.url;
    try {
      await audio.play();
      setRadioPlaying(true);
      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: station.name,
          artist: 'إذاعات القرآن الكريم — أعمالي',
        });
      }
    } catch {
      setRadioPlaying(false);
      setRadioError('تعذر تشغيل هذا البث المباشر الآن. جرّب إذاعة أخرى أو تحقق من الاتصال.');
    }
  };

  const handleExportPng = () => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    drawReelCanvas(canvas, 1);
    canvas.toBlob(blob => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `aamaly-quran-s${reelSurah}-a${reelAyah}.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setExportStatus('تم تصدير البطاقة القرآنية بدقة عالية (PNG) بنجاح.');
    }, 'image/png');
  };

  const handleExportVideo = async () => {
    const canvas = previewCanvasRef.current;
    if (!canvas || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      setExportStatus('تصدير الفيديو المباشر غير مدعوم في هذا المتصفح. يمكنك تصدير البطاقة كصورة PNG عالية الدقة.');
      return;
    }

    const mime = MediaRecorder.isTypeSupported('video/mp4')
      ? 'video/mp4'
      : MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : '';
    if (!mime) {
      setExportStatus('المتصفح الحالي لا يدعم ترميز الفيديو عبر MediaRecorder. استخدم تصدير صورة PNG.');
      return;
    }

    setExportingVideo(true);
    setExportStatus('جارٍ إنشاء مقطع فيديو قصير (5 ثوانٍ)...');
    try {
      const stream = canvas.captureStream(24);
      const recorder = new MediaRecorder(stream, { mimeType: mime });
      const chunks: Blob[] = [];
      recorder.ondataavailable = e => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        const ext = mime.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(chunks, { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `aamaly-reel-s${reelSurah}-a${reelAyah}.${ext}`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 2000);
        setExportingVideo(false);
        setExportStatus(`تم تصدير المقطع القرآني (${ext.toUpperCase()}) بنجاح.`);
      };

      recorder.start();
      const start = performance.now();
      const durationMs = 5000;
      const tick = (nowTs: number) => {
        const p = Math.min(1, (nowTs - start) / 1400);
        drawReelCanvas(canvas, p);
        if (nowTs - start < durationMs) {
          requestAnimationFrame(tick);
        } else {
          recorder.stop();
        }
      };
      requestAnimationFrame(tick);
    } catch {
      setExportingVideo(false);
      setExportStatus('تعذر إنشاء الفيديو على هذا المتصفح. استخدم تصدير PNG.');
    }
  };

  const filteredRadios = useMemo(() => {
    const q = radioSearch.trim();
    return radios.filter(r => {
      if (radioCategory === 'favorites' && !audioPrefs.favoriteRadioIds.includes(r.id)) return false;
      if (radioCategory !== 'all' && radioCategory !== 'favorites' && r.category !== radioCategory) return false;
      if (q && !r.name.includes(q)) return false;
      return true;
    });
  }, [radios, radioSearch, radioCategory, audioPrefs.favoriteRadioIds]);

  return (
    <div className="prayer-stack">
      <audio
        ref={radioAudioRef}
        onPause={() => setRadioPlaying(false)}
        onPlay={() => setRadioPlaying(true)}
        onError={() => {
          setRadioPlaying(false);
          setRadioError('انقطع البث المباشر لهذه الإذاعة.');
        }}
      />

      <div className="mushaf-underline-tabs" role="tablist" aria-label="الإذاعات والبطاقات">
        <button
          type="button"
          role="tab"
          aria-selected={section === 'radios'}
          className={`mushaf-utab ${section === 'radios' ? 'is-active' : ''}`}
          onClick={() => setSection('radios')}
        >
          <Radio size={14} /> إذاعات القرآن ({radios.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === 'reels'}
          className={`mushaf-utab ${section === 'reels' ? 'is-active' : ''}`}
          onClick={() => setSection('reels')}
        >
          <Film size={14} /> استوديو البطاقات والريلز
        </button>
      </div>

      {section === 'radios' && (
        <>
          {activeRadio && (
            <section className="audio-espresso-player" aria-label="الإذاعة قيد البث">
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
              <div className="audio-espresso-top" style={{ position: 'relative', zIndex: 1 }}>
                <div className="audio-espresso-meta">
                  <h3>{activeRadio.name}</h3>
                  <p>{radioPlaying ? 'بث مباشر يعمل الآن · MP3Quran' : 'الإذاعة متوقفة مؤقتًا'}</p>
                </div>
                <button
                  type="button"
                  className="audio-play-circle"
                  aria-label={radioPlaying ? 'إيقاف البث' : 'تشغيل البث'}
                  onClick={() => handlePlayRadio(activeRadio)}
                >
                  {radioPlaying ? <Pause size={22} /> : <Play size={22} />}
                </button>
              </div>
              {sleepSec > 0 && (
                <p className="audio-sleep-note">
                  <Clock size={12} /> سيتوقف البث بعد {Math.ceil(sleepSec / 60)} دقيقة
                </p>
              )}
            </section>
          )}

          <section className="prayer-panel">
            <div className="prayer-panel-head">
              <div>
                <h4>إذاعات القرآن الكريم المباشرة ({radios.length})</h4>
                <p className="prayer-meta-inline">
                  {activeRadio ? `${radioPlaying ? 'قيد البث الآن' : 'متوقفة'}: ${activeRadio.name}` : 'اختر إذاعة للبدء فورًا'}
                </p>
              </div>
              <select
                aria-label="مؤقت نوم الإذاعة"
                value={Math.ceil(sleepSec / 60)}
                onChange={e => setSleepSec(Number(e.target.value) * 60)}
              >
                <option value={0}>مؤقت النوم: إيقاف</option>
                <option value={15}>15 دقيقة</option>
                <option value={30}>30 دقيقة</option>
                <option value={60}>60 دقيقة</option>
              </select>
            </div>

          {radioError && <div className="prayer-error">{radioError}</div>}

          <div className="prayer-search-row">
            <input
              type="search"
              placeholder="ابحث في الإذاعات (مثال: الحصري، تفسير، أذكار، رقية)..."
              value={radioSearch}
              onChange={e => setRadioSearch(e.target.value)}
            />
          </div>

          <div className="prayer-cat-strip">
            {(
              [
                ['all', 'الكل'],
                ['recitation', 'تلاوات'],
                ['tafsir', 'تفسير'],
                ['adhkar', 'أذكار'],
                ['ruqyah', 'رقية شرعية'],
                ['general', 'منوعة'],
                ['favorites', `المفضلة (${audioPrefs.favoriteRadioIds.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`prayer-seg-btn ${radioCategory === id ? 'is-active' : ''}`}
                onClick={() => setRadioCategory(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {radioLoading ? (
            <div className="prayer-loading">جارٍ تحميل قائمة الإذاعات…</div>
          ) : (
            <div className="prayer-reciter-grid">
              {filteredRadios.slice(0, 90).map(station => {
                const isThisPlaying = activeRadio?.id === station.id && radioPlaying;
                const isFav = audioPrefs.favoriteRadioIds.includes(station.id);
                return (
                  <div key={station.id} className={`prayer-reciter-card ${isThisPlaying ? 'is-active' : ''}`}>
                    <button type="button" className="prayer-reciter-pick" onClick={() => handlePlayRadio(station)}>
                      {isThisPlaying ? <Pause size={16} /> : <Play size={16} />}
                      <div>
                        <strong>{station.name}</strong>
                        <small>{isThisPlaying ? 'بث مباشر يعمل الآن' : 'بث مباشر'}</small>
                      </div>
                    </button>
                    <button
                      type="button"
                      className={`prayer-mini-btn ${isFav ? 'is-fav' : ''}`}
                      aria-label="إضافة للمفضلة"
                      onClick={() =>
                        onUpdateAudioPrefs(prev => ({
                          ...prev,
                          favoriteRadioIds: isFav
                            ? prev.favoriteRadioIds.filter(id => id !== station.id)
                            : [...prev.favoriteRadioIds, station.id],
                        }))
                      }
                    >
                      <Heart size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

            <p className="prayer-honest-note">
              ملاحظة البث المباشر: يدعم التشغيل في الخلفية عبر إعداد AVAudioSession في iOS؛ أما تسجيل البث المستمر في الخلفية
              فيخضع لقيود iOS وشروط حقوق البث للإذاعات ولذلك لم نضف تسجيلًا خلفيًا غير مضمون.
            </p>
          </section>
        </>
      )}

      {section === 'reels' && (
        <section className="prayer-panel">
          <div className="prayer-panel-head">
            <div>
              <h4>استوديو البطاقات والمقاطع القرآنية</h4>
              <p className="prayer-meta-inline">صمّم بطاقة آية عالية الدقة أو مقطع فيديو قصير جاهز للمشاركة</p>
            </div>
          </div>

          <div className="reels-studio-grid">
            <div className="prayer-stack-sm">
              <div className="prayer-form-grid">
                <label className="prayer-field">
                  <span>السورة</span>
                  <select
                    value={reelSurah}
                    onChange={e => {
                      setReelSurah(Number(e.target.value));
                      setReelAyah(1);
                    }}
                  >
                    {surahs.map(s => (
                      <option key={s.number} value={s.number}>
                        {s.number}. {s.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="prayer-field">
                  <span>الآية</span>
                  <select value={reelAyah} onChange={e => setReelAyah(Number(e.target.value))}>
                    {Array.from({ length: reelSurahDetail?.numberOfAyahs || 7 }, (_, i) => i + 1).map(n => (
                      <option key={n} value={n}>
                        آية {n}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="prayer-field">
                  <span>القالب اللوني</span>
                  <select value={template} onChange={e => setTemplate(e.target.value as ReelTemplateId)}>
                    {Object.entries(REEL_TEMPLATES).map(([id, t]) => (
                      <option key={id} value={id}>
                        {t.labelAr}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="prayer-field">
                  <span>المقاس</span>
                  <select value={ratio} onChange={e => setRatio(e.target.value as ReelRatioId)}>
                    {Object.entries(RATIO_DIMS).map(([id, r]) => (
                      <option key={id} value={id}>
                        {r.labelAr}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="prayer-field">
                <span>حجم خط الآية ({fontSize}px)</span>
                <input
                  type="range"
                  min={34}
                  max={74}
                  value={fontSize}
                  onChange={e => setFontSize(Number(e.target.value))}
                />
              </label>

              <label className="prayer-checkbox-row">
                <input
                  type="checkbox"
                  checked={includeTafsir}
                  onChange={e => setIncludeTafsir(e.target.checked)}
                />
                <span>إضافة مقتطف قصير من التفسير الميسر أسفل الآية</span>
              </label>

              <div className="prayer-inline-actions">
                <button type="button" className="prayer-primary-btn" onClick={handleExportPng}>
                  <ImageIcon size={15} />
                  <span>تصدير صورة PNG عالية الدقة</span>
                </button>
                <button
                  type="button"
                  className="prayer-soft-btn"
                  disabled={exportingVideo}
                  onClick={handleExportVideo}
                >
                  <Download size={15} />
                  <span>{exportingVideo ? 'جارٍ التصدير...' : 'تصدير فيديو قصير (5 ثوانٍ)'}</span>
                </button>
              </div>

              {exportStatus && <p className="prayer-status-text">{exportStatus}</p>}
            </div>

            <div className="reels-preview-box">
              <canvas ref={previewCanvasRef} className="reels-preview-canvas" />
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
