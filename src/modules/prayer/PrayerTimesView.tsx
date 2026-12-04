import { useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  MapPin,
  MoonStar,
  Navigation,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  Sunrise,
  Sunset,
} from 'lucide-react';
import type {
  AdhanSoundId,
  CalculationMethodId,
  DayPrayerSchedule,
  ExtendedPrayerKey,
  PrayerKey,
  PrayerSettings,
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

const ICON_BY_PRAYER: Record<ExtendedPrayerKey, typeof Sunrise> = {
  Fajr: Sunrise,
  Sunrise: Sunrise,
  Dhuhr: Sun,
  Asr: Sun,
  Maghrib: Sunset,
  Isha: MoonStar,
};

const FARDH_KEYS: PrayerKey[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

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
  onLocateGps: () => void;
  onRefresh: () => void;
  onUpdateSettings: (updater: (prev: PrayerSettings) => PrayerSettings) => void;
  onTogglePrayerDone: (key: PrayerKey) => void;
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
  onLocateGps,
  onRefresh,
  onUpdateSettings,
  onTogglePrayerDone,
}: PrayerTimesViewProps) {
  const [showSettings, setShowSettings] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showMonthlyTable, setShowMonthlyTable] = useState(false);
  const [notifStatus, setNotifStatus] = useState<string>('');
  const [notifBusy, setNotifBusy] = useState(false);

  const nextPrayer = useMemo(() => resolveNextPrayer(today, tomorrow, now), [today, tomorrow, now]);
  const remaining = nextPrayer
    ? formatCountdownParts(nextPrayer.target, now)
    : (['--', '--', '--'] as [string, string, string]);
  const currentMethodLabel = CALCULATION_METHODS.find(m => m.id === settings.method)?.labelAr || 'الكويت';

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
      const ok = await sendTestPrayerNotification(settings.cityNameAr, settings.notifications.sound);
      setNotifStatus(ok ? 'تم إرسال تنبيه تجريبي بنجاح.' : 'تعذر إرسال التنبيه التجريبي — تحقق من إذن الإشعارات.');
    } finally {
      setNotifBusy(false);
    }
  };

  return (
    <div className="prayer-stack">
      {/* Unified Luxury Dark Espresso Hero Card (IMG_2413) */}
      <section className="prayer-hero-unified">
        <svg className="prayer-hero-star" viewBox="0 0 120 120" fill="none" aria-hidden="true">
          <rect x="26" y="26" width="68" height="68" stroke="currentColor" strokeWidth="2" />
          <rect x="26" y="26" width="68" height="68" transform="rotate(45 60 60)" stroke="currentColor" strokeWidth="2" />
          <rect x="38" y="38" width="44" height="44" stroke="currentColor" strokeWidth="1.5" />
          <rect x="38" y="38" width="44" height="44" transform="rotate(45 60 60)" stroke="currentColor" strokeWidth="1.5" />
        </svg>

        <div className="prayer-hero-grid">
          <div className="prayer-hero-right">
            <h2>الصلاة والعبادات</h2>
            <div className="prayer-hero-meta-line">
              <CalendarDays size={14} />
              <span>{today?.hijriDate || 'التاريخ الهجري'}</span>
              <span aria-hidden="true">·</span>
              <span>{currentMethodLabel}</span>
            </div>
            <div className="prayer-hero-meta-line">
              <MapPin size={14} />
              <span>{settings.cityNameAr}</span>
              <span aria-hidden="true">·</span>
              <span>{today?.source === 'offline-adhan' ? 'حساب محلي' : 'محدّث'}</span>
            </div>
            <button
              type="button"
              className="prayer-hero-locate-btn"
              onClick={onLocateGps}
              disabled={locating}
              aria-label="تحديث الموقع الجغرافي"
            >
              <Navigation size={14} />
              <span>{locating ? 'جارٍ التحديد...' : 'تحديث الموقع'}</span>
            </button>
          </div>

          <div className="prayer-hero-left">
            <span className="prayer-hero-upnext">موعد الصلاة القادمة</span>
            {loading && !today ? (
              <strong className="prayer-hero-prayer-name">…</strong>
            ) : nextPrayer ? (
              <>
                <strong className="prayer-hero-prayer-name">{nextPrayer.entry.ar}</strong>
                <span className="prayer-hero-prayer-sub">
                  {nextPrayer.isTomorrow ? 'غدًا' : 'اليوم'} · {nextPrayer.entry.time}
                </span>
                <span className="prayer-hero-rem-label">الوقت المتبقي للأذان</span>
                <strong className="prayer-hero-countdown-str">
                  {remaining[0]} : {remaining[1]} : {remaining[2]}
                </strong>
                <span className="prayer-hero-countdown-units">(ساعة، دقيقة، ثانية)</span>
              </>
            ) : (
              <span className="prayer-hero-prayer-sub">لا تتوفر بيانات</span>
            )}
          </div>
        </div>

        <div
          className="prayer-hero-progress"
          aria-label={`نسبة انقضاء الوقت بين الصلاتين ${nextPrayer?.progressPercent ?? 0}%`}
        >
          <span style={{ width: `${nextPrayer?.progressPercent ?? 0}%` }} />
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

      {/* 3-Button Compact Action Strip (IMG_2413) */}
      <div className="prayer-inline-actions is-three-up">
        <button
          type="button"
          className={`prayer-action-btn ${showSettings ? 'is-active' : ''}`}
          onClick={() => setShowSettings(v => !v)}
        >
          <SlidersHorizontal size={14} />
          <span>المدينة وطريقة الحساب</span>
        </button>

        <button
          type="button"
          className={`prayer-action-btn ${showNotifications ? 'is-active' : ''}`}
          onClick={() => setShowNotifications(v => !v)}
        >
          {settings.notifications.enabled ? <Bell size={14} /> : <BellOff size={14} />}
          <span>تنبيهات الأذان</span>
          {showNotifications ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>

        <button
          type="button"
          className={`prayer-action-btn ${showMonthlyTable ? 'is-active' : ''}`}
          onClick={() => setShowMonthlyTable(v => !v)}
        >
          <CalendarDays size={14} />
          <span>الجدول الشهري</span>
          {showMonthlyTable ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
      </div>

      {/* Collapsible Settings Panel */}
      {showSettings && (
        <section className="prayer-panel">
          <div className="prayer-panel-head">
            <h4>إعدادات الموقع وطريقة الحساب</h4>
            <button type="button" className="prayer-soft-btn" onClick={onRefresh}>
              <RefreshCw size={13} />
              تحديث المواقيت
            </button>
          </div>
          <div className="prayer-form-grid">
            <label className="prayer-field">
              <span>اختيار المدينة</span>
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
            <span className="prayer-sub-label">التعديل اليدوي بالدقائق (±60 دقيقة)</span>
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

      {/* Collapsible Notifications Panel */}
      {showNotifications && (
        <section className="prayer-panel">
          <div className="prayer-panel-head">
            <h4>تنبيهات الصلاة والأذان</h4>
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
                <option value="adhan_makkah" disabled>أذان مكة المكرمة — غير متاح حتى إضافة الملف الصوتي</option>
                <option value="adhan_madinah" disabled>أذان المدينة المنورة — غير متاح حتى إضافة الملف الصوتي</option>
                <option value="silent_visual">إشعار مرئي صامت</option>
              </select>
            </label>
          </div>

          <div className="prayer-notif-toggles">
            {FARDH_KEYS.map(key => {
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
              إرسال تنبيه تجريبي الآن
            </button>
            {notifStatus && <span className="prayer-status-text">{notifStatus}</span>}
          </div>

          <p className="prayer-honest-note">
            ملاحظة نظام iOS: يحدّ نظام iOS صوت الإشعار المحلي بـ 30 ثانية كحد أقصى ويلتزم بمفتاح الوضع الصامت ومستوى صوت
            الجهاز؛ وتجاوز الوضع الصامت يتطلب صلاحية «التنبيهات الحرجة» بموافقة خاصة من Apple.
          </p>
        </section>
      )}

      {/* Unified Today's Prayer Schedule Card + Integrated Night Thirds Band (IMG_2413) */}
      <section className="prayer-panel prayer-panel-flush">
        <div className="prayer-panel-body">
          <div className="prayer-panel-head">
            <h3>مواعيد اليوم</h3>
            <span className="prayer-meta-inline">
              {today?.gregorianLabel || now.toLocaleDateString('ar-KW', { weekday: 'long', day: 'numeric', month: 'long' })}
            </span>
          </div>

          <div className="prayer-times-grid-v2">
            {(today?.entries || []).map(entry => {
              const Icon = ICON_BY_PRAYER[entry.key];
              const isNext = nextPrayer?.entry.key === entry.key && !nextPrayer.isTomorrow;
              const isPassed = entry.time !== '--:--' && atTime(now, entry.time).getTime() < now.getTime();
              return (
                <article
                  key={entry.key}
                  className={`prayer-slot-card ${isNext ? 'is-next' : ''} ${isPassed ? 'is-passed' : ''} ${!entry.isFardh ? 'is-sunrise' : ''}`}
                >
                  <div className="prayer-slot-right">
                    <strong>{entry.ar}</strong>
                    <small>
                      {isNext
                        ? 'الصلاة القادمة'
                        : !entry.isFardh
                          ? 'وقت الشروق'
                          : isPassed
                            ? 'مضى وقت الأذان'
                            : 'ضمن مواقيت اليوم'}
                    </small>
                  </div>
                  <div className="prayer-slot-left">
                    <span className="prayer-slot-icon" aria-hidden="true">
                      <Icon size={17} />
                    </span>
                    <b className="prayer-slot-time">{entry.time}</b>
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {today && (
          <div className="prayer-night-band">
            <span>
              منتصف الليل الشرعي · <strong>{today.midnight}</strong> · بداية الثلث الأخير من الليل ·{' '}
              <strong>{today.lastThird}</strong>
            </span>
            <span className="prayer-night-band-method">{currentMethodLabel}</span>
          </div>
        )}
      </section>

      {/* Daily 5-Prayer Completion Card (IMG_2413) */}
      <section className="prayer-panel">
        <div className="prayer-panel-head">
          <h3>إنجاز الصلوات الخمس</h3>
          <span className="prayer-count-chip">{completedPrayers.length}/5</span>
        </div>
        <div className="prayer-checklist-bar">
          {FARDH_KEYS.map(key => {
            const done = completedPrayers.includes(key);
            return (
              <button
                type="button"
                key={key}
                className={`prayer-check-pill ${done ? 'done' : ''}`}
                aria-pressed={done}
                onClick={() => onTogglePrayerDone(key)}
              >
                <span>{PRAYER_LABELS_AR[key]}</span>
                <strong>{done ? 'أُدّيت ✓' : 'لم تُسجّل'}</strong>
              </button>
            );
          })}
        </div>
        <div className="prayer-check-progress">
          <span style={{ width: `${(completedPrayers.length / 5) * 100}%` }} />
        </div>
      </section>

      {/* Collapsible Monthly Schedule Table */}
      {showMonthlyTable && monthSchedule.length > 0 && (
        <section className="prayer-panel">
          <div className="prayer-panel-head">
            <h4>جدول مواقيت الشهر الحالي ({settings.cityNameAr})</h4>
            <span className="prayer-meta-inline">{monthSchedule.length} يومًا · متاح دون إنترنت</span>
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
                  const byKey = Object.fromEntries(day.entries.map(e => [e.key, e.time]));
                  return (
                    <tr key={day.dateKey} className={isToday ? 'is-today-row' : ''}>
                      <td>{day.dateKey.slice(8)}</td>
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
    </div>
  );
}
