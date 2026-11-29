import { describe, expect, it } from 'vitest';
import {
  createDefaultPrayerSuiteData,
  mergePrayerSuiteData,
  normalizePrayerSuiteData,
} from './prayer-suite-store';

describe('prayer suite store & cloud merge', () => {
  it('normalizes malformed input safely back to valid defaults', () => {
    const normalized = normalizePrayerSuiteData({
      settings: { method: 'InvalidMethod', latitude: 999, adjustments: { Fajr: 120 } },
      quran: { lastSurah: 500, fontSize: 5, theme: 'unknown' },
    });
    expect(normalized.settings.method).toBe('Kuwait');
    expect(normalized.settings.latitude).toBeCloseTo(29.3375, 3);
    expect(normalized.settings.adjustments.Fajr).toBe(60);
    expect(normalized.quran.lastSurah).toBe(114);
    expect(normalized.quran.fontSize).toBe(18);
    expect(normalized.quran.theme).toBe('madinah');
  });

  it('merges local and cloud bookmarks, favorites, custom adhkar, and daily counts without loss', () => {
    const local = createDefaultPrayerSuiteData();
    local.updatedAt = '2026-11-28T12:00:00.000Z';
    local.quran.bookmarks = [
      { id: 'bm-1', surahNumber: 2, surahName: 'البقرة', ayahNumber: 255, createdAt: '2026-11-28T10:00:00.000Z' },
    ];
    local.audio.favoriteReciterIds = [10, 20];
    local.adhkarCountsByDay = { '2026-11-28': { 'm-kursi': 0 } };

    const cloud = createDefaultPrayerSuiteData();
    cloud.updatedAt = '2026-11-28T11:00:00.000Z';
    cloud.quran.bookmarks = [
      { id: 'bm-2', surahNumber: 18, surahName: 'الكهف', ayahNumber: 10, createdAt: '2026-11-27T10:00:00.000Z' },
    ];
    cloud.audio.favoriteReciterIds = [20, 30];
    cloud.adhkarCountsByDay = { '2026-11-27': { 'e-kursi': 0 } };

    const merged = mergePrayerSuiteData(local, cloud);
    expect(merged.quran.bookmarks.map(b => b.id).sort()).toEqual(['bm-1', 'bm-2']);
    expect(merged.audio.favoriteReciterIds.sort((a, b) => a - b)).toEqual([10, 20, 30]);
    expect(merged.adhkarCountsByDay['2026-11-27']).toEqual({ 'e-kursi': 0 });
    expect(merged.adhkarCountsByDay['2026-11-28']).toEqual({ 'm-kursi': 0 });
  });
});
