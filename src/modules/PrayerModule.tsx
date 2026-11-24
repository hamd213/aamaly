import { useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { CalendarDays, Clock3, Compass, MapPin, MoonStar, Navigation, RefreshCw, Sunrise, Sun, Sunset } from 'lucide-react';
import './prayer.css';
import { normalizePrayerProgress, PRAYER_PROGRESS_KEY, updatePrayerChecklist, updateTasbihCount } from '../lib/prayer-progress';

type PrayerKey = 'Fajr' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha';
type PrayerTime = { key: PrayerKey; ar: string; en: string; time: string; icon: typeof Sunrise };
type TimingsResponse = { data?: { timings?: Record<string, string>; date?: { readable?: string; hijri?: { day?: string; month?: { ar?: string; en?: string }; year?: string } } } };
type DaySchedule = { prayers: PrayerTime[]; hijri: string };

function readPrayerProgressWithStatus() {
  let progress = normalizePrayerProgress(null);
  let migrated = false;
  try {
    const raw = localStorage.getItem(PRAYER_PROGRESS_KEY);
    progress = normalizePrayerProgress(raw ? JSON.parse(raw) : null);
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('aamaly-prayer-checklist-')) {
        const day = key.slice('aamaly-prayer-checklist-'.length);
        if (!progress.checklists[day]) {
          try {
            const value: unknown = JSON.parse(localStorage.getItem(key) || '[]');
            if (Array.isArray(value)) {
              progress = updatePrayerChecklist(progress, day, value.filter((item): item is string => typeof item === 'string'));
              migrated = true;
            }
          } catch { /* ignore malformed legacy day */ }
        }
      } else if (key.startsWith('aamaly-tasbih-')) {
        const day = key.slice('aamaly-tasbih-'.length);
        if (progress.tasbih[day] === undefined) {
          const value = Number(localStorage.getItem(key));
          if (Number.isFinite(value) && value >= 0) {
            progress = updateTasbihCount(progress, day, value);
            migrated = true;
          }
        }
      }
    }
  } catch { /* Continue with empty progress if local storage is unavailable. */ }
  return { progress, migrated };
}
function readPrayerProgress() {
  return readPrayerProgressWithStatus().progress;
}
function savePrayerProgress(progress: ReturnType<typeof normalizePrayerProgress>) {
  try { localStorage.setItem(PRAYER_PROGRESS_KEY, JSON.stringify(progress)); window.dispatchEvent(new Event('aamaly-workspace-updated')); }
  catch { /* Prayer tracking remains usable for this session when storage is full. */ }
}
const prayerMeta: { key: PrayerKey; ar: string; en: string; icon: typeof Sunrise }[] = [
  { key: 'Fajr', ar: 'الفجر', en: 'Fajr', icon: Sunrise },
  { key: 'Dhuhr', ar: 'الظهر', en: 'Dhuhr', icon: Sun },
  { key: 'Asr', ar: 'العصر', en: 'Asr', icon: Sun },
  { key: 'Maghrib', ar: 'المغرب', en: 'Maghrib', icon: Sunset },
  { key: 'Isha', ar: 'العشاء', en: 'Isha', icon: MoonStar },
];
const FALLBACK = { latitude: 29.3375, longitude: 48.0286, cityAr: 'حولي، الكويت', cityEn: 'Hawally, Kuwait' };

function cleanTime(value?: string) {
  return (value || '--:--').split(' ')[0].slice(0, 5);
}
function atTime(date: Date, time: string) {
  const [hours, minutes] = time.split(':').map(Number);
  const result = new Date(date);
  result.setHours(hours || 0, minutes || 0, 0, 0);
  return result;
}
function countdown(target: Date, now: Date) {
  const total = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return [hours, minutes, seconds].map(v => String(v).padStart(2, '0'));
}

function calculateQiblaAngle(lat: number, lon: number): number {
  const phiK = 21.4225 * Math.PI / 180;
  const lambdaK = 39.8262 * Math.PI / 180;
  const phi = lat * Math.PI / 180;
  const delta = lambdaK - lon * Math.PI / 180;
  const psi = Math.atan2(Math.sin(delta), Math.cos(phi) * Math.tan(phiK) - Math.sin(phi) * Math.cos(delta));
  return Math.round((psi * 180 / Math.PI + 360) % 360);
}
const adhkarSets = {
  morning: [
    { text: 'أصبحنا وأصبح الملك لله', count: 1 },
    { text: 'اللهم بك أصبحنا وبك أمسينا', count: 1 },
    { text: 'سبحان الله وبحمده', count: 100 },
    { text: 'أستغفر الله وأتوب إليه', count: 100 },
  ],
  evening: [
    { text: 'أمسينا وأمسى الملك لله', count: 1 },
    { text: 'اللهم بك أمسينا وبك أصبحنا', count: 1 },
    { text: 'سبحان الله وبحمده', count: 100 },
    { text: 'أستغفر الله وأتوب إليه', count: 100 },
  ],
};

