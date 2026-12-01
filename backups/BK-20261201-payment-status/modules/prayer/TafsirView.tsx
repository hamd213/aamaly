import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Columns2, Headphones, Save, Search, Trash2 } from 'lucide-react';
import type { TafsirNote } from '../../domain/prayer/types';
import {
  ARABIC_TAFASIR,
  fetchAudioTafsirTabari,
  fetchAyahTafsir,
  fetchSurahDetail,
  fetchSurahList,
  type AudioTafsirSurah,
  type SurahDetail,
  type SurahMeta,
} from '../../domain/prayer/quran-api';

export type TafsirViewProps = {
  initialSurah?: number;
  initialAyah?: number;
  notes: TafsirNote[];
  onSaveNote: (note: TafsirNote) => void;
  onDeleteNote: (id: string) => void;
};

export default function TafsirView({
  initialSurah = 1,
  initialAyah = 1,
  notes,
  onSaveNote,
  onDeleteNote,
}: TafsirViewProps) {
  const [surahs, setSurahs] = useState<SurahMeta[]>([]);
  const [surahNum, setSurahNum] = useState(initialSurah);
  const [ayahNum, setAyahNum] = useState(initialAyah);
  const [surahDetail, setSurahDetail] = useState<SurahDetail | null>(null);

  const [primaryTafsirId, setPrimaryTafsirId] = useState<number>(16); // التفسير الميسر
  const [compareMode, setCompareMode] = useState(false);
  const [secondaryTafsirId, setSecondaryTafsirId] = useState<number>(14); // ابن كثير

  const [primaryText, setPrimaryText] = useState('');
  const [secondaryText, setSecondaryText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searchFilter, setSearchFilter] = useState('');

  // Personal note for active ayah
  const [noteDraft, setNoteDraft] = useState('');

  // Audio tafsir (MP3Quran v3: الخلاصة من تفسير الطبري)
  const [audioTafsirs, setAudioTafsirs] = useState<AudioTafsirSurah[]>([]);

  useEffect(() => {
    setSurahNum(initialSurah);
    setAyahNum(initialAyah);
  }, [initialSurah, initialAyah]);

  useEffect(() => {
    fetchSurahList().then(setSurahs).catch(() => {});
    fetchAudioTafsirTabari().then(setAudioTafsirs).catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchSurahDetail(surahNum)
      .then(detail => {
        if (!cancelled) {
          setSurahDetail(detail);
          setAyahNum(curr => Math.max(1, Math.min(detail.numberOfAyahs, curr)));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [surahNum]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    const tasks = [fetchAyahTafsir(primaryTafsirId, surahNum, ayahNum)];
    if (compareMode) tasks.push(fetchAyahTafsir(secondaryTafsirId, surahNum, ayahNum));

    Promise.all(tasks)
      .then(([first, second]) => {
        if (cancelled) return;
        setPrimaryText(first.text);
        setSecondaryText(second ? second.text : '');
      })
      .catch(() => {
        if (!cancelled) setError('تعذر جلب التفسير حاليًا. تحقق من الاتصال بالإنترنت ثم أعد المحاولة.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [primaryTafsirId, secondaryTafsirId, compareMode, surahNum, ayahNum]);

  const activeAyahObj = useMemo(
    () => surahDetail?.ayahs.find(a => a.numberInSurah === ayahNum) || null,
    [surahDetail, ayahNum],
  );

  const matchingAudioTafsir = useMemo(
    () => audioTafsirs.filter(a => a.surah_id === surahNum).slice(0, 4),
    [audioTafsirs, surahNum],
  );

  const existingNote = useMemo(
    () => notes.find(n => n.surahNumber === surahNum && n.ayahNumber === ayahNum && n.tafsirId === primaryTafsirId),
    [notes, surahNum, ayahNum, primaryTafsirId],
  );

  useEffect(() => {
    setNoteDraft(existingNote?.note || '');
  }, [existingNote]);

  const handleSaveNote = () => {
    const clean = noteDraft.trim();
    if (!clean) return;
    onSaveNote({
      id: existingNote?.id || `tnote-${surahNum}-${ayahNum}-${primaryTafsirId}`,
      surahNumber: surahNum,
      ayahNumber: ayahNum,
      tafsirId: primaryTafsirId,
      note: clean,
      updatedAt: new Date().toISOString(),
    });
  };

  const highlightSearchNote = (text: string): boolean => {
    const q = searchFilter.trim();
    if (!q) return true;
    return text.includes(q);
  };

  return (
    <div className="prayer-stack">
      <section className="prayer-panel">
        <div className="prayer-panel-head">
          <div>
            <h4>التفسير وعلوم القرآن (7 تفاسير عربية موثّقة)</h4>
            <p className="prayer-meta-inline">الميسر · ابن كثير · الطبري · القرطبي · السعدي · الوسيط · البغوي</p>
          </div>
          <button
            type="button"
            className={`prayer-soft-btn ${compareMode ? 'is-active' : ''}`}
            onClick={() => setCompareMode(v => !v)}
          >
            <Columns2 size={14} />
            <span>{compareMode ? 'إلغاء المقارنة' : 'مقارنة تفسيرين'}</span>
          </button>
        </div>

        <div className="prayer-form-grid">
          <label className="prayer-field">
            <span>السورة</span>
            <select
              value={surahNum}
              onChange={e => {
                setSurahNum(Number(e.target.value));
                setAyahNum(1);
              }}
            >
              {(surahs.length > 0 ? surahs : [{ number: surahNum, name: surahDetail?.name || `سورة ${surahNum}`, numberOfAyahs: 7, englishName: '', revelationType: 'Meccan' as const }]).map(s => (
                <option key={s.number} value={s.number}>
                  {s.number}. {s.name}
                </option>
              ))}
            </select>
          </label>

          <label className="prayer-field">
            <span>رقم الآية</span>
            <select value={ayahNum} onChange={e => setAyahNum(Number(e.target.value))}>
              {Array.from({ length: surahDetail?.numberOfAyahs || 7 }, (_, i) => i + 1).map(n => (
                <option key={n} value={n}>
                  آية {n}
                </option>
              ))}
            </select>
          </label>

          <label className="prayer-field">
            <span>التفسير الأساسي</span>
            <select value={primaryTafsirId} onChange={e => setPrimaryTafsirId(Number(e.target.value))}>
              {ARABIC_TAFASIR.map(t => (
                <option key={t.id} value={t.id}>
                  {t.nameAr} — {t.authorAr}
                </option>
              ))}
            </select>
          </label>

          {compareMode && (
            <label className="prayer-field">
              <span>التفسير المقارن</span>
              <select value={secondaryTafsirId} onChange={e => setSecondaryTafsirId(Number(e.target.value))}>
                {ARABIC_TAFASIR.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.nameAr} — {t.authorAr}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {activeAyahObj && (
          <div className="tafsir-ayah-banner">
            <p className="tafsir-ayah-text">
              {activeAyahObj.text} <span>﴿{activeAyahObj.numberInSurah}﴾</span>
            </p>
            <div className="tafsir-ayah-nav">
              <button
                type="button"
                className="prayer-mini-btn"
                disabled={ayahNum <= 1}
                onClick={() => setAyahNum(n => Math.max(1, n - 1))}
              >
                الآية السابقة
              </button>
              <button
                type="button"
                className="prayer-mini-btn"
                disabled={ayahNum >= (surahDetail?.numberOfAyahs || 1)}
                onClick={() => setAyahNum(n => Math.min(surahDetail?.numberOfAyahs || 1, n + 1))}
              >
                الآية التالية
              </button>
            </div>
          </div>
        )}

        <div className="prayer-search-row">
          <Search size={15} />
          <input
            type="search"
            placeholder="تصفية داخل نص التفسير المعروض أو ملاحظاتك..."
            value={searchFilter}
            onChange={e => setSearchFilter(e.target.value)}
          />
        </div>

        {error && <div className="prayer-error">{error}</div>}

        {loading ? (
          <div className="prayer-loading">جارٍ جلب نص التفسير…</div>
        ) : (
          <div className={`tafsir-columns ${compareMode ? 'is-split' : ''}`}>
            <article className="tafsir-body-card">
              <h5>
                <BookOpen size={15} />
                {ARABIC_TAFASIR.find(t => t.id === primaryTafsirId)?.nameAr}
              </h5>
              <p className="tafsir-prose">
                {highlightSearchNote(primaryText) ? primaryText : 'لا تطابق كلمة البحث الحالية نص هذا التفسير.'}
              </p>
            </article>

            {compareMode && (
              <article className="tafsir-body-card">
                <h5>
                  <BookOpen size={15} />
                  {ARABIC_TAFASIR.find(t => t.id === secondaryTafsirId)?.nameAr}
                </h5>
                <p className="tafsir-prose">
                  {highlightSearchNote(secondaryText) ? secondaryText : 'لا تطابق كلمة البحث الحالية نص هذا التفسير.'}
                </p>
              </article>
            )}
          </div>
        )}
      </section>

      {/* Audio Tafsir (MP3Quran v3: الخلاصة من تفسير الطبري) */}
      {matchingAudioTafsir.length > 0 && (
        <section className="prayer-panel">
          <div className="prayer-panel-head">
            <h4>
              <Headphones size={16} /> التفسير الصوتي (الخلاصة من تفسير الطبري — MP3Quran)
            </h4>
          </div>
          <div className="prayer-simple-list">
            {matchingAudioTafsir.map(item => (
              <div key={item.id} className="prayer-audio-tafsir-row">
                <strong>{item.name}</strong>
                <audio controls preload="none" src={item.url} />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Personal Study Notes */}
      <section className="prayer-panel">
        <div className="prayer-panel-head">
          <h4>ملاحظاتي وتدبراتي على هذه الآية</h4>
        </div>
        <div className="prayer-custom-form">
          <textarea
            rows={3}
            placeholder="دوّن فائدة أو تدبرًا شخصيًا حول هذه الآية..."
            value={noteDraft}
            onChange={e => setNoteDraft(e.target.value)}
          />
          <button type="button" className="prayer-primary-btn" onClick={handleSaveNote}>
            <Save size={15} />
            حفظ الملاحظة
          </button>
        </div>

        {notes.length > 0 && (
          <div className="prayer-simple-list">
            {notes.map(n => (
              <div key={n.id} className="prayer-list-row">
                <button
                  type="button"
                  className="prayer-row-main"
                  onClick={() => {
                    setSurahNum(n.surahNumber);
                    setAyahNum(n.ayahNumber);
                    setPrimaryTafsirId(n.tafsirId);
                  }}
                >
                  <strong>
                    سورة {n.surahNumber} · آية {n.ayahNumber}
                  </strong>
                  <p>{n.note}</p>
                </button>
                <button type="button" className="prayer-mini-btn danger" onClick={() => onDeleteNote(n.id)}>
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}

        <p className="prayer-honest-note">
          ملاحظة مصادر: تعتمد التفاسير السبعة هنا على واجهتي Quran.com v4 وAlQuran Cloud المجانيتين والموثّقتين. أما خواطر
          الشيخ الشعراوي فلا تتوفر لها حاليًا واجهة برمجية رسمية مرخصة لإعادة النشر، لذا لم تُضف أي نصوص غير موثقة أو تجريبية.
        </p>
      </section>
    </div>
  );
}
