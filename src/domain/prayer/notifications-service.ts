import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { AdhanSoundId, DayPrayerSchedule, PrayerKey, PrayerSettings } from './types';
import {
  atTime,
  calculateDayScheduleOffline,
  calculateQiblaBearing,
  formatDateKey,
  PRAYER_LABELS_AR,
} from './prayer-times-service';
import { computeSacredDayWindows, getArabicCardinalDirection } from './prayer-insights';
import { readPrayerSuiteData } from './prayer-suite-store';

const PRAYER_NOTIF_ID_BASE = 71000;
const PRAYER_NOTIF_ID_MAX = 71999;

interface AamalyPrayerWidgetPlugin {
  syncSchedule(options: { payload: string }): Promise<{ synced: boolean }>;
}

const PrayerWidgetBridge = registerPlugin<AamalyPrayerWidgetPlugin>('AamalyPrayerWidget');

const PRAYER_ORDER: PrayerKey[] = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];

/** Use the iOS/system notification tone until optional custom CAF assets are bundled. */
function resolveNotificationSound(sound: AdhanSoundId): string | undefined {
  switch (sound) {
    case 'adhan_makkah': return 'makkah.caf';
    case 'adhan_madinah': return 'madinah.caf';
    case 'silent_visual': return undefined;
    default: return 'default';
  }
}

export type NotificationScheduleResult = {
  scheduledCount: number;
  permission: 'granted' | 'denied' | 'unsupported';
  platform: 'ios' | 'android' | 'web';
  note: string;
};

export async function requestPrayerNotificationPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (Capacitor.isNativePlatform()) {
    try {
      const current = await LocalNotifications.checkPermissions();
      if (current.display === 'granted') return 'granted';
      const req = await LocalNotifications.requestPermissions();
      return req.display === 'granted' ? 'granted' : 'denied';
    } catch {
      return 'unsupported';
    }
  }
  if (typeof window !== 'undefined' && 'Notification' in window) {
    if (Notification.permission === 'granted') return 'granted';
    if (Notification.permission === 'denied') return 'denied';
    const res = await Notification.requestPermission();
    return res === 'granted' ? 'granted' : 'denied';
  }
  return 'unsupported';
}

export async function cancelPrayerNotifications(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const pending = await LocalNotifications.getPending();
    const toCancel = pending.notifications.filter(
      n => n.id >= PRAYER_NOTIF_ID_BASE && n.id <= PRAYER_NOTIF_ID_MAX,
    );
    if (toCancel.length > 0) {
      await LocalNotifications.cancel({ notifications: toCancel.map(n => ({ id: n.id })) });
    }
  } catch {
    // Ignore cancel errors on unsupported runtimes
  }
}

/**
 * Schedules the next 5 days of prayer notifications + optional pre-adhan alerts
 * using @capacitor/local-notifications on iOS/Android.
 * Uses dedicated IDs (71000..71999) so other Aamaly notifications remain untouched.
 */
