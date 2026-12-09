import { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, Play, Plus, RotateCcw, Square, Trash2, Volume2, VolumeX } from 'lucide-react';
import type { AdhkarCategoryId, DhikrItem, VoiceRecordingMeta } from '../../domain/prayer/types';
import { ADHKAR_CATEGORIES, BUILTIN_ADHKAR } from '../../domain/prayer/adhkar-data';
import {
  deleteVoiceRecordingBlob,
  loadVoiceRecordingUrl,
  saveVoiceRecordingBlob,
} from '../../domain/prayer/media-storage';
import {
  POST_PRAYER_TASBIH_SEQUENCE,
  resolveSequentialTasbihState,
} from '../../domain/prayer/prayer-insights';

const TASBIH_PRESETS = [
  'سبحان الله',
  'الحمد لله',
  'الله أكبر',
  'أستغفر الله العظيم',
  'لا إله إلا الله وحده لا شريك له',
  'اللهم صلِّ وسلم على نبينا محمد',
  'لا حول ولا قوة إلا بالله',
];

function getDefaultCategoryByHour(): AdhkarCategoryId {
  const hour = new Date().getHours();
  if (hour < 15) return 'morning';
  if (hour < 21) return 'evening';
  return 'sleep';
}

function playSoftTapTick() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.032);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.035);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 80);
  } catch {
    // Silent fallback if AudioContext is blocked
  }
}

export type AdhkarTasbihViewProps = {
  dayKey: string;
  adhkarCountsToday: Record<string, number>;
  customAdhkar: DhikrItem[];
  voiceRecordings: VoiceRecordingMeta[];
  tasbihCount: number;
  onUpdateDhikrRemaining: (dhikrId: string, remaining: number) => void;
  onResetCategoryCounts: (items: DhikrItem[]) => void;
  onAddCustomDhikr: (item: DhikrItem) => void;
  onDeleteCustomDhikr: (id: string) => void;
  onAddVoiceRecording: (meta: VoiceRecordingMeta) => void;
  onDeleteVoiceRecording: (id: string) => void;
  onUpdateTasbihCount: (next: number | ((current: number) => number)) => void;
};

