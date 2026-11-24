import { describe, expect, it } from 'vitest';
import { normalizePrayerProgress, updatePrayerChecklist, updateTasbihCount } from './prayer-progress';

describe('consolidated prayer progress', () => {
  it('keeps daily prayer and tasbih history while updating one day', () => {
    const original = normalizePrayerProgress({
      checklists: { '2026-11-22': ['Fajr', 'Isha'] },
      tasbih: { '2026-11-22': 33 },
    });
    const next = updateTasbihCount(updatePrayerChecklist(original, '2026-11-23', ['Dhuhr', 'Asr']), '2026-11-23', 17);
    expect(next.checklists['2026-11-22']).toEqual(['Fajr', 'Isha']);
    expect(next.tasbih['2026-11-22']).toBe(33);
    expect(next.checklists['2026-11-23']).toEqual(['Dhuhr', 'Asr']);
    expect(next.tasbih['2026-11-23']).toBe(17);
  });

  it('filters malformed dates, unknown prayers and invalid counter values', () => {
    const value = normalizePrayerProgress({
      checklists: { invalid: ['Fajr'], '2026-11-23': ['Fajr', 'Unknown', 'Fajr'] },
      tasbih: { invalid: 20, '2026-11-23': -2, '2026-11-22': 12.8 },
    });
    expect(value.checklists).toEqual({ '2026-11-23': ['Fajr'] });
    expect(value.tasbih).toEqual({ '2026-11-22': 12 });
  });
});
