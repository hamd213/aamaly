import { useCallback, useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import {
  BookOpen,
  BookText,
  Clock3,
  Compass,
  Headphones,
  HeartHandshake,
  Radio,
  Sparkles,
} from 'lucide-react';
import './prayer.css';
import {
  normalizePrayerProgress,
  PRAYER_PROGRESS_KEY,
  updatePrayerChecklist,
  updateTasbihCount,
  type PrayerProgressData,
} from '../lib/prayer-progress';
import type {
  DayPrayerSchedule,
  PrayerCompletionMode,
  PrayerKey,
  PrayerSectionTab,
  PrayerSuiteData,
} from '../domain/prayer/types';
import {
  readPrayerSuiteData,
  savePrayerSuiteData,
} from '../domain/prayer/prayer-suite-store';
import {
  calculateDayScheduleOffline,
  calculateQiblaBearing,
  formatDateKey,
  loadMonthPrayerSchedule,
} from '../domain/prayer/prayer-times-service';
import { computeSacredDayWindows, getArabicCardinalDirection } from '../domain/prayer/prayer-insights';
import { syncPrayerNotifications, syncScheduleToIosWidget } from '../domain/prayer/notifications-service';
import PrayerTimesView from './prayer/PrayerTimesView';
import MushafView from './prayer/MushafView';
import AudioQuranView from './prayer/AudioQuranView';
import TafsirView from './prayer/TafsirView';
import AdhkarTasbihView from './prayer/AdhkarTasbihView';
import RadiosReelsView, { type ReelSeed } from './prayer/RadiosReelsView';
import QiblaView from './prayer/QiblaView';
import WorshipFamilyView from './prayer/WorshipFamilyView';

function readPrayerProgressWithStatus(): { progress: PrayerProgressData; migrated: boolean } {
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
              progress = updatePrayerChecklist(
                progress,
                day,
                value.filter((item): item is string => typeof item === 'string'),
              );
              migrated = true;
            }
          } catch {
            // ignore malformed legacy day
          }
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
  } catch {
    // Keep usable even if storage is unavailable
  }
  return { progress, migrated };
}

function savePrayerProgress(progress: PrayerProgressData): void {
  try {
    localStorage.setItem(PRAYER_PROGRESS_KEY, JSON.stringify(progress));
    window.dispatchEvent(new Event('aamaly-workspace-updated'));
  } catch {
    // Keep usable even when storage quota is reached
  }
}

const SECTION_TABS: Array<{ id: PrayerSectionTab; labelAr: string; icon: typeof Clock3 }> = [
  { id: 'times', labelAr: 'المواقيت', icon: Clock3 },
  { id: 'mushaf', labelAr: 'المصحف', icon: BookOpen },
  { id: 'audio', labelAr: 'الصوتيات', icon: Headphones },
  { id: 'tafsir', labelAr: 'التفسير', icon: BookText },
  { id: 'adhkar', labelAr: 'الأذكار', icon: Sparkles },
  { id: 'qibla', labelAr: 'القبلة', icon: Compass },
  { id: 'tracker', labelAr: 'العبادات', icon: HeartHandshake },
  { id: 'radios', labelAr: 'الإذاعات', icon: Radio },
];

