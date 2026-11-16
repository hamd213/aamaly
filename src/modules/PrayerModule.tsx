import { useEffect, useMemo, useState } from 'react';
import { BellRing, CalendarDays, Clock3, Compass, MapPin, MoonStar, Navigation, RefreshCw, Sunrise, Sun, Sunset } from 'lucide-react';
import './prayer.css';

type PrayerKey = 'Fajr' | 'Dhuhr' | 'Asr' | 'Maghrib' | 'Isha';
type PrayerTime = { key: PrayerKey; ar: string; en: string; time: string; icon: typeof Sunrise };
type TimingsResponse = { data?: { timings?: Record<string, string>; date?: { readable?: string; hijri?: { day?: string; month?: { ar?: string; en?: string }; year?: string } } } };
type DaySchedule = { prayers: PrayerTime[]; hijri: string };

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
async function loadDay(date: Date, latitude: number, longitude: number): Promise<DaySchedule> {
  const dateKey = [String(date.getDate()).padStart(2, '0'), String(date.getMonth() + 1).padStart(2, '0'), date.getFullYear()].join('-');
  const url = new URL(`https://api.aladhan.com/v1/timings/${dateKey}`);
  url.searchParams.set('latitude', String(latitude));
  url.searchParams.set('longitude', String(longitude));
  url.searchParams.set('method', '9');
  const response = await fetch(url.toString());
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
  const [city, setCity] = useState(rtl ? FALLBACK.cityAr : FALLBACK.cityEn);
  const [today, setToday] = useState<DaySchedule | null>(null);
  const [tomorrow, setTomorrow] = useState<DaySchedule | null>(null);
  const [now, setNow] = useState(new Date());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError('');
    const nextDay = new Date(); nextDay.setDate(nextDay.getDate() + 1);
    Promise.all([loadDay(new Date(), coords.latitude, coords.longitude), loadDay(nextDay, coords.latitude, coords.longitude)])
      .then(([a, b]) => { if (!cancelled) { setToday(a); setTomorrow(b); } })
      .catch(() => { if (!cancelled) setError(t('تعذر تحميل مواقيت الصلاة. تحقق من الاتصال بالإنترنت ثم أعد المحاولة.', 'Could not load prayer times. Check your connection and try again.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [coords.latitude, coords.longitude, refreshKey]);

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
  const locate = () => {
    if (!navigator.geolocation) { setError(t('الموقع الجغرافي غير مدعوم على هذا الجهاز.', 'Location is not supported on this device.')); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(position => {
      setCoords({ latitude: position.coords.latitude, longitude: position.coords.longitude });
      setCity(t('موقعي الحالي', 'Current location'));
      setLocating(false);
    }, () => {
      setError(t('لم نتمكن من تحديد موقعك. يمكنك الاستمرار بمواقيت حولي الافتراضية.', 'Location permission was not granted. Hawally defaults remain active.'));
      setLocating(false);
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  };

  return <section className="prayer-module" dir={rtl ? 'rtl' : 'ltr'}>
    <div className="prayer-welcome">
      <div className="prayer-welcome-copy">
        <span className="prayer-kicker">{t('زاد يومك بالطاعة', 'A MOMENT FOR WORSHIP')}</span>
        <h2>{t('مواقيت الصلاة', 'Prayer times')}</h2>
        <p>{t('تابع صلواتك، واجعل وقتك أقرب للسكينة.', 'Keep your day in rhythm with the five daily prayers.')}</p>
        <div className="prayer-location"><MapPin size={14}/><span>{city}</span><button onClick={locate} disabled={locating} aria-label={t('تحديد موقعي','Use my location')}><Navigation size={14}/>{locating ? t('جارٍ التحديد','Locating') : t('تحديث الموقع','Update location')}</button></div>
      </div>
      <div className="prayer-ornament" aria-hidden="true"><span>۞</span></div>
    </div>

    <div className="prayer-next-card">
      <div className="prayer-next-head"><span><Clock3 size={15}/>{t('الصلاة القادمة','NEXT PRAYER')}</span><span className="prayer-live-dot">{t('الوقت الحالي','LOCAL TIME')} · {now.toLocaleTimeString(rtl ? 'ar-KW' : 'en-KW', { hour: '2-digit', minute: '2-digit' })}</span></div>
      {loading ? <div className="prayer-loading">{t('جارٍ تحميل المواقيت…','Loading prayer times…')}</div> : nextPrayer ? <>
        <div className="prayer-next-main"><div><span className="prayer-next-label">{t(nextPrayer.ar, nextPrayer.en)}</span><strong>{nextPrayer.time}</strong><small>{nextPrayer.tomorrow ? t('غدًا','Tomorrow') : t('اليوم','Today')}</small></div><div className="prayer-countdown"><span>{t('متبقي على الأذان','TIME REMAINING')}</span><div>{remaining.map((part, i) => <div className="prayer-count-unit" key={i}><strong>{part}</strong><small>{t(['ساعة','دقيقة','ثانية'][i], ['HRS','MIN','SEC'][i])}</small></div>)}</div></div></div>
        <div className="prayer-progress"><span style={{ width: `${Math.max(0, Math.min(100, 100 - ((nextPrayer.target.getTime() - now.getTime()) / (5 * 60 * 60 * 1000)) * 100))}%` }}/></div>
      </> : <div className="prayer-loading">{t('لا تتوفر بيانات الصلاة حاليًا.','Prayer data is not available right now.')}</div>}
    </div>

    <div className="prayer-section-heading"><div><span>{t('جدول اليوم','TODAY’S SCHEDULE')}</span><h3>{t('الصلوات الخمس','The five daily prayers')}</h3></div><div className="prayer-date"><CalendarDays size={15}/><span>{today?.hijri || now.toLocaleDateString(rtl ? 'ar-KW' : 'en-KW', { day: 'numeric', month: 'long', year: 'numeric' })}</span></div></div>
    {error && <div className="prayer-error" role="alert">{error}<button onClick={() => setRefreshKey(value => value + 1)}><RefreshCw size={14}/>{t('إعادة المحاولة','Try again')}</button></div>}
    <div className="prayer-times-list">
      {(today?.prayers || prayerMeta.map(item => ({ ...item, time: '--:--' }))).map((prayer, index) => {
        const Icon = prayer.icon;
        const isNext = nextPrayer?.key === prayer.key && !nextPrayer.tomorrow;
        const isPassed = atTime(now, prayer.time).getTime() < now.getTime();
        return <article className={'prayer-time-row' + (isNext ? ' is-next' : '') + (isPassed ? ' is-passed' : '')} key={prayer.key}>
          <span className="prayer-time-icon"><Icon size={19}/></span><strong>{t(prayer.ar, prayer.en)}</strong><span className="prayer-time-state">{isNext ? t('القادمة','Up next') : isPassed ? t('تمت','Passed') : t('قادمة','Upcoming')}</span><b>{prayer.time}</b>
        </article>;
      })}
    </div>
    <div className="prayer-bottom-grid">
      <article className="prayer-info-card"><div className="prayer-info-icon"><Compass size={19}/></div><div><strong>{t('اتجاه القبلة','Qibla direction')}</strong><p>{t('أضفناها كخطوة تالية ضمن تطوير الموديول.','Planned as the next addition to this module.')}</p></div></article>
      <article className="prayer-info-card"><div className="prayer-info-icon"><BellRing size={19}/></div><div><strong>{t('تنبيهات الصلاة','Prayer reminders')}</strong><p>{t('سيتم تفعيل التنبيهات بعد ربط صلاحيات الإشعارات على iOS.','Notifications will be enabled after native iOS permission setup.')}</p></div></article>
    </div>
    <p className="prayer-method-note">{t('طريقة الحساب: الكويت (9) · المواقيت حسب الموقع المحدد.', 'Calculation method: Kuwait (9) · Times are based on the selected location.')}</p>
  </section>;
}