export async function syncPrayerNotifications(
  settings: PrayerSettings,
  daysAhead = 5,
): Promise<NotificationScheduleResult> {
  const platform = Capacitor.getPlatform() as 'ios' | 'android' | 'web';

  if (!settings.notifications.enabled) {
    await cancelPrayerNotifications();
    return {
      scheduledCount: 0,
      permission: 'granted',
      platform,
      note: 'تم إيقاف تنبيهات الصلاة وإلغاء التنبيهات المجدولة.',
    };
  }

  const permission = await requestPrayerNotificationPermission();
  if (permission !== 'granted') {
    return {
      scheduledCount: 0,
      permission,
      platform,
      note:
        permission === 'denied'
          ? 'تم رفض إذن الإشعارات من إعدادات الجهاز. فعّل الإشعارات لتطبيق أعمالي من الإعدادات.'
          : 'الإشعارات المحلية غير مدعومة في هذا المتصفح.',
    };
  }

  if (!Capacitor.isNativePlatform()) {
    return {
      scheduledCount: 0,
      permission: 'granted',
      platform: 'web',
      note: 'تم تفعيل تنبيهات المتصفح أثناء فتح التطبيق. للجدولة في الخلفية عند إغلاق التطبيق يُستخدم تطبيق iOS.',
    };
  }

  await cancelPrayerNotifications();

  const now = new Date();
  const notifications: Array<{
    id: number;
    title: string;
    body: string;
    schedule: { at: Date; allowWhileIdle: boolean };
    sound?: string;
    extra: { prayerKey: PrayerKey; kind: 'adhan' | 'pre' };
  }> = [];

  // Custom Adhan CAF files are not bundled yet, so all non-silent choices
  // safely fall back to the operating system's default notification sound.
  const soundFile = resolveNotificationSound(settings.notifications.sound);

  let nextId = PRAYER_NOTIF_ID_BASE;
  for (let offset = 0; offset < daysAhead; offset++) {
    const dayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const schedule = calculateDayScheduleOffline(dayDate, settings);

    for (const key of PRAYER_ORDER) {
      if (!settings.notifications.perPrayer[key]) continue;
      const entry = schedule.entries.find(e => e.key === key);
      if (!entry) continue;

      const prayerAt = atTime(dayDate, entry.time);
      if (prayerAt.getTime() > now.getTime() + 10_000 && nextId < PRAYER_NOTIF_ID_MAX) {
        notifications.push({
          id: nextId++,
          title: `حان الآن موعد صلاة ${PRAYER_LABELS_AR[key]}`,
          body: `${settings.cityNameAr} · ${entry.time}`,
          schedule: { at: prayerAt, allowWhileIdle: true },
          ...(soundFile ? { sound: soundFile } : {}),
          extra: { prayerKey: key, kind: 'adhan' },
        });
      }

      const preMin = settings.notifications.preAdhanMinutes;
      if (preMin > 0 && nextId < PRAYER_NOTIF_ID_MAX) {
        const preAt = new Date(prayerAt.getTime() - preMin * 60_000);
        if (preAt.getTime() > now.getTime() + 10_000) {
          notifications.push({
            id: nextId++,
            title: `تبقّى ${preMin} دقيقة على صلاة ${PRAYER_LABELS_AR[key]}`,
            body: `موعد الأذان ${entry.time} — استعد للصلاة`,
            schedule: { at: preAt, allowWhileIdle: true },
            ...(soundFile ? { sound: soundFile } : {}),
            extra: { prayerKey: key, kind: 'pre' },
          });
        }
      }
    }
  }

  if (notifications.length > 0) {
    await LocalNotifications.schedule({ notifications });
  }

  return {
    scheduledCount: notifications.length,
    permission: 'granted',
    platform,
    note: `تمت جدولة ${notifications.length} تنبيه صلاة للأيام الـ ${daysAhead} القادمة.`,
  };
}

export async function sendTestPrayerNotification(cityNameAr: string, sound: AdhanSoundId = 'default'): Promise<boolean> {
  const perm = await requestPrayerNotificationPermission();
  if (perm !== 'granted') return false;

  if (Capacitor.isNativePlatform()) {
    await LocalNotifications.schedule({
      notifications: [
        {
          id: PRAYER_NOTIF_ID_MAX,
          title: 'تجربة تنبيه الصلاة — أعمالي',
          body: `تنبيهات مواقيت الصلاة مفعّلة بنجاح لمدينة ${cityNameAr}.`,
          schedule: { at: new Date(Date.now() + 2500), allowWhileIdle: true },
          ...(resolveNotificationSound(sound) ? { sound: resolveNotificationSound(sound) } : {}),
        },
      ],
    });
    return true;
  }

  if (typeof window !== 'undefined' && 'Notification' in window) {
    new Notification('تجربة تنبيه الصلاة — أعمالي', {
      body: `تنبيهات مواقيت الصلاة مفعّلة بنجاح لمدينة ${cityNameAr}.`,
    });
    return true;
  }
  return false;
}

