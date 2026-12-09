import { useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Flame,
  MapPin,
  MoonStar,
  Navigation,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Sunrise,
  Sunset,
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
  getDailyAyahReflection,
  getHijriParts,
  getIqamaTime,
  getTodayFastingGuidance,
  getUpcomingIslamicEvents,
  resolveActiveIqamaWindow,
  resolveSkyPhase,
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
  const [showFridayPreview, setShowFridayPreview] = useState(false);
  const [notifStatus, setNotifStatus] = useState<string>('');
  const [notifBusy, setNotifBusy] = useState(false);

  const nextPrayer = useMemo(() => resolveNextPrayer(today, tomorrow, now), [today, tomorrow, now]);
  const activeIqama = useMemo(
    () => resolveActiveIqamaWindow(today, now, settings.iqamaMinutes),
    [today, now, settings.iqamaMinutes],
  );
  const skyPhase = useMemo(() => resolveSkyPhase(today, now), [today, now]);
  const solarArcPct = useMemo(() => computeSolarArcProgress(today, now), [today, now]);
  const sacredWindows = useMemo(() => computeSacredDayWindows(today, now), [today, now]);

  const daySignature = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  const dailyAyah = useMemo(() => getDailyAyahReflection(now), [daySignature]);
  const fastingGuidance = useMemo(() => getTodayFastingGuidance(now), [daySignature]);
  const upcomingEvents = useMemo(() => getUpcomingIslamicEvents(now, 4), [daySignature]);
  const streak = useMemo(() => computePrayerStreak(fardhByDay, now), [fardhByDay, daySignature]);
  const qadaaSummary = useMemo(() => summarizeQadaa(qadaa), [qadaa]);

  const remaining = nextPrayer
    ? formatCountdownParts(nextPrayer.target, now)
    : (['--', '--', '--'] as [string, string, string]);
  const currentMethodLabel = CALCULATION_METHODS.find(m => m.id === settings.method)?.labelAr || 'الكويت';

  const jamaahTodayCount = FARDH_PRAYER_KEYS.filter(
    k => completedPrayers.includes(k) && prayerModesToday[k] === 'jamaah',
  ).length;

  const ringRadius = 31;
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

  const fajrTime = today?.entries.find(e => e.key === 'Fajr')?.time || '--:--';
  const dhuhrTime = today?.entries.find(e => e.key === 'Dhuhr')?.time || '--:--';
  const ishaTime = today?.entries.find(e => e.key === 'Isha')?.time || '--:--';

  const iqamaMinStr = activeIqama ? String(Math.floor(activeIqama.remainingSec / 60)).padStart(2, '0') : '00';
  const iqamaSecStr = activeIqama ? String(activeIqama.remainingSec % 60).padStart(2, '0') : '00';

  const showFridayCard = fastingGuidance.isFriday || showFridayPreview;

  return (
    <div className="prayer-stack">
      {/* =====================================================================
          LIVING SKY-PHASE SANCTUARY HERO
          ===================================================================== */}
      <section className={`ps-hero phase-${skyPhase}`}>
        <svg className="ps-hero-arch" viewBox="0 0 200 200" fill="none" aria-hidden="true">
          <path
            d="M100 18 C142 44 166 76 166 130 L166 184 L34 184 L34 130 C34 76 58 44 100 18 Z"
            stroke="currentColor"
            strokeWidth="2.5"
          />
          <path
            d="M100 38 C132 58 150 84 150 130 L150 170 L50 170 L50 130 C50 84 68 58 100 38 Z"
            stroke="currentColor"
            strokeWidth="1.5"
          />
        </svg>

        <div className="ps-hero-top">
          <div className="ps-hero-context">
            <span className="ps-hero-eyebrow">
              <span>{today?.hijriDate || 'التاريخ الهجري'}</span>
              {fastingGuidance.badgeAr && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{fastingGuidance.badgeAr}</span>
                </>
              )}
            </span>

            <h2 className="ps-hero-title">
              {today?.gregorianLabel ||
                now.toLocaleDateString('ar-KW', { weekday: 'long', day: 'numeric', month: 'long' })}
            </h2>

            <div className="ps-hero-meta-row">
              <MapPin size={14} />
              <span>{settings.cityNameAr}</span>
              <span aria-hidden="true">·</span>
              <span>{currentMethodLabel}</span>
              <span aria-hidden="true">·</span>
              <span>{today?.source === 'offline-adhan' ? 'حساب فلكي محلي' : 'مواقيت محدّثة'}</span>
            </div>

            <div className="ps-hero-actions">
              <button
                type="button"
                className="ps-hero-ghost-btn"
                onClick={onLocateGps}
                disabled={locating}
              >
                <Navigation size={14} />
                <span>{locating ? 'جارٍ التحديد...' : 'تحديث موقعي'}</span>
              </button>

              <button
                type="button"
                className="ps-hero-ghost-btn"
                onClick={() => onJumpTab('qibla')}
              >
                <Compass size={14} />
                <span>اتجاه القبلة</span>
              </button>
            </div>
          </div>

          <div className="ps-hero-countdown-panel">
            <span className="ps-hero-next-label">الصلاة القادمة</span>
            {loading && !today ? (
              <strong className="ps-hero-next-name">…</strong>
            ) : nextPrayer ? (
              <>
                <strong className="ps-hero-next-name">{nextPrayer.entry.ar}</strong>
                <span className="ps-hero-next-time">
                  {nextPrayer.isTomorrow ? 'غدًا' : 'اليوم'} · الأذان {nextPrayer.entry.time} · الإقامة{' '}
                  {getIqamaTime(nextPrayer.entry.time, nextPrayer.entry.key as PrayerKey, settings.iqamaMinutes)}
                </span>
                <strong className="ps-countdown-digits">
                  {remaining[0]} : {remaining[1]} : {remaining[2]}
                </strong>
                <span className="ps-countdown-caption">ساعة : دقيقة : ثانية متبقية للأذان</span>
              </>
            ) : (
              <span className="ps-hero-next-time">لا تتوفر بيانات حاليًا</span>
            )}
          </div>
        </div>

        {/* Live Post-Adhan Iqama Countdown (appears automatically between Adhan and Iqama) */}
        {activeIqama && (
          <div className="ps-iqama-live" role="status" aria-live="polite">
            <div>
              <strong>الوقت بين الأذان والإقامة — صلاة {activeIqama.ar}</strong>
              <div>
                <span>
                  الأذان {activeIqama.adhanTime} · الإقامة المتوقعة {activeIqama.iqamaTime} · الدعاء بين الأذان والإقامة لا يُرد
                </span>
              </div>
            </div>
            <strong className="ps-iqama-timer">
              {iqamaMinStr}:{iqamaSecStr}
            </strong>
          </div>
        )}

        {/* Solar Day Progress Timeline */}
        <div className="ps-solar-track">
          <div
            className="ps-solar-bar"
            aria-label={`تقدم اليوم من الفجر حتى العشاء ${solarArcPct}%`}
          >
            <span className="ps-solar-fill" style={{ width: `${solarArcPct}%` }} />
          </div>
          <div className="ps-solar-labels">
            <span>الفجر {fajrTime}</span>
            <span>الظهر {dhuhrTime}</span>
            <span>العشاء {ishaTime}</span>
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
          TOOLS BAR & COLLAPSIBLE DRAWERS
          ===================================================================== */}
      <div className="ps-tools-strip">
        <button
          type="button"
          className={`prayer-action-btn ${activeDrawer === 'settings' ? 'is-active' : ''}`}
          onClick={() => toggleDrawer('settings')}
        >
          <SlidersHorizontal size={15} />
          <span>المدينة والحساب والإقامة</span>
          {activeDrawer === 'settings' ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        <button
          type="button"
          className={`prayer-action-btn ${activeDrawer === 'notifications' ? 'is-active' : ''}`}
          onClick={() => toggleDrawer('notifications')}
        >
          {settings.notifications.enabled ? <Bell size={15} /> : <BellOff size={15} />}
          <span>تنبيهات الأذان</span>
          {activeDrawer === 'notifications' ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        <button
          type="button"
          className={`prayer-action-btn ${activeDrawer === 'monthly' ? 'is-active' : ''}`}
          onClick={() => toggleDrawer('monthly')}
        >
          <CalendarDays size={15} />
          <span>الجدول الشهري والأيام البيض</span>
          {activeDrawer === 'monthly' ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>

        {!fastingGuidance.isFriday && (
          <button
            type="button"
            className={`prayer-action-btn ${showFridayPreview ? 'is-active' : ''}`}
            onClick={() => setShowFridayPreview(v => !v)}
          >
            <span>سنن الجمعة</span>
          </button>
        )}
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
          2-COLUMN DESKTOP SANCTUARY HUB
          ===================================================================== */}
      <div className="ps-hub-grid">
        {/* PRIMARY COLUMN: Unified Prayer Schedule + Quality Check-in + Sacred Windows */}
        <div className="ps-hub-primary">
          <section className="ps-card ps-card-flush">
            <div className="ps-card-body" style={{ paddingBottom: 12 }}>
              <div className="ps-head">
                <div>
                  <h3>مواقيت اليوم وسجل الأداء</h3>
                  <p className="ps-meta">
                    اضغط على حالة الأداء لتسجيل كل صلاة (جماعة · في الوقت · قضاء)
                  </p>
                </div>
                <span className="ps-meta">
                  المنجز اليوم: <strong>{completedPrayers.length}/5</strong>
                </span>
              </div>
            </div>

            <div className="ps-schedule-list">
              {(today?.entries || []).map(entry => {
                const Icon = ICON_BY_PRAYER[entry.key];
                const isNext = nextPrayer?.entry.key === entry.key && !nextPrayer.isTomorrow;
                const isPassed = entry.time !== '--:--' && atTime(now, entry.time).getTime() < now.getTime();
                const isDone = entry.isFardh && completedPrayers.includes(entry.key);
                const activeMode: PrayerCompletionMode | null = isDone
                  ? prayerModesToday[entry.key as PrayerKey] || 'ontime'
                  : null;
                const iqamaStr = entry.isFardh
                  ? getIqamaTime(entry.time, entry.key as PrayerKey, settings.iqamaMinutes)
                  : null;

                return (
                  <article
                    key={entry.key}
                    className={`ps-prayer-row ${isNext ? 'is-next' : ''} ${!entry.isFardh ? 'is-sunrise' : ''}`}
                  >
                    <span className="ps-prayer-row-icon" aria-hidden="true">
                      <Icon size={18} />
                    </span>

                    <div className="ps-prayer-row-info">
                      <strong className="ps-prayer-row-name">{entry.ar}</strong>
                      <span className="ps-prayer-row-sub">
                        {isNext
                          ? 'الصلاة القادمة'
                          : !entry.isFardh
                            ? `بداية الضحى ${sacredWindows?.duhaStart || ''}`
                            : activeMode === 'jamaah'
                              ? 'أُدّيت جماعة'
                              : activeMode === 'ontime'
                                ? 'أُدّيت في الوقت'
                                : activeMode === 'qadaa'
                                  ? 'أُدّيت قضاءً'
                                  : isPassed
                                    ? 'مضى وقت الأذان'
                                    : 'ضمن مواقيت اليوم'}
                      </span>
                    </div>

                    <div className="ps-prayer-row-times">
                      <b className="ps-prayer-adhan">{entry.time}</b>
                      {iqamaStr && <span className="ps-prayer-iqama">إقامة {iqamaStr}</span>}
                    </div>

                    {entry.isFardh ? (
                      <div className="ps-prayer-mode-group" role="group" aria-label={`تسجيل صلاة ${entry.ar}`}>
                        {(
                          [
                            ['jamaah', 'جماعة'],
                            ['ontime', 'في الوقت'],
                            ['qadaa', 'قضاء'],
                          ] as const
                        ).map(([modeId, modeLabel]) => {
                          const selected = activeMode === modeId;
                          return (
                            <button
                              key={modeId}
                              type="button"
                              className={`ps-mode-btn ${selected ? `is-active is-${modeId}` : ''}`}
                              aria-pressed={selected}
                              onClick={() =>
                                onSetPrayerMode(entry.key as PrayerKey, selected ? null : modeId)
                              }
                            >
                              {modeLabel}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <span className="ps-meta">شروق الشمس</span>
                    )}
                  </article>
                );
              })}
            </div>

            {/* Integrated Sacred Times Band: Duha + Midnight + Last Third */}
            {sacredWindows && (
              <div className="ps-windows-band">
                <div className="ps-window-cell">
                  <span>نافذة صلاة الضحى</span>
                  <strong>
                    {sacredWindows.duhaStart} – {sacredWindows.duhaEnd}
                  </strong>
                </div>
                <div className="ps-window-cell">
                  <span>منتصف الليل الشرعي</span>
                  <strong>{sacredWindows.midnight}</strong>
                </div>
                <div className="ps-window-cell">
                  <span>بداية الثلث الأخير (قيام الليل)</span>
                  <strong>{sacredWindows.lastThird}</strong>
                </div>
              </div>
            )}
          </section>
        </div>

        {/* SECONDARY COLUMN: Progress & Streak + Friday Sunnah + Daily Ayah + Upcoming Events */}
        <div className="ps-hub-secondary">
          {/* Today's Progress Ring + Streak + Qadaa Summary */}
          <section className="ps-card">
            <div className="ps-head">
              <div>
                <h4>المتابعة وسلسلة الالتزام</h4>
                <p className="ps-meta">إحصاءات هادئة تعينك على الثبات اليومي</p>
              </div>
              <button
                type="button"
                className="prayer-mini-btn"
                onClick={() => onJumpTab('tracker')}
              >
                القضاء والعبادات
              </button>
            </div>

            <div className="ps-progress-overview">
              <div className="ps-ring-wrap" aria-label={`أتممت ${completedPrayers.length} من 5 صلوات اليوم`}>
                <svg width="76" height="76" viewBox="0 0 76 76">
                  <circle
                    cx="38"
                    cy="38"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--ps-soft)"
                    strokeWidth="6"
                  />
                  <circle
                    cx="38"
                    cy="38"
                    r={ringRadius}
                    fill="none"
                    stroke="var(--ps-emerald)"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <span className="ps-ring-label">{completedPrayers.length}/5</span>
              </div>

              <div style={{ display: 'grid', gap: 4 }}>
                <strong style={{ fontSize: 15 }}>
                  {completedPrayers.length === 5
                    ? 'أتممت صلواتك الخمس اليوم — تقبّل الله منك'
                    : completedPrayers.length === 0
                      ? 'ابدأ يومك بتسجيل أول صلاة'
                      : `تبقّى ${5 - completedPrayers.length} صلوات لإتمام فروض اليوم`}
                </strong>
                <span className="ps-meta">
                  <Flame size={13} />
                  سلسلة المحافظة: {streak.currentStreak} يوم · أطول سلسلة: {streak.bestStreak} يوم
                </span>
              </div>
            </div>

            <div className="ps-metric-inline">
              <div className="ps-metric-item">
                <span>جماعة اليوم</span>
                <strong>{jamaahTodayCount}</strong>
              </div>
              <div className="ps-metric-item">
                <span>متبقي للقضاء</span>
                <strong>{qadaaSummary.totalRemaining}</strong>
              </div>
              <div className="ps-metric-item">
                <span>أُتمّ قضاؤها</span>
                <strong>{qadaa.completedTotal}</strong>
              </div>
            </div>
          </section>

          {/* Friday Sunnah Interactive Card (Automatic on Fridays or on-demand) */}
          {showFridayCard && (
            <section className="ps-card">
              <div className="ps-head">
                <div>
                  <h4>سنن يوم الجمعة المبارك</h4>
                  <p className="ps-meta">
                    المنجز: {fridaySunnahDone.length}/{FRIDAY_SUNNAH_ITEMS.length}
                  </p>
                </div>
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
                          {done && <Check size={14} />}
                        </span>
                        <div>
                          <strong>{item.labelAr}</strong>
                          <small>{item.hintAr}</small>
                        </div>
                      </button>

                      {item.actionType === 'kahf' && (
                        <button
                          type="button"
                          className="prayer-mini-btn"
                          onClick={() => onOpenSurahAyah(18, 1)}
                        >
                          قراءة الكهف
                        </button>
                      )}
                      {item.actionType === 'tasbih' && (
                        <button
                          type="button"
                          className="prayer-mini-btn"
                          onClick={() => onJumpTab('adhkar')}
                        >
                          السبحة
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Daily Ayah Reflection */}
          <section className="ps-card">
            <div className="ps-head">
              <div>
                <span className="ps-kicker">وقفة تدبر لليوم</span>
                <h4>
                  {dailyAyah.surahName} · آية {dailyAyah.ayahNumber}
                </h4>
              </div>
            </div>

            <p className="ps-ayah-quote">﴿ {dailyAyah.text} ﴾</p>
            <p className="ps-ayah-reflection">{dailyAyah.reflectionAr}</p>

            <div className="prayer-inline-actions">
              <button
                type="button"
                className="prayer-mini-btn"
                onClick={() => onOpenSurahAyah(dailyAyah.surahNumber, dailyAyah.ayahNumber)}
              >
                <BookOpen size={14} />
                <span>قراءة في المصحف</span>
              </button>
              <button
                type="button"
                className="prayer-mini-btn"
                onClick={() => onOpenTafsir(dailyAyah.surahNumber, dailyAyah.ayahNumber)}
              >
                <span>التفسير</span>
              </button>
            </div>
          </section>

          {/* Upcoming Islamic Occasions & White Days */}
          <section className="ps-card">
            <div className="ps-head">
              <div>
                <h4>المناسبات والأيام الفاضلة القادمة</h4>
                <p className="ps-meta">حساب تقويم أم القرى الهجري تلقائيًا</p>
              </div>
            </div>

            <div className="ps-events-list">
              {upcomingEvents.map(ev => (
                <div key={ev.id} className="ps-event-row">
                  <div>
                    <strong>{ev.titleAr}</strong>
                    <small>
                      {ev.subtitleAr} · {ev.gregorianShort}
                    </small>
                  </div>
                  <span className="ps-event-countdown">
                    {ev.daysUntil === 0
                      ? 'اليوم'
                      : ev.daysUntil === 1
                        ? 'غدًا'
                        : `بعد ${ev.daysUntil} يومًا`}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