async function loadDay(date: Date, latitude: number, longitude: number): Promise<DaySchedule> {
  const dateKey = [String(date.getDate()).padStart(2, '0'), String(date.getMonth() + 1).padStart(2, '0'), date.getFullYear()].join('-');
  const url = new URL(`https://api.aladhan.com/v1/timings/${dateKey}`);
  url.searchParams.set('latitude', String(latitude));
  url.searchParams.set('longitude', String(longitude));
  url.searchParams.set('method', '9');
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12000);
  let response: Response;
  try {
    response = await fetch(url.toString(), { signal: controller.signal });
  } finally {
    window.clearTimeout(timeout);
  }
  if (!response.ok) throw new Error('Prayer times service unavailable');
  const payload = await response.json() as TimingsResponse;
  const timings = payload.data?.timings;
  if (!timings) throw new Error('Prayer times were not returned');
  const prayers = prayerMeta.map(item => ({ ...item, time: cleanTime(timings[item.key]) }));
  const hijri = [payload.data?.date?.hijri?.day, payload.data?.date?.hijri?.month?.ar, payload.data?.date?.hijri?.year].filter(Boolean).join(' ');
  return { prayers, hijri };
}

export default function PrayerModule({ language = 'ar' }: { language?: 'ar' | 'en' }) {
  const rtl = language === 'ar';
  const t = (ar: string, en: string) => rtl ? ar : en;
  const [coords, setCoords] = useState({ latitude: FALLBACK.latitude, longitude: FALLBACK.longitude });
  const [cityMode, setCityMode] = useState<'default' | 'current'>('default');
  const city = cityMode === 'current' ? t('موقعي الحالي', 'Current location') : (rtl ? FALLBACK.cityAr : FALLBACK.cityEn);
  const [today, setToday] = useState<DaySchedule | null>(null);
  const [tomorrow, setTomorrow] = useState<DaySchedule | null>(null);
  const [now, setNow] = useState(new Date());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const dayKey = [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
  const [completedPrayerData, setCompletedPrayerData] = useState<{ day: string; prayers: string[] }>(() => ({ day: dayKey, prayers: readPrayerProgress().checklists[dayKey] || [] }));
  const completedPrayers = completedPrayerData.day === dayKey ? completedPrayerData.prayers : [];
  const [tasbihType, setTasbihType] = useState('سبحان الله');
  const [tasbihTarget, setTasbihTarget] = useState(33);
  const [tasbihData, setTasbihData] = useState<{ day: string; count: number }>(() => ({ day: dayKey, count: readPrayerProgress().tasbih[dayKey] || 0 }));
  const tasbihCount = tasbihData.day === dayKey ? tasbihData.count : 0;
  useEffect(() => {
    const refreshProgressFromCloud = () => {
      const progress = readPrayerProgress();
      setCompletedPrayerData({ day: dayKey, prayers: progress.checklists[dayKey] || [] });
      setTasbihData({ day: dayKey, count: progress.tasbih[dayKey] || 0 });
    };
    window.addEventListener('aamaly-cloud-data-updated', refreshProgressFromCloud);
    return () => window.removeEventListener('aamaly-cloud-data-updated', refreshProgressFromCloud);
  }, [dayKey]);
  const [adhkarPeriod, setAdhkarPeriod] = useState<'morning' | 'evening'>('morning');
  const [adhkarCounts, setAdhkarCounts] = useState<Record<string, number>>({});
  const qiblaAngle = calculateQiblaAngle(coords.latitude, coords.longitude);
  const togglePrayer = (key: string) => {
    const prayers = completedPrayerData.day === dayKey ? completedPrayerData.prayers : [];
    const updated = prayers.includes(key) ? prayers.filter(item => item !== key) : [...prayers, key];
    savePrayerProgress(updatePrayerChecklist(readPrayerProgress(), dayKey, updated));
    setCompletedPrayerData({ day: dayKey, prayers: updated });
  };
  const setTasbihCount = (next: number | ((current: number) => number)) => {
    const count = typeof next === 'function' ? next(tasbihCount) : next;
    savePrayerProgress(updateTasbihCount(readPrayerProgress(), dayKey, count));
    setTasbihData({ day: dayKey, count });
  };
  const tapTasbih = () => { setTasbihCount(value => value >= tasbihTarget ? 1 : value + 1); if (typeof navigator !== 'undefined') navigator.vibrate?.(15); };
  useEffect(() => { if (completedPrayerData.day !== dayKey) setCompletedPrayerData({ day: dayKey, prayers: readPrayerProgress().checklists[dayKey] || [] }); }, [dayKey, completedPrayerData.day]);
  useEffect(() => { if (tasbihData.day !== dayKey) setTasbihData({ day: dayKey, count: readPrayerProgress().tasbih[dayKey] || 0 }); }, [dayKey, tasbihData.day]);
  useEffect(() => {
    const { progress, migrated } = readPrayerProgressWithStatus();
    if (migrated) savePrayerProgress(progress);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError('');
    const currentDay = new Date();
    const nextDay = new Date(currentDay.getFullYear(), currentDay.getMonth(), currentDay.getDate() + 1);
    Promise.all([loadDay(currentDay, coords.latitude, coords.longitude), loadDay(nextDay, coords.latitude, coords.longitude)])
      .then(([a, b]) => { if (!cancelled) { setToday(a); setTomorrow(b); } })
      .catch(() => { if (!cancelled) setError(t('تعذر تحميل مواقيت الصلاة. تحقق من الاتصال بالإنترنت ثم أعد المحاولة.', 'Could not load prayer times. Check your connection and try again.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [coords.latitude, coords.longitude, refreshKey, dayKey]);

  const nextPrayer = useMemo(() => {
    if (!today) return null;
    for (const prayer of today.prayers) {
      const target = atTime(now, prayer.time);
      if (target.getTime() > now.getTime()) return { ...prayer, target, tomorrow: false };
    }
    if (tomorrow) {
      const fajr = tomorrow.prayers[0];
      const target = atTime(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), fajr.time);
      return { ...fajr, target, tomorrow: true };
    }
    return null;
  }, [today, tomorrow, now]);

  const remaining = nextPrayer ? countdown(nextPrayer.target, now) : ['--', '--', '--'];
  const locate = async () => {
    setLocating(true);
    setError('');
    if (Capacitor.isNativePlatform()) {
      try {
        const perm = await Geolocation.requestPermissions();
        if (perm.location === 'denied' && perm.coarseLocation === 'denied') {
          throw new Error('Location denied');
        }
        const position = await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
        setCoords({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        setCityMode('current');
      } catch {
        setError(t('لم نتمكن من تحديد موقعك. يمكنك الاستمرار بمواقيت حولي الافتراضية.', 'Location permission was not granted. Hawally defaults remain active.'));
      } finally {
        setLocating(false);
      }
      return;
    }
    if (!navigator.geolocation) {
      setError(t('الموقع الجغرافي غير مدعوم على هذا الجهاز.', 'Location is not supported on this device.'));
      setLocating(false);
      return;
    }
    navigator.geolocation.getCurrentPosition(position => {
      setCoords({ latitude: position.coords.latitude, longitude: position.coords.longitude });
      setCityMode('current');
      setLocating(false);
    }, () => {
      setError(t('لم نتمكن من تحديد موقعك. يمكنك الاستمرار بمواقيت حولي الافتراضية.', 'Location permission was not granted. Hawally defaults remain active.'));
      setLocating(false);
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  };

  return <section className="prayer-module" dir={rtl ? 'rtl' : 'ltr'}>
    <header className="prayer-welcome">
      <div className="prayer-welcome-copy">
        <span className="prayer-kicker">{t('مساحة للسكينة والطمأنينة', 'YOUR DAILY MOMENT OF CALM')}</span>
        <h2>{t('الصلاة والعبادات', 'Prayer & worship')}</h2>
        <p>{t('مواقيت يومك في مكان واحد، لتكون أقرب إلى صلاتك.', 'A calmer way to stay connected to your daily prayers.')}</p>
        <div className="prayer-location"><MapPin size={14}/><span>{city}</span><button onClick={locate} disabled={locating} aria-label={t('تحديد موقعي','Use my location')}><Navigation size={14}/>{locating ? t('جارٍ التحديد','Locating') : t('تحديث الموقع','Update location')}</button></div>
      </div>
      <div className="prayer-welcome-meta">
        <span className="prayer-ornament" aria-hidden="true">۞</span>
        <div className="prayer-hijri-date"><CalendarDays size={15}/><span>{today?.hijri || t('التاريخ الهجري','Hijri date')}</span></div>
      </div>
    </header>

    <section className="prayer-next-card">
      <div className="prayer-next-head"><span><Clock3 size={15}/>{t('موعد الصلاة القادمة','UP NEXT')}</span><span className="prayer-live-dot">{t('الوقت الآن','LOCAL TIME')} · {now.toLocaleTimeString(rtl ? 'ar-KW' : 'en-KW', { hour: '2-digit', minute: '2-digit' })}</span></div>
      {loading ? <div className="prayer-loading">{t('جارٍ تحميل مواقيت الصلاة…','Loading prayer times…')}</div> : nextPrayer ? <>
        <div className="prayer-next-main">
          <div className="prayer-next-prayer"><span className="prayer-next-label">{t('استعد للقاء','GET READY FOR')}</span><strong>{t(nextPrayer.ar, nextPrayer.en)}</strong><small>{nextPrayer.tomorrow ? t('غدًا','Tomorrow') : t('اليوم','Today')} · {nextPrayer.time}</small></div>
          <div className="prayer-countdown"><span>{t('الوقت المتبقي للأذان','TIME UNTIL ADHAN')}</span><div>{remaining.map((part, i) => <div className="prayer-count-unit" key={i}><strong>{part}</strong><small>{t(['ساعة','دقيقة','ثانية'][i], ['HRS','MIN','SEC'][i])}</small></div>)}</div></div>
        </div>
        <div className="prayer-progress"><span style={{ width: `${Math.max(0, Math.min(100, 100 - ((nextPrayer.target.getTime() - now.getTime()) / (5 * 60 * 60 * 1000)) * 100))}%` }}/></div>
      </> : <div className="prayer-loading">{t('لا تتوفر بيانات الصلاة حاليًا.','Prayer data is not available right now.')}</div>}
    </section>

    {error && <div className="prayer-error" role="alert"><span>{error}</span><button onClick={() => setRefreshKey(value => value + 1)}><RefreshCw size={14}/>{t('إعادة المحاولة','Try again')}</button></div>}

    <div className="prayer-section-heading"><div><span>{t('مواعيد اليوم','TODAY AT A GLANCE')}</span><h3>{t('الصلوات الخمس','The five daily prayers')}</h3></div><span className="prayer-date">{now.toLocaleDateString(rtl ? 'ar-KW' : 'en-KW', { weekday: 'long', day: 'numeric', month: 'long' })}</span></div>
    <div className="prayer-times-list">
      {(today?.prayers || prayerMeta.map(item => ({ ...item, time: '--:--' }))).map(prayer => {
        const Icon = prayer.icon;
        const isNext = nextPrayer?.key === prayer.key && !nextPrayer.tomorrow;
        const isPassed = prayer.time !== '--:--' && atTime(now, prayer.time).getTime() < now.getTime();
        return <article className={'prayer-time-row' + (isNext ? ' is-next' : '') + (isPassed ? ' is-passed' : '')} key={prayer.key}>
          <span className="prayer-time-icon"><Icon size={20}/></span>
          <span className="prayer-time-copy"><strong>{t(prayer.ar, prayer.en)}</strong><small>{isNext ? t('الصلاة التالية','Up next') : isPassed ? t('تمت الصلاة','Completed') : t('ضمن مواقيت اليوم','Today')}</small></span>
          <b>{prayer.time}</b>
          {isNext && <span className="prayer-current-mark">{t('القادمة','NEXT')}</span>}
        </article>;
      })}
    </div>

    <section className="prayer-tool-section">
      <div className="prayer-section-heading"><div><span>{t('متابعة يومية','DAILY TRACKER')}</span><h3>{t('إنجاز الصلوات','Prayer checklist')}</h3></div><strong className="prayer-completion-count">{completedPrayers.length}/5</strong></div>
      <div className="prayer-checklist-bar">{prayerMeta.map(item => { const done = completedPrayers.includes(item.key); return <button type="button" key={item.key} className={'prayer-check-pill' + (done ? ' done' : '')} aria-pressed={done} onClick={() => togglePrayer(item.key)}><span>{t(item.ar,item.en)}</span><strong>{done ? t('أُدّيت ✓','Done ✓') : t('لم تُؤدَّ','Pending')}</strong></button>; })}</div>
      <div className="prayer-check-progress"><span style={{width: (completedPrayers.length / 5 * 100) + '%'}}/></div>
    </section>
    <section className="prayer-tool-section tasbih-box">
      <div className="prayer-section-heading"><div><span>{t('ذكر وتسبيح','REMEMBRANCE')}</span><h3>{t('المسبحة الإلكترونية','Digital tasbih')}</h3></div></div>
      <select value={tasbihType} onChange={e=>{setTasbihType(e.target.value);setTasbihCount(0);}} aria-label={t('اختر الذكر','Choose dhikr')}><option>سبحان الله</option><option>الحمد لله</option><option>الله أكبر</option><option>أستغفر الله</option><option>لا إله إلا الله</option></select>
      <div className="tasbih-count">{tasbihCount}<small> / {tasbihTarget}</small></div>
      <button type="button" className="tasbih-tap-btn" onClick={tapTasbih} aria-label={t('زيادة العداد','Increment counter')}>＋</button>
      <div className="tasbih-controls"><label>{t('الهدف','Target')} <select value={tasbihTarget} onChange={e=>{setTasbihTarget(Number(e.target.value));setTasbihCount(0);}}><option value={33}>33</option><option value={100}>100</option></select></label><button type="button" onClick={()=>setTasbihCount(0)}>{t('تصفير','Reset')}</button></div>
      <div className="prayer-check-progress"><span style={{width: Math.min(100,tasbihCount/tasbihTarget*100)+'%'}}/></div>
      <strong className="tasbih-selected">{tasbihType}</strong>
    </section>
    <div className="prayer-section-heading prayer-tools-heading"><div><span>{t('أذكار واتجاه القبلة','ADHKAR & QIBLA')}</span><h3>{t('زاد يومك','Daily remembrance')}</h3></div></div>
    <div className="prayer-bottom-grid">
      <article className="adhkar-card"><strong>{t('الأذكار المختصرة','Daily adhkar')}</strong><div className="adhkar-tabs"><button type="button" className={adhkarPeriod==='morning'?'active':''} onClick={()=>setAdhkarPeriod('morning')}>{t('الصباح','Morning')}</button><button type="button" className={adhkarPeriod==='evening'?'active':''} onClick={()=>setAdhkarPeriod('evening')}>{t('المساء','Evening')}</button></div>{adhkarSets[adhkarPeriod].map((item,index)=>{const key=adhkarPeriod+'-'+index;const remainingCount=adhkarCounts[key]??item.count;return <button type="button" className={'adhkar-item'+(remainingCount===0?' done':'')} key={key} disabled={remainingCount===0} onClick={()=>setAdhkarCounts(current=>({...current,[key]:Math.max(0,remainingCount-1)}))}><span>{item.text}</span><b>{remainingCount===0?t('اكتمل ✓','Complete ✓'):remainingCount}</b></button>;})}<button type="button" className="adhkar-reset" onClick={()=>setAdhkarCounts(current=>{const next={...current};adhkarSets[adhkarPeriod].forEach((item,index)=>{next[adhkarPeriod+'-'+index]=item.count;});return next;})}>{t('إعادة عدادات الأذكار','Reset adhkar counters')}</button></article>
      <article className="adhkar-card qibla-card"><div className="prayer-info-icon"><Compass size={20}/></div><strong>{t('اتجاه القبلة','Qibla direction')}</strong><p>{t('زاوية القبلة محسوبة من موقعك الحالي إلى الكعبة المشرفة.','Bearing calculated from your current coordinates to the Kaaba.')}</p><div className="qibla-compass"><span style={{transform:'rotate('+qiblaAngle+'deg)'}}>▲</span></div><strong className="qibla-angle">{qiblaAngle}°</strong><small>{t('من الشمال مع عقارب الساعة','Clockwise from true north')}</small><button type="button" className="prayer-reminder-button" onClick={locate}>{t('تحديث موقعي','Refresh location')}</button></article>
    </div>
    <p className="prayer-method-note">{t('طريقة الحساب: الكويت (9) · المواقيت حسب الموقع المحدد.', 'Calculation method: Kuwait (9) · Times are based on the selected location.')}</p>
  </section>;
}