export default function AdhkarTasbihView({
  adhkarCountsToday,
  customAdhkar,
  voiceRecordings,
  tasbihCount,
  onUpdateDhikrRemaining,
  onResetCategoryCounts,
  onAddCustomDhikr,
  onDeleteCustomDhikr,
  onAddVoiceRecording,
  onDeleteVoiceRecording,
  onUpdateTasbihCount,
}: AdhkarTasbihViewProps) {
  const [category, setCategory] = useState<AdhkarCategoryId>(() => getDefaultCategoryByHour());
  const [newDhikrText, setNewDhikrText] = useState('');
  const [newDhikrCount, setNewDhikrCount] = useState(3);
  const [newDhikrSource, setNewDhikrSource] = useState('');

  // Tactile Tasbih state
  const [tasbihMode, setTasbihMode] = useState<'post_prayer' | 'free'>('post_prayer');
  const [seqCount, setSeqCount] = useState(0);
  const [freeSessionCount, setFreeSessionCount] = useState(0);
  const [roundsCompleted, setRoundsCompleted] = useState(0);
  const [tasbihType, setTasbihType] = useState(TASBIH_PRESETS[0]);
  const [customTasbihText, setCustomTasbihText] = useState('');
  const [tasbihTarget, setTasbihTarget] = useState(33);
  const [soundOn, setSoundOn] = useState(false);

  // Voice recording state
  const [recordingForId, setRecordingForId] = useState<string | null>(null);
  const [recordError, setRecordError] = useState('');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordStartedAtRef = useRef<number>(0);
  const chunksRef = useRef<Blob[]>([]);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach(t => t.stop());
      }
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
      }
    };
  }, []);

  const visibleItems = useMemo(() => {
    if (category === 'custom') return customAdhkar;
    return BUILTIN_ADHKAR.filter(i => i.category === category);
  }, [category, customAdhkar]);

  const completedInCategory = useMemo(
    () =>
      visibleItems.filter(item => {
        const rem = adhkarCountsToday[item.id] ?? item.count;
        return rem === 0;
      }).length,
    [visibleItems, adhkarCountsToday],
  );

  const categoryProgressPct = visibleItems.length > 0
    ? Math.round((completedInCategory / visibleItems.length) * 100)
    : 0;

  const handleAddCustom = () => {
    const trimmed = newDhikrText.trim();
    if (!trimmed) return;
    onAddCustomDhikr({
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      category: 'custom',
      text: trimmed,
      count: Math.max(1, Math.min(1000, newDhikrCount || 1)),
      source: newDhikrSource.trim() || 'ذكر خاص',
      isCustom: true,
    });
    setNewDhikrText('');
    setNewDhikrCount(3);
    setNewDhikrSource('');
  };

  const startRecording = async (dhikr: DhikrItem) => {
    setRecordError('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setRecordError('التسجيل الصوتي غير مدعوم في هذا المتصفح.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : 'audio/webm';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recordStartedAtRef.current = Date.now();

      recorder.ondataavailable = ev => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        mediaStreamRef.current = null;
        const durationSec = Math.max(1, Math.round((Date.now() - recordStartedAtRef.current) / 1000));
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || 'audio/webm' });
        const id = `rec-${Date.now()}`;
        try {
          await saveVoiceRecordingBlob(id, blob, blob.type);
          onAddVoiceRecording({
            id,
            dhikrId: dhikr.id,
            label: dhikr.text.slice(0, 42) + (dhikr.text.length > 42 ? '…' : ''),
            createdAt: new Date().toISOString(),
            durationSec,
            mimeType: blob.type,
          });
        } catch {
          setRecordError('تعذر حفظ التسجيل الصوتي على الجهاز.');
        }
        setRecordingForId(null);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingForId(dhikr.id);
    } catch {
      setRecordError('لم يُمنح إذن الميكروفون. فعّل إذن الميكروفون من إعدادات الجهاز للتسجيل بصوتك.');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const playRecording = async (meta: VoiceRecordingMeta) => {
    setRecordError('');
    if (playingId === meta.id && audioElRef.current) {
      audioElRef.current.pause();
      setPlayingId(null);
      return;
    }
    const url = await loadVoiceRecordingUrl(meta.id, meta.mimeType);
    if (!url) {
      setRecordError('الملف الصوتي غير موجود محليًا على هذا الجهاز (التسجيلات تُحفظ على الجهاز فقط).');
      return;
    }
    if (activeObjectUrlRef.current) URL.revokeObjectURL(activeObjectUrlRef.current);
    activeObjectUrlRef.current = url;

    const audio = new Audio(url);
    audioElRef.current = audio;
    setPlayingId(meta.id);
    audio.onended = () => setPlayingId(null);
    audio.onerror = () => {
      setPlayingId(null);
      setRecordError('تعذر تشغيل هذا التسجيل الصوتي.');
    };
    await audio.play().catch(() => setPlayingId(null));
  };

  const removeRecording = async (id: string) => {
    if (playingId === id && audioElRef.current) {
      audioElRef.current.pause();
      setPlayingId(null);
    }
    await deleteVoiceRecordingBlob(id);
    onDeleteVoiceRecording(id);
  };

  // Sequential post-prayer state
  const seqState = useMemo(() => resolveSequentialTasbihState(seqCount), [seqCount]);

  const handleTapTasbih = () => {
    if (soundOn) playSoftTapTick();
    if (typeof navigator !== 'undefined') navigator.vibrate?.(14);
    onUpdateTasbihCount(current => current + 1);

    if (tasbihMode === 'post_prayer') {
      setSeqCount(prev => {
        if (prev >= 100) return 1;
        const next = prev + 1;
        if (next === 100) {
          setRoundsCompleted(r => r + 1);
          if (typeof navigator !== 'undefined') navigator.vibrate?.([25, 40, 25]);
        }
        return next;
      });
    } else {
      setFreeSessionCount(prev => {
        const next = prev >= tasbihTarget ? 1 : prev + 1;
        if (next === tasbihTarget) {
          setRoundsCompleted(r => r + 1);
          if (typeof navigator !== 'undefined') navigator.vibrate?.([20, 35, 20]);
        }
        return next;
      });
    }
  };

  const handleResetTasbih = () => {
    if (tasbihMode === 'post_prayer') {
      setSeqCount(0);
    } else {
      setFreeSessionCount(0);
    }
  };

  const displayedPhrase =
    tasbihMode === 'post_prayer'
      ? seqState.step.phrase
      : customTasbihText.trim() || tasbihType;

  const ringCount = tasbihMode === 'post_prayer' ? seqState.stepCount : freeSessionCount;
  const ringTarget = tasbihMode === 'post_prayer' ? seqState.step.target : tasbihTarget;
  const ringRadius = 80;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringRatio = ringTarget > 0 ? Math.min(1, ringCount / ringTarget) : 0;
  const ringDashOffset = ringCircumference * (1 - ringRatio);

  return (
    <div className="ps-adhkar-layout">
      {/* Primary Column: Adhkar Library */}
      <section className="prayer-panel">
        <div className="prayer-panel-head">
          <div>
            <h4>الأذكار والأدعية المأثورة</h4>
            <p className="prayer-meta-inline">
              المنجز في هذا القسم: {completedInCategory}/{visibleItems.length} ({categoryProgressPct}%)
            </p>
          </div>
          {visibleItems.length > 0 && (
            <button type="button" className="prayer-soft-btn" onClick={() => onResetCategoryCounts(visibleItems)}>
              <RotateCcw size={14} />
              إعادة العدادات
            </button>
          )}
        </div>

        <div className="prayer-check-progress" aria-label={`نسبة إنجاز الأذكار ${categoryProgressPct}%`}>
          <span style={{ width: `${categoryProgressPct}%` }} />
        </div>

        <div className="mushaf-underline-tabs" role="tablist" aria-label="أقسام الأذكار">
          {ADHKAR_CATEGORIES.map(cat => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={category === cat.id}
              className={`mushaf-utab ${category === cat.id ? 'is-active' : ''}`}
              onClick={() => setCategory(cat.id)}
            >
              {cat.labelAr}
            </button>
          ))}
        </div>

        {recordError && <div className="prayer-error">{recordError}</div>}

        {category === 'custom' && (
          <div className="prayer-custom-form">
            <textarea
              rows={2}
              placeholder="اكتب الذكر أو الدعاء الذي تريد إضافته..."
              value={newDhikrText}
              onChange={e => setNewDhikrText(e.target.value)}
            />
            <div className="prayer-custom-form-row">
              <input
                type="text"
                placeholder="المصدر أو الملاحظة (اختياري)"
                value={newDhikrSource}
                onChange={e => setNewDhikrSource(e.target.value)}
              />
              <label className="prayer-inline-num">
                <span>التكرار</span>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={newDhikrCount}
                  onChange={e => setNewDhikrCount(Math.max(1, Number(e.target.value) || 1))}
                />
              </label>
              <button type="button" className="prayer-primary-btn" onClick={handleAddCustom}>
                <Plus size={15} />
                إضافة
              </button>
            </div>
          </div>
        )}

        <div className="prayer-dhikr-list">
          {visibleItems.length === 0 ? (
            <p className="prayer-empty-note">لا توجد أذكار مخصصة بعد. يمكنك إضافة أذكارك الخاصة من النموذج أعلاه.</p>
          ) : (
            visibleItems.map(item => {
              const remaining = adhkarCountsToday[item.id] ?? item.count;
              const done = remaining === 0;
              const isRecordingThis = recordingForId === item.id;
              const itemRecordings = voiceRecordings.filter(r => r.dhikrId === item.id);

              return (
                <article key={item.id} className={`prayer-dhikr-card ${done ? 'is-done' : ''}`}>
                  <button
                    type="button"
                    className="prayer-dhikr-tap"
                    disabled={done}
                    onClick={() => {
                      onUpdateDhikrRemaining(item.id, Math.max(0, remaining - 1));
                      if (soundOn) playSoftTapTick();
                      if (typeof navigator !== 'undefined') navigator.vibrate?.(10);
                    }}
                  >
                    <p className="prayer-dhikr-text">{item.text}</p>
                    <div className="prayer-dhikr-foot">
                      <span className="prayer-dhikr-source">
                        {item.source || 'ذكر مأثور'}
                        {item.benefit ? ` · ${item.benefit}` : ''}
                      </span>
                      <strong className="prayer-dhikr-counter">
                        {done ? 'اكتمل ✓' : `${remaining} / ${item.count}`}
                      </strong>
                    </div>
                  </button>

                  <div className="prayer-dhikr-tools">
                    {done && (
                      <button
                        type="button"
                        className="prayer-mini-btn"
                        onClick={() => onUpdateDhikrRemaining(item.id, item.count)}
                      >
                        <RotateCcw size={13} />
                        إعادة
                      </button>
                    )}

                    <button
                      type="button"
                      className={`prayer-mini-btn ${isRecordingThis ? 'is-recording' : ''}`}
                      onClick={() => (isRecordingThis ? stopRecording() : startRecording(item))}
                    >
                      {isRecordingThis ? <Square size={13} /> : <Mic size={13} />}
                      <span>{isRecordingThis ? 'إيقاف التسجيل' : 'تسجيل بصوتي'}</span>
                    </button>

                    {itemRecordings.map(rec => (
                      <span key={rec.id} className="prayer-voice-chip">
                        <button type="button" className="prayer-mini-btn" onClick={() => playRecording(rec)}>
                          <Play size={12} />
                          <span>{playingId === rec.id ? 'إيقاف' : `تشغيل (${rec.durationSec}ث)`}</span>
                        </button>
                        <button
                          type="button"
                          className="prayer-mini-btn danger"
                          aria-label="حذف التسجيل الصوتي"
                          onClick={() => removeRecording(rec.id)}
                        >
                          <Trash2 size={12} />
                        </button>
                      </span>
                    ))}

                    {item.isCustom && (
                      <button
                        type="button"
                        className="prayer-mini-btn danger"
                        onClick={() => onDeleteCustomDhikr(item.id)}
                      >
                        <Trash2 size={13} />
                        حذف
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>

      {/* Secondary Column: Royal Emerald & Gold Tactile Ring Tasbih */}
      <section className="ps-emerald-card">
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

        <div className="ps-head" style={{ position: 'relative', zIndex: 1 }}>
          <div>
            <h3>المسبحة الإلكترونية</h3>
            <p className="prayer-meta-inline">
              إجمالي تسبيح اليوم: {tasbihCount.toLocaleString('ar-KW')}
              {roundsCompleted > 0 ? ` · الدورات: ${roundsCompleted}` : ''}
            </p>
          </div>
          <button
            type="button"
            className={`audio-dark-icon-btn ${soundOn ? 'is-active' : ''}`}
            aria-label={soundOn ? 'كتم صوت النقر' : 'تفعيل صوت النقر الهادئ'}
            title={soundOn ? 'كتم صوت النقر' : 'صوت نقر هادئ'}
            onClick={() => setSoundOn(v => !v)}
          >
            {soundOn ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>
        </div>

        <div className="prayer-stack-sm" style={{ position: 'relative', zIndex: 1 }}>
          <div className="prayer-cat-strip" role="tablist" aria-label="نمط التسبيح">
            <button
              type="button"
              role="tab"
              aria-selected={tasbihMode === 'post_prayer'}
              className={`ps-hero-glass-btn ${tasbihMode === 'post_prayer' ? 'is-active' : ''}`}
              style={
                tasbihMode === 'post_prayer'
                  ? { background: 'rgba(226, 190, 114, 0.24)', borderColor: '#ebd088', color: '#fff6df' }
                  : undefined
              }
              onClick={() => setTasbihMode('post_prayer')}
            >
              بعد الصلاة (33/33/33/1)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tasbihMode === 'free'}
              className={`ps-hero-glass-btn ${tasbihMode === 'free' ? 'is-active' : ''}`}
              style={
                tasbihMode === 'free'
                  ? { background: 'rgba(226, 190, 114, 0.24)', borderColor: '#ebd088', color: '#fff6df' }
                  : undefined
              }
              onClick={() => setTasbihMode('free')}
            >
              تسبيح حر
            </button>
          </div>

          {tasbihMode === 'post_prayer' ? (
            <div className="ps-tasbih-steps" aria-label="مراحل تسبيح بعد الصلاة">
              {POST_PRAYER_TASBIH_SEQUENCE.map(step => {
                const isDone = seqState.completedRound || seqState.step.index > step.index;
                const isActive = !seqState.completedRound && seqState.step.index === step.index;
                const shortLabel =
                  step.index === 0
                    ? 'سبحان الله'
                    : step.index === 1
                      ? 'الحمد لله'
                      : step.index === 2
                        ? 'الله أكبر'
                        : 'التهليل';
                return (
                  <div
                    key={step.index}
                    className={`ps-tasbih-step ${isDone ? 'is-done' : isActive ? 'is-active' : ''}`}
                  >
                    {shortLabel} ({step.target})
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="prayer-stack-sm">
              <label className="prayer-field">
                <span>اختر الذكر</span>
                <select
                  value={tasbihType}
                  onChange={e => {
                    setTasbihType(e.target.value);
                    setCustomTasbihText('');
                  }}
                >
                  {TASBIH_PRESETS.map(p => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <label className="prayer-field">
                <span>أو اكتب ذكرًا خاصًا</span>
                <input
                  type="text"
                  placeholder="مثال: سبحان الله وبحمده"
                  value={customTasbihText}
                  onChange={e => setCustomTasbihText(e.target.value)}
                />
              </label>
            </div>
          )}

          <div className="ps-tasbih-stage">
            <p className="ps-tasbih-phrase">{displayedPhrase}</p>

            <button
              type="button"
              className="ps-tasbih-ring-btn"
              onClick={handleTapTasbih}
              aria-label={`زيادة عداد التسبيح: ${displayedPhrase}`}
            >
              <svg className="ps-tasbih-ring-svg" width="192" height="192" viewBox="0 0 192 192" aria-hidden="true">
                <defs>
                  <linearGradient id="tasbihGoldGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#b58d3e" />
                    <stop offset="55%" stopColor="#e7c77a" />
                    <stop offset="100%" stopColor="#fff1c2" />
                  </linearGradient>
                </defs>
                <circle
                  cx="96"
                  cy="96"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(255, 255, 255, 0.16)"
                  strokeWidth="8"
                />
                <circle
                  cx="96"
                  cy="96"
                  r={ringRadius}
                  fill="none"
                  stroke="url(#tasbihGoldGrad)"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringDashOffset}
                  style={{ transition: 'stroke-dashoffset 140ms ease' }}
                />
              </svg>
              <div className="ps-tasbih-ring-center">
                <strong>{ringCount}</strong>
                <small>
                  {tasbihMode === 'post_prayer' && seqState.completedRound
                    ? 'اكتملت المئة ✓'
                    : `من ${ringTarget}`}
                </small>
              </div>
            </button>

            <div className="ps-tasbih-controls">
              {tasbihMode === 'free' && (
                <label className="prayer-inline-num" style={{ color: '#f3dcab' }}>
                  <span>الهدف</span>
                  <select
                    value={tasbihTarget}
                    onChange={e => {
                      setTasbihTarget(Number(e.target.value));
                      setFreeSessionCount(0);
                    }}
                  >
                    <option value={33}>33</option>
                    <option value={99}>99</option>
                    <option value={100}>100</option>
                    <option value={300}>300</option>
                  </select>
                </label>
              )}

              <button type="button" className="ps-hero-glass-btn" onClick={handleResetTasbih}>
                <RotateCcw size={14} />
                <span>تصفير الدورة</span>
              </button>

              {tasbihCount > 0 && (
                <button
                  type="button"
                  className="ps-hero-glass-btn"
                  onClick={() => {
                    onUpdateTasbihCount(0);
                    setSeqCount(0);
                    setFreeSessionCount(0);
                    setRoundsCompleted(0);
                  }}
                >
                  تصفير اليوم
                </button>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
