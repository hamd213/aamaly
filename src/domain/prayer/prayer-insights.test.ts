import { describe, expect, it } from 'vitest';
import { createDefaultPrayerSettings } from './prayer-suite-store';
import { calculateDayScheduleOffline } from './prayer-times-service';
import {
  computePrayerStreak,
  computeSacredDayWindows,
  computeSolarArcProgress,
  getArabicCardinalDirection,
  getDailyAyahReflection,
  getHijriParts,
  getUpcomingIslamicEvents,
  resolveActiveIqamaWindow,
  resolveSequentialTasbihState,
  summarizeQadaa,
} from './prayer-insights';

describe('prayer insights domain helpers', () => {
  it('detects active Iqama window immediately after Adhan', () => {
    const settings = createDefaultPrayerSettings();
    const date = new Date(2026, 10, 28);
    const today = calculateDayScheduleOffline(date, settings);
    const dhuhr = today.entries.find(e => e.key === 'Dhuhr')!;
    const [h, m] = dhuhr.time.split(':').map(Number);

    const fiveMinAfter = new Date(2026, 10, 28, h, m + 5, 0);
    const win = resolveActiveIqamaWindow(today, fiveMinAfter, { Dhuhr: 15 });
    expect(win).not.toBeNull();
    expect(win?.key).toBe('Dhuhr');
    expect(win?.remainingSec).toBe(600);
    expect(win?.progressPercent).toBeGreaterThan(25);

    const afterIqama = new Date(2026, 10, 28, h, m + 20, 0);
    expect(resolveActiveIqamaWindow(today, afterIqama, { Dhuhr: 15 })).toBeNull();
  });

  it('computes Duha and prohibited prayer windows accurately', () => {
    const settings = createDefaultPrayerSettings();
    const date = new Date(2026, 10, 28);
    const today = calculateDayScheduleOffline(date, settings);
    const sunrise = today.entries.find(e => e.key === 'Sunrise')!;
    const [sh, sm] = sunrise.time.split(':').map(Number);

    const duhaMoment = new Date(2026, 10, 28, sh + 1, sm, 0);
    const windows = computeSacredDayWindows(today, duhaMoment);
    expect(windows).not.toBeNull();
    expect(windows?.activeSpecialWindow?.id).toBe('duha');
    expect(windows?.activeSpecialWindow?.tone).toBe('blessed');
  });

  it('computes solar arc progress cleanly from 0 to 100', () => {
    const settings = createDefaultPrayerSettings();
    const today = calculateDayScheduleOffline(new Date(2026, 10, 28), settings);
    const noon = new Date(2026, 10, 28, 12, 0, 0);
    const pct = computeSolarArcProgress(today, noon);
    expect(pct).toBeGreaterThan(30);
    expect(pct).toBeLessThan(80);
  });

  it('computes prayer streaks across consecutive days without zeroing midday', () => {
    const today = new Date(2026, 11, 9, 13, 0, 0);
    const fardhByDay: Record<string, string[]> = {
      '2026-12-06': ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'],
      '2026-12-07': ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'],
      '2026-12-08': ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'],
      '2026-12-09': ['Fajr', 'Dhuhr'],
    };
    const streak = computePrayerStreak(fardhByDay, today);
    expect(streak.currentStreak).toBe(3);
    expect(streak.bestStreak).toBe(3);
    expect(streak.todayCount).toBe(2);
  });

  it('summarizes Qadaa remaining counts and estimated days', () => {
    const summary = summarizeQadaa({
      remaining: { Fajr: 10, Dhuhr: 5, Asr: 5, Maghrib: 0, Isha: 5 },
      completedTotal: 25,
      dailyGoal: 5,
      updatedAt: '2026-12-09T00:00:00.000Z',
    });
    expect(summary.totalRemaining).toBe(25);
    expect(summary.estimatedDays).toBe(5);
    expect(summary.completionPercent).toBe(50);
  });

  it('returns valid Hijri parts, upcoming events, daily Ayah, and cardinal directions', () => {
    const d = new Date(2026, 11, 9);
    const h = getHijriParts(d);
    expect(h.year).toBeGreaterThan(1440);
    expect(h.month).toBeGreaterThanOrEqual(1);
    expect(h.month).toBeLessThanOrEqual(12);

    const events = getUpcomingIslamicEvents(d, 4);
    expect(events.length).toBeGreaterThan(0);
    expect(events[0].daysUntil).toBeGreaterThanOrEqual(0);

    const ayah = getDailyAyahReflection(d);
    expect(ayah.surahNumber).toBeGreaterThanOrEqual(1);
    expect(ayah.text.length).toBeGreaterThan(5);

    expect(getArabicCardinalDirection(225)).toBe('الجنوب الغربي');
  });

  it('advances sequential Fatima Tasbih cleanly across 33/33/33/1', () => {
    expect(resolveSequentialTasbihState(0).step.phrase).toBe('سبحان الله');
    expect(resolveSequentialTasbihState(33).step.phrase).toBe('الحمد لله');
    expect(resolveSequentialTasbihState(66).step.phrase).toBe('الله أكبر');
    expect(resolveSequentialTasbihState(99).step.index).toBe(3);
    expect(resolveSequentialTasbihState(100).completedRound).toBe(true);
  });
});
