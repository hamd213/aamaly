import { describe, expect, it } from 'vitest';
import { createDefaultPrayerSettings } from './prayer-suite-store';
import {
  applyMinuteOffset,
  calculateDayScheduleOffline,
  calculateDistanceToKaabaKm,
  calculateMonthScheduleOffline,
  calculateQiblaBearing,
  formatCountdownParts,
  resolveNextPrayer,
} from './prayer-times-service';

describe('prayer times & qibla service', () => {
  it('calculates full offline schedule including Sunrise and night thirds', () => {
    const settings = createDefaultPrayerSettings();
    const day = calculateDayScheduleOffline(new Date(2026, 10, 28), settings);
    expect(day.source).toBe('offline-adhan');
    expect(day.entries.map(e => e.key)).toEqual(['Fajr', 'Sunrise', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']);
    expect(day.entries.every(e => /^\d{2}:\d{2}$/.test(e.time))).toBe(true);
    expect(/^\d{2}:\d{2}$/.test(day.midnight)).toBe(true);
    expect(/^\d{2}:\d{2}$/.test(day.lastThird)).toBe(true);
    expect(day.hijriDate.length).toBeGreaterThan(3);
  });

  it('generates full offline monthly schedule with exact day count', () => {
    const settings = createDefaultPrayerSettings();
    const nov = calculateMonthScheduleOffline(2026, 11, settings);
    expect(nov).toHaveLength(30);
    expect(nov[0].dateKey).toBe('2026-11-01');
    expect(nov[29].dateKey).toBe('2026-11-30');
  });

  it('resolves next prayer and accurate progress ratio between prayers', () => {
    const settings = createDefaultPrayerSettings();
    const date = new Date(2026, 10, 28);
    const today = calculateDayScheduleOffline(date, settings);
    const tomorrow = calculateDayScheduleOffline(new Date(2026, 10, 29), settings);

    // Construct a timezone-independent timestamp strictly midway between Dhuhr and Asr
    const dhuhr = today.entries.find(e => e.key === 'Dhuhr')!;
    const asr = today.entries.find(e => e.key === 'Asr')!;
    const [dh, dm] = dhuhr.time.split(':').map(Number);
    const [ah, am] = asr.time.split(':').map(Number);
    const midMinutes = Math.floor((dh * 60 + dm + ah * 60 + am) / 2);
    const midday = new Date(2026, 10, 28, Math.floor(midMinutes / 60), midMinutes % 60, 0);
    const next = resolveNextPrayer(today, tomorrow, midday);
    expect(next).not.toBeNull();
    expect(next?.entry.key).toBe('Asr');
    expect(next?.isTomorrow).toBe(false);
    expect(next?.progressPercent).toBeGreaterThan(20);
    expect(next?.progressPercent).toBeLessThan(80);

    // 1 minute after Isha should roll over to tomorrow's Fajr
    const isha = today.entries.find(e => e.key === 'Isha')!;
    const [ih, im] = isha.time.split(':').map(Number);
    const late = new Date(2026, 10, 28, ih, im + 5, 0);
    const nextLate = resolveNextPrayer(today, tomorrow, late);
    expect(nextLate?.entry.key).toBe('Fajr');
    expect(nextLate?.isTomorrow).toBe(true);
  });

  it('applies positive and negative minute offsets cleanly across midnight', () => {
    expect(applyMinuteOffset('04:55', 10)).toBe('05:05');
    expect(applyMinuteOffset('00:05', -10)).toBe('23:55');
  });

  it('calculates accurate Qibla bearing & distance for Kuwait', () => {
    const bearing = calculateQiblaBearing(29.3375, 48.0286);
    const distance = calculateDistanceToKaabaKm(29.3375, 48.0286);
    expect(bearing).toBeGreaterThanOrEqual(220);
    expect(bearing).toBeLessThanOrEqual(230);
    expect(distance).toBeGreaterThan(1100);
    expect(distance).toBeLessThan(1300);
  });

  it('formats countdown parts cleanly', () => {
    const now = new Date(2026, 10, 28, 12, 0, 0);
    const target = new Date(2026, 10, 28, 13, 5, 9);
    expect(formatCountdownParts(target, now)).toEqual(['01', '05', '09']);
  });
});
