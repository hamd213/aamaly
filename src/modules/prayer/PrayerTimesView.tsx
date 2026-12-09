import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  BellOff,
  BookOpen,
  CalendarDays,
  Check,
  Clock,
  Compass,
  Flame,
  MapPin,
  MoonStar,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Timer,
  Users,
  Volume2,
} from 'lucide-react';
import type {
  AdhanSoundId,
  CalculationMethodId,
  DayPrayerSchedule,
  ExtendedPrayerKey,
  PrayerCompletionMode,
  PrayerKey,
  PrayerSectionTab,
  PrayerSettings,
  QadaaTrackerData,
} from '../../domain/prayer/types';
import {
  atTime,
  calculateQiblaBearing,
  CALCULATION_METHODS,
  formatCountdownParts,
  PRAYER_CITY_PRESETS,
  PRAYER_LABELS_AR,
  resolveNextPrayer,
} from '../../domain/prayer/prayer-times-service';
import {
  sendTestPrayerNotification,
  syncPrayerNotifications,
  type NotificationScheduleResult,
} from '../../domain/prayer/notifications-service';
import {
  computePrayerStreak,
  computeSacredDayWindows,
  computeSolarArcProgress,
  FARDH_PRAYER_KEYS,
  FRIDAY_SUNNAH_ITEMS,
  getArabicCardinalDirection,
  getDailyAyahReflection,
  getHijriParts,
  getIqamaTime,
  getTodayFastingGuidance,
  getUpcomingIslamicEvents,
  resolveActiveIqamaWindow,
  summarizeQadaa,
} from '../../domain/prayer/prayer-insights';

const ICON_BY_PRAYER: Record<ExtendedPrayerKey, typeof Sunrise> = {
  Fajr: Sunrise,
  Sunrise: Sunrise,
  Dhuhr: Sun,
  Asr: Sun,
  Maghrib: Sunset,
  Isha: MoonStar,
};

function playCalmPreviewChime(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const notes = [440, 554.37, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.22;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.11, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.6);
    });
  } catch {
    // Ignore audio context restrictions
  }
}

export type PrayerTimesViewProps = {
  now: Date;
  settings: PrayerSettings;
  today: DayPrayerSchedule | null;
  tomorrow: DayPrayerSchedule | null;
  monthSchedule: DayPrayerSchedule[];
  loading: boolean;
  locating: boolean;
  error: string;
  completedPrayers: string[];
  prayerModesToday: Partial<Record<PrayerKey, PrayerCompletionMode>>;
  fardhByDay: Record<string, string[]>;
  qadaa: QadaaTrackerData;
  fridaySunnahDone: string[];
  onLocateGps: () => void;
  onRefresh: () => void;
  onUpdateSettings: (updater: (prev: PrayerSettings) => PrayerSettings) => void;
  onSetPrayerMode: (key: PrayerKey, mode: PrayerCompletionMode | null) => void;
  onToggleFridaySunnah: (itemId: string) => void;
  onOpenSurahAyah: (surah: number, ayah?: number) => void;
  onOpenTafsir: (surah: number, ayah: number) => void;
  onJumpTab: (tab: PrayerSectionTab) => void;
};