export type PrayerWidgetSyncExtras = {
  completedKeys?: string[];
  qiblaBearing?: number;
  qiblaCardinal?: string;
  midnight?: string;
  lastThirdStart?: string;
  duhaStart?: string;
  tomorrowFajr?: string;
};

function shortenWidgetCity(cityNameAr: string): string {
  const first = cityNameAr.split('،')[0]?.trim() || cityNameAr;
  return first === 'موقعي الجغرافي الحالي' ? 'موقعي الحالي' : first;
}

/**
 * Publishes today's prayer schedule & rich metadata into the shared iOS App Group
 * (`group.com.aamaly.app`) via the native Swift bridge so WidgetKit & Lock Screen widgets stay fresh.
 */
export async function syncScheduleToIosWidget(
  today: DayPrayerSchedule,
  cityNameAr: string,
  completedCount: number,
  extras?: PrayerWidgetSyncExtras,
): Promise<boolean> {
  const payload = JSON.stringify({
    updatedAt: new Date().toISOString(),
    dateKey: today.dateKey,
    hijriDate: today.hijriDate,
    cityNameAr: shortenWidgetCity(cityNameAr),
    completedCount,
    completedKeys: extras?.completedKeys ?? [],
    qiblaBearing: extras?.qiblaBearing,
    qiblaCardinal: extras?.qiblaCardinal,
    midnight: extras?.midnight ?? today.midnight,
    lastThirdStart: extras?.lastThirdStart ?? today.lastThird,
    duhaStart: extras?.duhaStart,
    tomorrowFajr: extras?.tomorrowFajr,
    prayers: today.entries.map(e => ({
      key: e.key,
      nameAr: e.ar,
      time: e.time,
      isFardh: e.isFardh,
    })),
  });

  try {
    localStorage.setItem('aamaly-prayer-widget-snapshot-v1', payload);
  } catch {
    // Ignore storage error
  }

  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await PrayerWidgetBridge.syncSchedule({ payload });
    return Boolean(res?.synced);
  } catch {
    return false;
  }
}

/**
 * Calculates today's schedule from persisted prayer settings and publishes it to the
 * iOS Prayer Widget immediately on app launch — even before opening the Prayer tab.
 */
export async function syncPrayerWidgetFromStorage(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false;
  try {
    const suite = readPrayerSuiteData();
    const now = new Date();
    const today = calculateDayScheduleOffline(now, suite.settings);
    const tomorrow = calculateDayScheduleOffline(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1),
      suite.settings,
    );
    const dayKey = formatDateKey(now);

    let completedKeys: PrayerKey[] = [];
    try {
      const raw = localStorage.getItem('aamaly-prayer-data-v1');
      if (raw) {
        const parsed = JSON.parse(raw) as { checklists?: Record<string, PrayerKey[]> };
        if (Array.isArray(parsed?.checklists?.[dayKey])) {
          completedKeys = parsed.checklists[dayKey];
        }
      }
    } catch {
      // Ignore malformed progress cache
    }

    const qiblaBearing = Math.round(
      calculateQiblaBearing(suite.settings.latitude, suite.settings.longitude),
    );
    const qiblaCardinal = getArabicCardinalDirection(qiblaBearing);
    const sacred = computeSacredDayWindows(today, now);
    const tomorrowFajr = tomorrow.entries.find(e => e.key === 'Fajr')?.time;

    return await syncScheduleToIosWidget(today, suite.settings.cityNameAr, completedKeys.length, {
      completedKeys,
      qiblaBearing,
      qiblaCardinal,
      midnight: sacred?.midnight ?? today.midnight,
      lastThirdStart: sacred?.lastThird ?? today.lastThird,
      duhaStart: sacred?.duhaStart,
      tomorrowFajr,
    });
  } catch {
    return false;
  }
}