export default function PrayerModule({ language: _language = 'ar' }: { language?: 'ar' | 'en' }) {
  const [activeTab, setActiveTab] = useState<PrayerSectionTab>('times');
  const [now, setNow] = useState<Date>(() => new Date());
  const dayKey = formatDateKey(now);

  // Backward-compatible prayer & tasbih progress (aamaly-prayer-data-v1)
  const [progress, setProgress] = useState<PrayerProgressData>(() => readPrayerProgressWithStatus().progress);
  // Extended prayer suite state (aamaly-prayer-suite-v1)
  const [suite, setSuite] = useState<PrayerSuiteData>(() => readPrayerSuiteData());

  // Schedule state (initialized immediately via offline Adhan engine so zero flicker)
  const [monthSchedule, setMonthSchedule] = useState<DayPrayerSchedule[]>(() => [
    calculateDayScheduleOffline(new Date(), readPrayerSuiteData().settings),
  ]);
  const [tomorrowOffline, setTomorrowOffline] = useState<DayPrayerSchedule>(() => {
    const d = new Date();
    return calculateDayScheduleOffline(
      new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1),
      readPrayerSuiteData().settings,
    );
  });
  const [loadingTimes, setLoadingTimes] = useState(true);
  const [locating, setLocating] = useState(false);
  const [timesError, setTimesError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  // Cross-tab deep links (Today / Mushaf -> Tafsir / Audio / Reels)
  const [tafsirTarget, setTafsirTarget] = useState<{ surah: number; ayah: number }>({ surah: 1, ayah: 1 });
  const [audioSurahSeed, setAudioSurahSeed] = useState<number | null>(null);
  const [reelSeed, setReelSeed] = useState<ReelSeed | null>(null);

  const updateSuite = useCallback((updater: (prev: PrayerSuiteData) => PrayerSuiteData) => {
    setSuite(prev => savePrayerSuiteData(updater(prev)));
  }, []);

  // Run one-time legacy storage migration on mount
  useEffect(() => {
    const { progress: migratedProgress, migrated } = readPrayerProgressWithStatus();
    if (migrated) {
      savePrayerProgress(migratedProgress);
      setProgress(migratedProgress);
    }
  }, []);

  // Refresh pending iOS prayer alerts after app updates/relaunches
  useEffect(() => {
    if (!suite.settings.notifications.enabled) return;
    void syncPrayerNotifications(suite.settings, 5).catch(() => {
      // Keep the prayer screen usable if notification scheduling is unavailable.
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Listen to cloud sync refreshes from Aamaly CloudSyncProvider
  useEffect(() => {
    const handleCloudUpdate = () => {
      setProgress(readPrayerProgressWithStatus().progress);
      setSuite(readPrayerSuiteData());
    };
    window.addEventListener('aamaly-cloud-data-updated', handleCloudUpdate);
    return () => window.removeEventListener('aamaly-cloud-data-updated', handleCloudUpdate);
  }, []);

  // Live clock tick (1s)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Load full month schedule (Aladhan API with local cache + automatic offline Adhan fallback)
  useEffect(() => {
    let cancelled = false;
    setLoadingTimes(true);
    setTimesError('');

    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const tomorrowDate = new Date(year, now.getMonth(), now.getDate() + 1);
    setTomorrowOffline(calculateDayScheduleOffline(tomorrowDate, suite.settings));

    loadMonthPrayerSchedule(year, month, suite.settings, refreshKey > 0)
      .then(days => {
        if (!cancelled) setMonthSchedule(days);
      })
      .catch(() => {
        if (!cancelled) {
          setTimesError('تعذر الاتصال بخدمة المواقيت؛ تم الاعتماد على الحساب الفلكي المحلي تلقائيًا.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingTimes(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    suite.settings.latitude,
    suite.settings.longitude,
    suite.settings.method,
    suite.settings.madhab,
    JSON.stringify(suite.settings.adjustments),
    dayKey,
    refreshKey,
  ]);

  const todaySchedule = useMemo(() => {
    const found = monthSchedule.find(d => d.dateKey === dayKey);
    return found || calculateDayScheduleOffline(now, suite.settings);
  }, [monthSchedule, dayKey, suite.settings, now]);

  const tomorrowSchedule = useMemo(() => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tKey = formatDateKey(d);
    return monthSchedule.find(item => item.dateKey === tKey) || tomorrowOffline;
  }, [monthSchedule, now, tomorrowOffline]);

  const completedPrayersToday = progress.checklists[dayKey] || [];
  const tasbihToday = progress.tasbih[dayKey] || 0;
  const prayerModesToday = suite.prayerStatusesByDay[dayKey] || {};
  const fridaySunnahToday = suite.fridaySunnahByDay[dayKey] || [];

  // Keep iOS WidgetKit shared App Group snapshot synced whenever today's schedule or progress updates
  useEffect(() => {
    const qiblaBearing = Math.round(
      calculateQiblaBearing(suite.settings.latitude, suite.settings.longitude),
    );
    const sacred = computeSacredDayWindows(todaySchedule, now);
    const tomorrowFajr = tomorrowSchedule?.entries.find(e => e.key === 'Fajr')?.time;
    void syncScheduleToIosWidget(todaySchedule, suite.settings.cityNameAr, completedPrayersToday.length, {
      completedKeys: completedPrayersToday,
      qiblaBearing,
      qiblaCardinal: getArabicCardinalDirection(qiblaBearing),
      midnight: sacred?.midnight ?? todaySchedule.midnight,
      lastThirdStart: sacred?.lastThird ?? todaySchedule.lastThird,
      duhaStart: sacred?.duhaStart,
      tomorrowFajr,
    });
  }, [
    todaySchedule,
    tomorrowSchedule,
    suite.settings.cityNameAr,
    suite.settings.latitude,
    suite.settings.longitude,
    completedPrayersToday,
  ]);

  const handleSetPrayerMode = useCallback(
    (key: PrayerKey, mode: PrayerCompletionMode | null) => {
      setProgress(prev => {
        const current = prev.checklists[dayKey] || [];
        const updated =
          mode === null
            ? current.filter(item => item !== key)
            : current.includes(key)
              ? current
              : [...current, key];
        const next = updatePrayerChecklist(prev, dayKey, updated);
        savePrayerProgress(next);
        return next;
      });
      updateSuite(prev => {
        const currentDay = { ...(prev.prayerStatusesByDay[dayKey] || {}) };
        if (mode === null) {
          delete currentDay[key];
        } else {
          currentDay[key] = mode;
        }
        return {
          ...prev,
          prayerStatusesByDay: {
            ...prev.prayerStatusesByDay,
            [dayKey]: currentDay,
          },
        };
      });
    },
    [dayKey, updateSuite],
  );

  const handleToggleFridaySunnah = useCallback(
    (itemId: string) => {
      updateSuite(prev => {
        const curr = prev.fridaySunnahByDay[dayKey] || [];
        const next = curr.includes(itemId) ? curr.filter(i => i !== itemId) : [...curr, itemId];
        return {
          ...prev,
          fridaySunnahByDay: {
            ...prev.fridaySunnahByDay,
            [dayKey]: next,
          },
        };
      });
    },
    [dayKey, updateSuite],
  );

  const handleUpdateTasbih = useCallback(
    (nextVal: number | ((current: number) => number)) => {
      setProgress(prev => {
        const current = prev.tasbih[dayKey] || 0;
        const resolved = typeof nextVal === 'function' ? nextVal(current) : nextVal;
        const next = updateTasbihCount(prev, dayKey, resolved);
        savePrayerProgress(next);
        return next;
      });
    },
    [dayKey],
  );

  const handleLocateGps = useCallback(async () => {
    setLocating(true);
    setTimesError('');
    if (Capacitor.isNativePlatform()) {
      try {
        const perm = await Geolocation.requestPermissions();
        if (perm.location === 'denied' && perm.coarseLocation === 'denied') {
          throw new Error('Location denied');
        }
        const position = await Geolocation.getCurrentPosition({
          enableHighAccuracy: false,
          timeout: 10000,
          maximumAge: 300000,
        });
        updateSuite(prev => ({
          ...prev,
          settings: {
            ...prev.settings,
            locationMode: 'gps',
            cityNameAr: 'موقعي الجغرافي الحالي',
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          },
        }));
      } catch {
        setTimesError('لم نتمكن من تحديد موقعك. يمكنك اختيار مدينتك يدويًا من الإعدادات.');
      } finally {
        setLocating(false);
      }
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setTimesError('الموقع الجغرافي غير مدعوم على هذا الجهاز. يمكنك اختيار مدينتك من القائمة.');
      setLocating(false);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      position => {
        updateSuite(prev => ({
          ...prev,
          settings: {
            ...prev.settings,
            locationMode: 'gps',
            cityNameAr: 'موقعي الجغرافي الحالي',
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          },
        }));
        setLocating(false);
      },
      () => {
        setTimesError('لم نتمكن من تحديد موقعك. يمكنك اختيار مدينتك يدويًا من الإعدادات.');
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }, [updateSuite]);

  const handleOpenSurahAyah = useCallback(
    (surah: number, ayah = 1) => {
      updateSuite(prev => ({
        ...prev,
        quran: { ...prev.quran, lastSurah: surah, lastAyah: ayah },
      }));
      setActiveTab('mushaf');
    },
    [updateSuite],
  );

  return (
    <section className="prayer-sanctuary" dir="rtl" lang="ar">
      <div className="ps-nav-shell">
        <nav className="ps-nav" aria-label="أقسام الصلاة والعبادات">
          {SECTION_TABS.map(tab => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                className={`ps-nav-tab ${isActive ? 'is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveTab(tab.id)}
              >
                <Icon size={16} />
                <span>{tab.labelAr}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {activeTab === 'times' && (
        <PrayerTimesView
          now={now}
          settings={suite.settings}
          today={todaySchedule}
          tomorrow={tomorrowSchedule}
          monthSchedule={monthSchedule}
          loading={loadingTimes}
          locating={locating}
          error={timesError}
          completedPrayers={completedPrayersToday}
          prayerModesToday={prayerModesToday}
          fardhByDay={progress.checklists}
          qadaa={suite.qadaa}
          fridaySunnahDone={fridaySunnahToday}
          onLocateGps={handleLocateGps}
          onRefresh={() => setRefreshKey(k => k + 1)}
          onUpdateSettings={updater =>
            updateSuite(prev => ({ ...prev, settings: updater(prev.settings) }))
          }
          onSetPrayerMode={handleSetPrayerMode}
          onToggleFridaySunnah={handleToggleFridaySunnah}
          onOpenSurahAyah={handleOpenSurahAyah}
          onOpenTafsir={(surah, ayah) => {
            setTafsirTarget({ surah, ayah });
            setActiveTab('tafsir');
          }}
          onJumpTab={setActiveTab}
        />
      )}

      {activeTab === 'mushaf' && (
        <MushafView
          dayKey={dayKey}
          quranState={suite.quran}
          onUpdateQuran={updater => updateSuite(prev => ({ ...prev, quran: updater(prev.quran) }))}
          onOpenTafsir={(surah, ayah) => {
            setTafsirTarget({ surah, ayah });
            setActiveTab('tafsir');
          }}
          onOpenAudioSurah={surah => {
            setAudioSurahSeed(surah);
            setActiveTab('audio');
          }}
          onOpenReelForAyah={(surahNumber, surahName, ayahNumber, ayahText) => {
            setReelSeed({ surahNumber, surahName, ayahNumber, ayahText });
            setActiveTab('radios');
          }}
        />
      )}

      {activeTab === 'audio' && (
        <AudioQuranView
          audioPrefs={suite.audio}
          initialSurahNumber={audioSurahSeed}
          onUpdateAudioPrefs={updater => updateSuite(prev => ({ ...prev, audio: updater(prev.audio) }))}
        />
      )}

      {activeTab === 'tafsir' && (
        <TafsirView
          initialSurah={tafsirTarget.surah}
          initialAyah={tafsirTarget.ayah}
          notes={suite.tafsirNotes}
          onSaveNote={note =>
            updateSuite(prev => ({
              ...prev,
              tafsirNotes: [note, ...prev.tafsirNotes.filter(n => n.id !== note.id)],
            }))
          }
          onDeleteNote={id =>
            updateSuite(prev => ({
              ...prev,
              tafsirNotes: prev.tafsirNotes.filter(n => n.id !== id),
            }))
          }
        />
      )}

      {activeTab === 'adhkar' && (
        <AdhkarTasbihView
          dayKey={dayKey}
          adhkarCountsToday={suite.adhkarCountsByDay[dayKey] || {}}
          customAdhkar={suite.customAdhkar}
          voiceRecordings={suite.voiceRecordings}
          tasbihCount={tasbihToday}
          onUpdateDhikrRemaining={(dhikrId, remaining) =>
            updateSuite(prev => ({
              ...prev,
              adhkarCountsByDay: {
                ...prev.adhkarCountsByDay,
                [dayKey]: {
                  ...(prev.adhkarCountsByDay[dayKey] || {}),
                  [dhikrId]: remaining,
                },
              },
            }))
          }
          onResetCategoryCounts={items =>
            updateSuite(prev => {
              const nextDay = { ...(prev.adhkarCountsByDay[dayKey] || {}) };
              for (const item of items) nextDay[item.id] = item.count;
              return {
                ...prev,
                adhkarCountsByDay: {
                  ...prev.adhkarCountsByDay,
                  [dayKey]: nextDay,
                },
              };
            })
          }
          onAddCustomDhikr={item =>
            updateSuite(prev => ({ ...prev, customAdhkar: [item, ...prev.customAdhkar] }))
          }
          onDeleteCustomDhikr={id =>
            updateSuite(prev => ({
              ...prev,
              customAdhkar: prev.customAdhkar.filter(i => i.id !== id),
            }))
          }
          onAddVoiceRecording={meta =>
            updateSuite(prev => ({ ...prev, voiceRecordings: [meta, ...prev.voiceRecordings] }))
          }
          onDeleteVoiceRecording={id =>
            updateSuite(prev => ({
              ...prev,
              voiceRecordings: prev.voiceRecordings.filter(r => r.id !== id),
            }))
          }
          onUpdateTasbihCount={handleUpdateTasbih}
        />
      )}

      {activeTab === 'radios' && (
        <RadiosReelsView
          audioPrefs={suite.audio}
          reelSeed={reelSeed}
          onUpdateAudioPrefs={updater => updateSuite(prev => ({ ...prev, audio: updater(prev.audio) }))}
        />
      )}

      {activeTab === 'qibla' && (
        <QiblaView
          latitude={suite.settings.latitude}
          longitude={suite.settings.longitude}
          cityNameAr={suite.settings.cityNameAr}
          locating={locating}
          onLocateGps={handleLocateGps}
        />
      )}

      {activeTab === 'tracker' && (
        <WorshipFamilyView
          dayKey={dayKey}
          fardhByDay={progress.checklists}
          tasbihByDay={progress.tasbih}
          worshipLogs={suite.worshipLogs}
          prayerStatusesByDay={suite.prayerStatusesByDay}
          qadaa={suite.qadaa}
          onUpdateWorshipDay={(dKey, log) =>
            updateSuite(prev => ({
              ...prev,
              worshipLogs: { ...prev.worshipLogs, [dKey]: log },
            }))
          }
          onUpdateQadaa={updater =>
            updateSuite(prev => ({
              ...prev,
              qadaa: {
                ...updater(prev.qadaa),
                updatedAt: new Date().toISOString(),
              },
            }))
          }
        />
      )}
    </section>
  );
}