export default function PrayerTimesView({
  now,
  settings,
  today,
  tomorrow,
  monthSchedule,
  loading,
  locating,
  error,
  completedPrayers,
  prayerModesToday,
  fardhByDay,
  qadaa,
  fridaySunnahDone,
  onLocateGps,
  onRefresh,
  onUpdateSettings,
  onSetPrayerMode,
  onToggleFridaySunnah,
  onOpenSurahAyah,
  onOpenTafsir,
  onJumpTab,
}: PrayerTimesViewProps) {
  const [activeDrawer, setActiveDrawer] = useState<'none' | 'settings' | 'notifications' | 'monthly'>('none');
  const [selectedPrayerKey, setSelectedPrayerKey] = useState<PrayerKey | null>(null);
  const [notifStatus, setNotifStatus] = useState<string>('');
  const [notifBusy, setNotifBusy] = useState(false);

  const nextPrayer = useMemo(() => resolveNextPrayer(today, tomorrow, now), [today, tomorrow, now]);
  const activeIqama = useMemo(
    () => resolveActiveIqamaWindow(today, now, settings.iqamaMinutes),
    [today, now, settings.iqamaMinutes],
  );
  const solarArcPct = useMemo(() => computeSolarArcProgress(today, now), [today, now]);
  const sacredWindows = useMemo(() => computeSacredDayWindows(today, now), [today, now]);
  const qiblaBearing = useMemo(
    () => calculateQiblaBearing(settings.latitude, settings.longitude),
    [settings.latitude, settings.longitude],
  );
  const qiblaCardinal = useMemo(() => getArabicCardinalDirection(qiblaBearing), [qiblaBearing]);

  const daySignature = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const dailyAyah = useMemo(() => getDailyAyahReflection(now), [daySignature]);
  const fastingGuidance = useMemo(() => getTodayFastingGuidance(now), [daySignature]);
  const upcomingEvents = useMemo(() => getUpcomingIslamicEvents(now, 4), [daySignature]);
  const streak = useMemo(() => computePrayerStreak(fardhByDay, now), [fardhByDay, daySignature]);
  const qadaaSummary = useMemo(() => summarizeQadaa(qadaa), [qadaa]);

  const remaining = nextPrayer
    ? formatCountdownParts(nextPrayer.target, now)
    : (['--', '--', '--'] as [string, string, string]);

  // Compute circular arc sweep for the next prayer countdown (0.12..0.95 of a 260-degree golden arc)
  const dialProgress = useMemo(() => {
    if (!nextPrayer) return 0.35;
    const remainSec = Math.max(0, (nextPrayer.target.getTime() - now.getTime()) / 1000);
    const windowSec = 6 * 3600;
    const ratio = 1 - Math.min(1, remainSec / windowSec);
    return Math.max(0.12, Math.min(0.96, ratio));
  }, [nextPrayer, now]);

  // SVG circular gauge geometry (260° arc opening at the bottom, starting at 140° clockwise)
  const dialRadius = 96;
  const dialCx = 116;
  const dialCy = 116;
  const startAngleDeg = -220;
  const totalSweepDeg = 260;
  const polarToCartesian = (cx: number, cy: number, r: number, angleDeg: number) => {
    const rad = (angleDeg * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
  };
  const describeArc = (cx: number, cy: number, r: number, startDeg: number, endDeg: number) => {
    const start = polarToCartesian(cx, cy, r, startDeg);
    const end = polarToCartesian(cx, cy, r, endDeg);
    const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  };
  const trackPath = describeArc(dialCx, dialCy, dialRadius, startAngleDeg, startAngleDeg + totalSweepDeg);
  const activeEndDeg = startAngleDeg + totalSweepDeg * dialProgress;
  const activeArcPath = describeArc(dialCx, dialCy, dialRadius, startAngleDeg, activeEndDeg);
  const knobPos = polarToCartesian(dialCx, dialCy, dialRadius, activeEndDeg);

  // Active prayer for the compact check-in strip below the 3x2 grid
  const focusedPrayerKey: PrayerKey = useMemo(() => {
    if (selectedPrayerKey) return selectedPrayerKey;
    if (nextPrayer && nextPrayer.entry.isFardh) return nextPrayer.entry.key as PrayerKey;
    return 'Fajr';
  }, [selectedPrayerKey, nextPrayer]);

  const focusedPrayerEntry = useMemo(
    () => today?.entries.find(e => e.key === focusedPrayerKey) || null,
    [today, focusedPrayerKey],
  );
  const focusedPrayerMode: PrayerCompletionMode | null = completedPrayers.includes(focusedPrayerKey)
    ? prayerModesToday[focusedPrayerKey] || 'ontime'
    : null;

  const jamaahTodayCount = FARDH_PRAYER_KEYS.filter(
    k => completedPrayers.includes(k) && prayerModesToday[k] === 'jamaah',
  ).length;

  const ringRadius = 34;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - completedPrayers.length / 5);

  const toggleDrawer = (target: 'settings' | 'notifications' | 'monthly') => {
    setActiveDrawer(prev => (prev === target ? 'none' : target));
  };

  const applyNotificationSync = async (nextSettings: PrayerSettings) => {
    setNotifBusy(true);
    try {
      const result: NotificationScheduleResult = await syncPrayerNotifications(nextSettings, 5);
      setNotifStatus(result.note);
    } catch {
      setNotifStatus('تعذر تحديث جدولة الإشعارات حاليًا.');
    } finally {
      setNotifBusy(false);
    }
  };

  const handleToggleNotifications = async () => {
    const nextNotif = { ...settings.notifications, enabled: !settings.notifications.enabled };
    const nextSettings: PrayerSettings = { ...settings, notifications: nextNotif };
    onUpdateSettings(() => nextSettings);
    await applyNotificationSync(nextSettings);
  };

  const handleTestNotification = async () => {
    setNotifBusy(true);
    try {
      playCalmPreviewChime();
      const ok = await sendTestPrayerNotification(settings.cityNameAr, settings.notifications.sound);
      setNotifStatus(ok ? 'تم إرسال تنبيه تجريبي بنجاح.' : 'تم تشغيل نغمة المعاينة؛ تحقق من إذن الإشعارات للتنبيه النظامي.');
    } finally {
      setNotifBusy(false);
    }
  };

  const iqamaMinStr = activeIqama ? String(Math.floor(activeIqama.remainingSec / 60)).padStart(2, '0') : '00';
  const iqamaSecStr = activeIqama ? String(activeIqama.remainingSec % 60).padStart(2, '0') : '00';
  const rawShortCity = settings.cityNameAr.split('،')[0]?.trim() || settings.cityNameAr;
  const shortCity = rawShortCity === 'موقعي الجغرافي الحالي' ? 'موقعي الحالي' : rawShortCity;
  const gregorianShortLabel = now.toLocaleDateString('ar-KW', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  const NextPrayerIcon = nextPrayer ? ICON_BY_PRAYER[nextPrayer.entry.key] : Sunrise;

  return (
    <div className="prayer-stack">
      {/* =====================================================================
          ROYAL EMERALD & BURNISHED GOLD HERO SANCTUARY CARD
          ===================================================================== */}
      <section className="ps-hero">
        {/* Intricate Islamic Geometric Mandala Watermark */}
        <svg className="ps-hero-mandala" viewBox="0 0 240 240" fill="none" aria-hidden="true">
          <circle cx="120" cy="120" r="108" stroke="currentColor" strokeWidth="1" strokeDasharray="3 4" />
          <circle cx="120" cy="120" r="88" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="120" cy="120" r="64" stroke="currentColor" strokeWidth="1" />
          {Array.from({ length: 12 }, (_, idx) => {
            const angle = idx * 30;
            return (
              <g key={angle} transform={`rotate(${angle} 120 120)`}>
                <path
                  d="M120 14 C132 38 136 56 120 74 C104 56 108 38 120 14 Z"
                  stroke="currentColor"
                  strokeWidth="1.1"
                />
                <circle cx="120" cy="40" r="3" stroke="currentColor" strokeWidth="1" />
              </g>
            );
          })}
        </svg>

        <div className="ps-hero-grid">
          {/* Right Side (RTL): Title, Hijri Date + City, GPS, Next Prayer & Qibla */}
          <div className="ps-hero-info">
            <div className="ps-hero-brand">
              <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
                <path
                  d="M14 4 L14 7 M14 7 C9.5 9.5 7 13 7 17.5 L7 23 L21 23 L21 17.5 C21 13 18.5 9.5 14 7 Z"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path d="M4 23 L24 23 M11.5 23 L11.5 18.5 C11.5 17 12.6 16 14 16 C15.4 16 16.5 17 16.5 18.5 L16.5 23" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
              <h2>الصلاة والعبادات</h2>
            </div>

            <div className="ps-hero-date-row">
              <CalendarDays size={14} />
              <span>{today?.hijriDate || 'التاريخ الهجري'}</span>
              <span aria-hidden="true">·</span>
              <span>{shortCity}</span>
              {fastingGuidance.badgeAr && (
                <>
                  <span aria-hidden="true">·</span>
                  <span style={{ color: '#f4d68c', fontWeight: 700 }}>{fastingGuidance.badgeAr}</span>
                </>
              )}
            </div>

            <button
              type="button"
              className="ps-hero-glass-btn"
              onClick={onLocateGps}
              disabled={locating}
            >
              <MapPin size={14} />
              <span>{locating ? 'جارٍ تحديد الموقع...' : 'تحديث الموقع'}</span>
              <RefreshCw size={13} />
            </button>

            <div className="ps-hero-next-inline">
              <NextPrayerIcon size={18} />
              <span>
                {nextPrayer ? `صلاة ${nextPrayer.entry.ar} القادمة` : 'مواقيت الصلاة اليوم'}
              </span>
            </div>

            <button
              type="button"
              className="ps-hero-qibla-btn"
              onClick={() => onJumpTab('qibla')}
            >
              <span className="ps-hero-qibla-icon" aria-hidden="true">
                <Compass size={16} />
              </span>
              <span>
                القبلة: {qiblaBearing}° {qiblaCardinal}
              </span>
            </button>
          </div>

          {/* Left Side (RTL): Luminous Golden Circular Countdown Arc */}
          <div className="ps-hero-dial-wrap">
            <svg className="ps-hero-dial-svg" viewBox="0 0 232 232" aria-hidden="true">
              <defs>
                <linearGradient id="psGoldArcGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#b58d3e" />
                  <stop offset="55%" stopColor="#e7c77a" />
                  <stop offset="100%" stopColor="#fff1c2" />
                </linearGradient>
                <filter id="psGoldGlow" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="3.5" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              {/* Background arc track */}
              <path
                d={trackPath}
                fill="none"
                stroke="rgba(255, 255, 255, 0.14)"
                strokeWidth="9"
                strokeLinecap="round"
              />
              {/* Luminous golden active arc */}
              <path
                d={activeArcPath}
                fill="none"
                stroke="url(#psGoldArcGrad)"
                strokeWidth="9"
                strokeLinecap="round"
                filter="url(#psGoldGlow)"
              />
              {/* Glowing golden pearl knob at tip */}
              <circle
                cx={knobPos.x}
                cy={knobPos.y}
                r="7.5"
                fill="#fff4d0"
                stroke="#d6ae58"
                strokeWidth="3"
                filter="url(#psGoldGlow)"
              />
            </svg>

            <div className="ps-hero-dial-inner">
              {loading && !today ? (
                <strong className="ps-dial-prayer-name">…</strong>
              ) : nextPrayer ? (
                <>
                  <strong className="ps-dial-prayer-name">صلاة {nextPrayer.entry.ar}</strong>
                  <span className="ps-dial-prayer-time">
                    {nextPrayer.isTomorrow ? 'غدًا' : 'اليوم'} · {nextPrayer.entry.time}
                  </span>
                  <div className="ps-dial-clock-box">
                    <strong className="ps-dial-digits">
                      {remaining[0]} : {remaining[1]} : {remaining[2]}
                    </strong>
                    <div className="ps-dial-units">
                      <span>ثانية</span>
                      <span>دقيقة</span>
                      <span>ساعة</span>
                    </div>
                  </div>
                  <span className="ps-dial-caption">الوقت المتبقي للأذان</span>
                </>
              ) : (
                <span className="ps-dial-prayer-time">لا تتوفر بيانات</span>
              )}
            </div>
          </div>
        </div>

        {/* Live Post-Adhan Iqama Countdown (appears automatically between Adhan and Iqama) */}
        {activeIqama && (
          <div className="ps-iqama-live" role="status" aria-live="polite">
            <div>
              <strong>الوقت بين الأذان والإقامة — صلاة {activeIqama.ar}</strong>
              <div>
                <span>
                  الأذان {activeIqama.adhanTime} · الإقامة {activeIqama.iqamaTime} · الدعاء بين الأذان والإقامة لا يُرد
                </span>
              </div>
            </div>
            <strong className="ps-iqama-timer">
              {iqamaMinStr}:{iqamaSecStr}
            </strong>
          </div>
        )}

        {/* Bottom Luminous Golden Timeline Bar with 6 Prayer Milestone Dots */}
        <div className="ps-hero-timeline">
          <div
            className="ps-hero-bar-shell"
            aria-label={`تقدم اليوم من الفجر حتى العشاء ${solarArcPct}%`}
          >
            <div className="ps-hero-bar-bg">
              <div className="ps-hero-bar-fill" style={{ width: `${Math.max(6, solarArcPct)}%` }} />
              <div className="ps-hero-bar-dots" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
                <span />
                <span />
              </div>
              <span
                className="ps-hero-bar-knob"
                style={{ insetInlineStart: `${Math.max(4, Math.min(96, solarArcPct))}%` }}
                aria-hidden="true"
              />
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="prayer-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={onRefresh}>
            <RefreshCw size={14} />
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* =====================================================================
          3-BUTTON ACTION ROW DIRECTLY BELOW HERO
          ===================================================================== */}
      <div className="ps-tools-strip">
        <button
          type="button"
          className={`prayer-action-btn ${activeDrawer === 'settings' ? 'is-active' : ''}`}
          onClick={() => toggleDrawer('settings')}
        >
          <SlidersHorizontal size={15} />
          <span>المدينة وطريقة الحساب</span>
        </button>

        <button
          type="button"
          className={`prayer-action-btn ${activeDrawer === 'notifications' ? 'is-active' : ''}`}
          onClick={() => toggleDrawer('notifications')}
        >
          {settings.notifications.enabled ? <Bell size={15} /> : <BellOff size={15} />}
          <span>تنبيهات الأذان</span>
        </button>

        <button
          type="button"
          className={`prayer-action-btn ${activeDrawer === 'monthly' ? 'is-active' : ''}`}
          onClick={() => toggleDrawer('monthly')}
        >
          <CalendarDays size={15} />
          <span>الجدول الشهري</span>
        </button>
      </div>

      {/* Settings Drawer: City + Method + Madhab + Iqama Offsets + Minute Adjustments */}
      {activeDrawer === 'settings' && (
        <section className="ps-card">
          <div className="ps-head">
            <div>
              <h4>إعدادات المواقيت والإقامة</h4>
              <p className="ps-meta">تُحفظ تلقائيًا وتُزامن مع حسابك وويدجت iOS</p>
            </div>
            <button type="button" className="prayer-soft-btn" onClick={onRefresh}>
              <RefreshCw size={14} />
              <span>تحديث المواقيت</span>
            </button>
          </div>

          <div className="prayer-form-grid">
            <label className="prayer-field">
              <span>المدينة</span>
              <select
                value={settings.locationMode === 'gps' ? '__gps__' : settings.cityId}
                onChange={e => {
                  const val = e.target.value;
                  if (val === '__gps__') {
                    onLocateGps();
                    return;
                  }
                  const preset = PRAYER_CITY_PRESETS.find(c => c.id === val);
                  if (!preset) return;
                  onUpdateSettings(prev => ({
                    ...prev,
                    locationMode: 'preset',
                    cityId: preset.id,
                    cityNameAr: `${preset.nameAr}، ${preset.countryAr}`,
                    latitude: preset.latitude,
                    longitude: preset.longitude,
                    method: preset.defaultMethod,
                  }));
                }}
              >
                <option value="__gps__">موقعي الجغرافي الحالي (GPS)</option>
                {PRAYER_CITY_PRESETS.map(c => (
                  <option key={c.id} value={c.id}>
                    {c.nameAr} — {c.countryAr}
                  </option>
                ))}
              </select>
            </label>

            <label className="prayer-field">
              <span>طريقة الحساب</span>
              <select
                value={settings.method}
                onChange={e =>
                  onUpdateSettings(prev => ({
                    ...prev,
                    method: e.target.value as CalculationMethodId,
                  }))
                }
              >
                {CALCULATION_METHODS.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.labelAr}
                  </option>
                ))}
              </select>
            </label>

            <label className="prayer-field">
              <span>مذهب صلاة العصر</span>
              <select
                value={settings.madhab}
                onChange={e =>
                  onUpdateSettings(prev => ({
                    ...prev,
                    madhab: e.target.value === 'hanafi' ? 'hanafi' : 'shafi',
                  }))
                }
              >
                <option value="shafi">الجمهور (الشافعي / المالكي / الحنبلي)</option>
                <option value="hanafi">الحنفي</option>
              </select>
            </label>
          </div>

          <div>
            <span className="prayer-sub-label">مدة الإقامة بعد الأذان (بالدقائق — لتشغيل مؤقت الإقامة)</span>
            <div className="prayer-adjustments-grid is-five">
              {FARDH_PRAYER_KEYS.map(key => (
                <label key={key} className="prayer-adj-item">
                  <span>{PRAYER_LABELS_AR[key]}</span>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={settings.iqamaMinutes[key] ?? 15}
                    onChange={e => {
                      const val = Math.max(0, Math.min(60, Number(e.target.value) || 0));
                      onUpdateSettings(prev => ({
                        ...prev,
                        iqamaMinutes: { ...prev.iqamaMinutes, [key]: val },
                      }));
                    }}
                  />
                </label>
              ))}
            </div>
          </div>

          <div>
            <span className="prayer-sub-label">التعديل اليدوي لمواعيد الأذان (±60 دقيقة)</span>
            <div className="prayer-adjustments-grid">
              {(['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'] as ExtendedPrayerKey[]).map(key => (
                <label key={key} className="prayer-adj-item">
                  <span>{PRAYER_LABELS_AR[key]}</span>
                  <input
                    type="number"
                    min={-60}
                    max={60}
                    value={settings.adjustments[key] || 0}
                    onChange={e => {
                      const val = Math.max(-60, Math.min(60, Number(e.target.value) || 0));
                      onUpdateSettings(prev => ({
                        ...prev,
                        adjustments: { ...prev.adjustments, [key]: val },
                      }));
                    }}
                  />
                </label>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Notifications Drawer */}
      {activeDrawer === 'notifications' && (
        <section className="ps-card">
          <div className="ps-head">
            <div>
              <h4>تنبيهات الصلاة والأذان</h4>
              <p className="ps-meta">جدولة تلقائية للـ 5 أيام القادمة لكل صلاة مفعّلة</p>
            </div>
            <button
              type="button"
              className={`prayer-primary-btn ${settings.notifications.enabled ? 'is-enabled' : ''}`}
              disabled={notifBusy}
              onClick={handleToggleNotifications}
            >
              {settings.notifications.enabled ? 'إيقاف التنبيهات' : 'تفعيل تنبيهات الصلاة'}
            </button>
          </div>

          <div className="prayer-form-grid">
            <label className="prayer-field">
              <span>تنبيه الاستعداد قبل الأذان</span>
              <select
                value={settings.notifications.preAdhanMinutes}
                onChange={async e => {
                  const pre = Number(e.target.value) as 0 | 5 | 10 | 15 | 30;
                  const next = {
                    ...settings,
                    notifications: { ...settings.notifications, preAdhanMinutes: pre },
                  };
                  onUpdateSettings(() => next);
                  if (next.notifications.enabled) await applyNotificationSync(next);
                }}
              >
                <option value={0}>بدون تنبيه مسبق</option>
                <option value={5}>قبل الأذان بـ 5 دقائق</option>
                <option value={10}>قبل الأذان بـ 10 دقائق</option>
                <option value={15}>قبل الأذان بـ 15 دقيقة</option>
                <option value={30}>قبل الأذان بـ 30 دقيقة</option>
              </select>
            </label>

            <label className="prayer-field">
              <span>صوت التنبيه</span>
              <select
                value={settings.notifications.sound}
                onChange={async e => {
                  const sound = e.target.value as AdhanSoundId;
                  const next = {
                    ...settings,
                    notifications: { ...settings.notifications, sound },
                  };
                  onUpdateSettings(() => next);
                  if (next.notifications.enabled) await applyNotificationSync(next);
                }}
              >
                <option value="default">نغمة النظام الافتراضية</option>
                <option value="adhan_makkah">أذان مكة المكرمة</option>
                <option value="adhan_madinah">أذان المدينة المنورة</option>
                <option value="silent_visual">إشعار مرئي صامت</option>
              </select>
            </label>
          </div>

          <div className="prayer-notif-toggles">
            {FARDH_PRAYER_KEYS.map(key => {
              const active = settings.notifications.perPrayer[key];
              return (
                <button
                  key={key}
                  type="button"
                  className={`prayer-toggle-btn ${active ? 'is-on' : ''}`}
                  aria-pressed={active}
                  onClick={async () => {
                    const next: PrayerSettings = {
                      ...settings,
                      notifications: {
                        ...settings.notifications,
                        perPrayer: { ...settings.notifications.perPrayer, [key]: !active },
                      },
                    };
                    onUpdateSettings(() => next);
                    if (next.notifications.enabled) await applyNotificationSync(next);
                  }}
                >
                  {PRAYER_LABELS_AR[key]} {active ? '✓' : ''}
                </button>
              );
            })}
          </div>

          <div className="prayer-panel-foot">
            <button type="button" className="prayer-soft-btn" disabled={notifBusy} onClick={handleTestNotification}>
              <Volume2 size={14} />
              <span>تجربة التنبيه والصوت الآن</span>
            </button>
            {notifStatus && <span className="prayer-status-text">{notifStatus}</span>}
          </div>

          <p className="prayer-honest-note">
            ملاحظة نظام iOS: يلتزم صوت الإشعار المحلي بمفتاح الوضع الصامت ومستوى صوت الجهاز (بحد أقصى 30 ثانية للمقطع
            الصوتي).
          </p>
        </section>
      )}

      {/* Monthly Schedule Drawer with White Days (13, 14, 15 Hijri) highlighted */}
      {activeDrawer === 'monthly' && monthSchedule.length > 0 && (
        <section className="ps-card">
          <div className="ps-head">
            <div>
              <h4>الجدول الشهري لمواقيت الصلاة ({settings.cityNameAr})</h4>
              <p className="ps-meta">
                {monthSchedule.length} يومًا · الأيام البيض (13–15 هجري) مميزة باللون الذهبي · متاح دون إنترنت
              </p>
            </div>
          </div>

          <div className="prayer-month-table-wrap">
            <table className="prayer-month-table">
              <thead>
                <tr>
                  <th>اليوم</th>
                  <th>الهجري</th>
                  <th>الفجر</th>
                  <th>الشروق</th>
                  <th>الظهر</th>
                  <th>العصر</th>
                  <th>المغرب</th>
                  <th>العشاء</th>
                </tr>
              </thead>
              <tbody>
                {monthSchedule.map(day => {
                  const isToday = day.dateKey === today?.dateKey;
                  const [y, m, d] = day.dateKey.split('-').map(Number);
                  const hParts = getHijriParts(new Date(y, m - 1, d));
                  const isWhiteDay = hParts.day === 13 || hParts.day === 14 || hParts.day === 15;
                  const byKey = Object.fromEntries(day.entries.map(e => [e.key, e.time]));
                  return (
                    <tr
                      key={day.dateKey}
                      className={`${isToday ? 'is-today-row' : ''} ${isWhiteDay ? 'is-white-day' : ''}`}
                    >
                      <td>
                        {day.dateKey.slice(8)}
                        {isWhiteDay ? ' ☽' : ''}
                      </td>
                      <td>{day.hijriDate}</td>
                      <td>{byKey.Fajr}</td>
                      <td>{byKey.Sunrise}</td>
                      <td>{byKey.Dhuhr}</td>
                      <td>{byKey.Asr}</td>
                      <td>{byKey.Maghrib}</td>
                      <td>{byKey.Isha}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* =====================================================================
          "مواعيد اليوم" — HORIZONTAL-SPLIT 3x2 PRAYER CARDS + FLOATING GOLD BADGE
          ===================================================================== */}
      <section className="ps-times-section" aria-label="مواعيد الصلاة اليوم">
        <div className="ps-times-head">
          <h3>مواعيد اليوم</h3>
          <span className="ps-times-date">
            <span>{gregorianShortLabel}</span>
            <span className="ps-times-date-sep" aria-hidden="true">|</span>
            <span>{shortCity}</span>
          </span>
        </div>

        <div className="ps-times-grid">
          {(today?.entries || []).map(entry => {
            const Icon = ICON_BY_PRAYER[entry.key];
            const isNext = nextPrayer?.entry.key === entry.key && !nextPrayer.isTomorrow;
            const isDone = entry.isFardh && completedPrayers.includes(entry.key);
            const activeMode: PrayerCompletionMode | null = isDone
              ? prayerModesToday[entry.key as PrayerKey] || 'ontime'
              : null;
            const isSelected = entry.isFardh && selectedPrayerKey === entry.key;
            const isPassed = entry.time !== '--:--' && atTime(now, entry.time).getTime() < now.getTime();
            const showQuickModes = entry.isFardh && (isNext || isSelected);

            const subLabel = !entry.isFardh
              ? 'وقت الشروق'
              : activeMode === 'jamaah'
                ? 'أُدّيت جماعة ✓'
                : activeMode === 'ontime'
                  ? 'في الوقت ✓'
                  : activeMode === 'qadaa'
                    ? 'أُدّيت قضاءً ✓'
                    : isPassed
                      ? 'مضى الأذان'
                      : 'ضمن مواقيت اليوم';

            return (
              <div
                key={entry.key}
                role={entry.isFardh ? 'button' : undefined}
                tabIndex={entry.isFardh ? 0 : undefined}
                className={`ps-time-tile ${isNext ? 'is-next' : ''} ${isDone ? 'is-done' : ''} ${isSelected && !isNext ? 'is-selected' : ''}`}
                onClick={() => {
                  if (entry.isFardh) {
                    setSelectedPrayerKey(prev => (prev === entry.key ? null : (entry.key as PrayerKey)));
                  }
                }}
                onKeyDown={e => {
                  if (entry.isFardh && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    setSelectedPrayerKey(prev => (prev === entry.key ? null : (entry.key as PrayerKey)));
                  }
                }}
              >
                {isNext && <span className="ps-time-tile-badge">الصلاة القادمة</span>}
                <div className="ps-time-tile-row">
                  <div className="ps-time-tile-top">
                    <span className="ps-time-tile-icon" aria-hidden="true">
                      <Icon size={16} />
                    </span>
                    <span className="ps-time-tile-name">{entry.ar}</span>
                  </div>
                  <strong className="ps-time-tile-clock">{entry.time}</strong>
                </div>

                {showQuickModes ? (
                  <div className="ps-time-tile-modes" onClick={e => e.stopPropagation()}>
                    {(
                      [
                        ['jamaah', 'جماعة'],
                        ['ontime', 'في الوقت'],
                        ['qadaa', 'قضاء'],
                      ] as const
                    ).map(([modeId, modeLabel], idx) => {
                      const chosen = activeMode === modeId;
                      return (
                        <span key={modeId} className="ps-tile-mode-wrap">
                          {idx > 0 && <span className="ps-tile-mode-dot" aria-hidden="true">·</span>}
                          <button
                            type="button"
                            className={`ps-tile-mode-btn ${chosen ? 'is-active' : ''}`}
                            aria-pressed={chosen}
                            onClick={() => onSetPrayerMode(entry.key as PrayerKey, chosen ? null : modeId)}
                          >
                            {modeLabel}
                          </button>
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <span className="ps-time-tile-sub">{subLabel}</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Sleek Interactive Check-in Bar (opens when user taps any Fardh prayer tile) */}
        {selectedPrayerKey && focusedPrayerEntry && (
          <div className="ps-checkin-bar">
            <div className="ps-checkin-info">
              <strong>تسجيل صلاة {focusedPrayerEntry.ar}</strong>
              <span>
                الأذان {focusedPrayerEntry.time} · الإقامة{' '}
                {getIqamaTime(focusedPrayerEntry.time, focusedPrayerKey, settings.iqamaMinutes)} · المنجز اليوم:{' '}
                {completedPrayers.length}/5
              </span>
            </div>

            <div className="ps-prayer-mode-group" role="group" aria-label={`تسجيل أداء صلاة ${focusedPrayerEntry.ar}`}>
              {(
                [
                  ['jamaah', 'جماعة'],
                  ['ontime', 'في الوقت'],
                  ['qadaa', 'قضاء'],
                ] as const
              ).map(([modeId, modeLabel]) => {
                const selected = focusedPrayerMode === modeId;
                return (
                  <button
                    key={modeId}
                    type="button"
                    className={`ps-mode-btn ${selected ? `is-active is-${modeId}` : ''}`}
                    aria-pressed={selected}
                    onClick={() => onSetPrayerMode(focusedPrayerKey, selected ? null : modeId)}
                  >
                    {modeLabel}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* =====================================================================
          ORNAMENTAL NIGHT & DUHA STRIP
          ===================================================================== */}
      {sacredWindows && (
        <div className="ps-night-banner" role="region" aria-label="أوقات الليل والضحى">
          <MoonStar size={15} />
          <span>منتصف الليل الشرعي · {sacredWindows.midnight}</span>
          <span className="ps-night-sep" aria-hidden="true">|</span>
          <span>بداية الثلث الأخير · {sacredWindows.lastThird}</span>
          <span className="ps-night-sep" aria-hidden="true">|</span>
          <span>الضحى: {sacredWindows.duhaStart} - {sacredWindows.duhaEnd}</span>
        </div>
      )}

      {/* Active Sacred or Prohibited Window Guidance */}
      {sacredWindows?.activeSpecialWindow && (
        <div
          className={`ps-active-window-bar ${sacredWindows.activeSpecialWindow.tone === 'caution' ? 'is-caution' : ''}`}
        >
          <div>
            <strong>{sacredWindows.activeSpecialWindow.titleAr}</strong>
            <p>{sacredWindows.activeSpecialWindow.detailAr}</p>
          </div>
          <Clock size={18} />
        </div>
      )}

      {/* =====================================================================
          EDITORIAL PRAYER WIDGET CARDS (Matches Reference Full-Width Rhythm)
          ===================================================================== */}
      <div className="ps-widgets-stack">
        {/* 1. Progress Ring + Streak + Qadaa Summary */}
        <section className="ps-card ps-streak-card">
          <div className="ps-head">
            <div>
              <h4>المتابعة وسلسلة الالتزام</h4>
              <p className="ps-meta">إحصاءات هادئة تعينك على الثبات اليومي</p>
            </div>
          </div>

          <div className="ps-progress-overview">
            <div className="ps-ring-wrap" aria-label={`أتممت ${completedPrayers.length} من 5 صلوات اليوم`}>
              <svg width="84" height="84" viewBox="0 0 84 84">
                <circle
                  cx="42"
                  cy="42"
                  r={ringRadius}
                  fill="none"
                  stroke="var(--ps-ring-track)"
                  strokeWidth="6.5"
                />
                <circle
                  cx="42"
                  cy="42"
                  r={ringRadius}
                  fill="none"
                  stroke="var(--ps-brass)"
                  strokeWidth="6.5"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <div className="ps-ring-label">
                <strong>{completedPrayers.length}/5</strong>
                <small>صلوات اليوم</small>
              </div>
            </div>

            <div className="ps-streak-copy">
              <span className="ps-streak-badge">
                <Flame size={14} />
                <span>
                  سلسلة الالتزام: {streak.currentStreak} {streak.currentStreak === 1 ? 'يوم' : 'أيام'}
                </span>
              </span>
              <p className="ps-streak-hint">
                {completedPrayers.length === 5
                  ? 'أتممت صلواتك الخمس اليوم — تقبّل الله منك'
                  : completedPrayers.length === 0
                    ? 'اضغط على أي صلاة لتسجيل أدائها'
                    : `تبقّى ${5 - completedPrayers.length} صلوات لإتمام فروض اليوم`}
              </p>
            </div>
          </div>

          <div className="ps-streak-footer">
            <div className="ps-streak-stats">
              <span className="ps-streak-stat">
                <Users size={14} />
                <span>جماعة اليوم: {jamaahTodayCount}</span>
              </span>
              <span className="ps-streak-sep" aria-hidden="true">|</span>
              <span className="ps-streak-stat">
                <Timer size={14} />
                <span>متبقي للقضاء: {qadaaSummary.totalRemaining}</span>
              </span>
              <span className="ps-streak-sep" aria-hidden="true">|</span>
              <span className="ps-streak-stat">
                <Clock size={14} />
                <span>أتم قضاؤها: {qadaa.completedTotal}</span>
              </span>
            </div>

            <button
              type="button"
              className="ps-outline-pill-btn"
              onClick={() => onJumpTab('tracker')}
            >
              <span>القضاء والعبادات</span>
              <ArrowLeft size={14} />
            </button>
          </div>
        </section>

        {/* 2. Daily Ayah Reflection Card with Subtle Islamic Filigree Corners */}
        <section className="ps-card ps-ayah-card">
          <svg className="ps-ayah-filigree is-start" viewBox="0 0 84 160" fill="none" aria-hidden="true">
            <path d="M6 6 H72 M6 6 V154 M6 154 H72" stroke="currentColor" strokeWidth="1.1" />
            <path d="M16 16 C36 16 44 32 44 48 C44 64 26 70 16 80 C26 90 44 96 44 112 C44 128 36 144 16 144" stroke="currentColor" strokeWidth="1" />
            <circle cx="28" cy="48" r="7" stroke="currentColor" strokeWidth="0.9" />
            <circle cx="28" cy="112" r="7" stroke="currentColor" strokeWidth="0.9" />
            <circle cx="16" cy="80" r="4" stroke="currentColor" strokeWidth="0.9" />
          </svg>
          <svg className="ps-ayah-filigree is-end" viewBox="0 0 84 160" fill="none" aria-hidden="true">
            <path d="M78 6 H12 M78 6 V154 M78 154 H12" stroke="currentColor" strokeWidth="1.1" />
            <path d="M68 16 C48 16 40 32 40 48 C40 64 58 70 68 80 C58 90 40 96 40 112 C40 128 48 144 68 144" stroke="currentColor" strokeWidth="1" />
            <circle cx="56" cy="48" r="7" stroke="currentColor" strokeWidth="0.9" />
            <circle cx="56" cy="112" r="7" stroke="currentColor" strokeWidth="0.9" />
            <circle cx="68" cy="80" r="4" stroke="currentColor" strokeWidth="0.9" />
          </svg>

          <div className="ps-ayah-inner">
            <div className="ps-ayah-head">
              <h4>وقفة تدبر لليوم</h4>
              <span className="ps-ayah-dot" aria-hidden="true">·</span>
              <span className="ps-ayah-ref">
                {dailyAyah.surahName}: آية {dailyAyah.ayahNumber}
              </span>
            </div>

            <p className="ps-ayah-quote">﴿ {dailyAyah.text} ﴾</p>
            <p className="ps-ayah-reflection">{dailyAyah.reflectionAr}</p>

            <div className="ps-ayah-actions">
              <button
                type="button"
                className="ps-outline-pill-btn"
                onClick={() => onOpenSurahAyah(dailyAyah.surahNumber, dailyAyah.ayahNumber)}
              >
                <BookOpen size={14} />
                <span>قراءة في المصحف</span>
              </button>
              <button
                type="button"
                className="ps-outline-pill-btn"
                onClick={() => onOpenTafsir(dailyAyah.surahNumber, dailyAyah.ayahNumber)}
              >
                <Search size={14} />
                <span>التفسير</span>
              </button>
            </div>
          </div>
        </section>

        {/* 3. Upcoming Islamic Occasions & White Days — Horizontal Card Carousel */}
        <section className="ps-card ps-events-card">
          <div className="ps-head">
            <div>
              <h4>المناسبات والأيام الفاضلة القادمة</h4>
              <p className="ps-meta">
                <CalendarDays size={13} />
                <span>تقويم أم القرى الهجري</span>
              </p>
            </div>
          </div>

          <div className="ps-events-carousel">
            {upcomingEvents.map(ev => (
              <article key={ev.id} className="ps-event-card">
                <div className="ps-event-card-copy">
                  <strong>{ev.titleAr}</strong>
                  <small>
                    {ev.subtitleAr} · {ev.gregorianShort}
                  </small>
                </div>
                <span className="ps-event-pill">
                  {ev.daysUntil === 0
                    ? 'اليوم'
                    : ev.daysUntil === 1
                      ? 'غدًا'
                      : `بعد ${ev.daysUntil} يوماً`}
                </span>
              </article>
            ))}
          </div>
        </section>

        {/* 4. Friday Sunnah Interactive Card with Top Progress Bar */}
        <section className="ps-card ps-sunnah-card">
          <div className="ps-sunnah-head">
            <h4>سنن يوم الجمعة المبارك</h4>
            <div className="ps-sunnah-progress-track" aria-hidden="true">
              <span
                style={{
                  width: `${Math.round((fridaySunnahDone.length / FRIDAY_SUNNAH_ITEMS.length) * 100)}%`,
                }}
              />
            </div>
            <span className="ps-sunnah-counter">
              المنجز: {fridaySunnahDone.length}/{FRIDAY_SUNNAH_ITEMS.length}
            </span>
          </div>

          <div className="ps-sunnah-list">
            {FRIDAY_SUNNAH_ITEMS.map(item => {
              const done = fridaySunnahDone.includes(item.id);
              return (
                <div key={item.id} className={`ps-sunnah-item ${done ? 'is-done' : ''}`}>
                  <button
                    type="button"
                    className="ps-sunnah-toggle"
                    aria-pressed={done}
                    onClick={() => onToggleFridaySunnah(item.id)}
                  >
                    <span className="ps-sunnah-check" aria-hidden="true">
                      <Check size={13} strokeWidth={2.8} />
                    </span>
                    <div>
                      <strong>{item.labelAr}</strong>
                      <small>{item.hintAr}</small>
                    </div>
                  </button>

                  {item.actionType === 'kahf' && (
                    <button
                      type="button"
                      className="ps-outline-pill-btn is-sm"
                      onClick={() => onOpenSurahAyah(18, 1)}
                    >
                      <BookOpen size={13} />
                      <span>الكهف</span>
                    </button>
                  )}
                  {item.actionType === 'tasbih' && (
                    <button
                      type="button"
                      className="ps-outline-pill-btn is-sm"
                      onClick={() => onJumpTab('adhkar')}
                    >
                      <Sparkles size={13} />
                      <span>السبحة</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
