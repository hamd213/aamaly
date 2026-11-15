import { describe, expect, it } from 'vitest';
import { addMoney, formatMoney, parseMoney } from './money';

describe('decimal-safe money', () => {
  it('parses Kuwaiti dinars to fils exactly', () => {
    expect(parseMoney('12.345', 'KWD')).toBe(12345n);
  });

  it('rejects excess precision', () => {
    expect(() => parseMoney('1.2345', 'KWD')).toThrow();
  });

  it('adds minor units without floating point drift', () => {
    expect(addMoney([parseMoney('0.1', 'KWD'), parseMoney('0.2', 'KWD')])).toBe(300n);
  });

  it('formats signed values', () => {
    expect(formatMoney(-1234n, 'KWD')).toBe('-1.234 KWD');
  });
});
