import { describe, expect, it } from 'vitest';
import {
  ARABIC_TAFASIR,
  buildSurahAudioUrl,
  findActiveAyahByTimeMs,
  isSafeHttpsUrl,
  stripHtmlToCleanText,
} from './quran-api';

describe('quran & mp3quran api utilities', () => {
  it('exposes 7 verified authentic Arabic tafasir', () => {
    expect(ARABIC_TAFASIR).toHaveLength(7);
    expect(ARABIC_TAFASIR.map(t => t.id)).toEqual([16, 14, 15, 90, 91, 93, 94]);
  });

  it('builds safe padded surah MP3 URLs and rejects unsafe schemes', () => {
    expect(buildSurahAudioUrl('https://server8.mp3quran.net/afs', 2)).toBe('https://server8.mp3quran.net/afs/002.mp3');
    expect(buildSurahAudioUrl('https://server8.mp3quran.net/afs/', 114)).toBe('https://server8.mp3quran.net/afs/114.mp3');
    expect(buildSurahAudioUrl('javascript:alert(1)', 1)).toBe('');
    expect(isSafeHttpsUrl('http://insecure.example/a.mp3')).toBe(false);
    expect(isSafeHttpsUrl('https://cdn.mp3quran.net/audio/test/001.mp3')).toBe(true);
  });

  it('sanitizes tafsir HTML markup into clean plain text without tags', () => {
    const clean = stripHtmlToCleanText('<p>تفسير <b>الآية</b> الأولى</p><p>معنى&nbsp;ثانٍ &amp; بيان</p>');
    expect(clean).not.toContain('<');
    expect(clean).toContain('تفسير الآية الأولى');
    expect(clean).toContain('معنى ثانٍ & بيان');
  });

  it('finds active ayah accurately by millisecond timestamp using binary search', () => {
    const timings = [
      { ayah: 1, start_time: 0, end_time: 4200 },
      { ayah: 2, start_time: 4200, end_time: 9100 },
      { ayah: 3, start_time: 9100, end_time: 14000 },
    ];
    expect(findActiveAyahByTimeMs(timings, 1500)).toBe(1);
    expect(findActiveAyahByTimeMs(timings, 4200)).toBe(2);
    expect(findActiveAyahByTimeMs(timings, 13999)).toBe(3);
    expect(findActiveAyahByTimeMs(timings, 15000)).toBeNull();
  });
});
