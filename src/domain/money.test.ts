import { describe, expect, it } from 'vitest';
import { addMoney, convertMinor, formatMoney, parseMoney } from './money';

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

  it('converts using an exact base-currency quote', () => {\n    expect(convertMinor(1000n, 'KWD', 'USD', '0.310000000', 'KWD')).toBe(3226n);\n    expect(convertMinor(3226n, 'USD', 'KWD', '0.310000000', 'KWD')).toBe(1000n);\n  });\n\n  it('rejects cross-currency conversion without both rates', () => {\n    expect(() => convertMinor(100n, 'EGP', 'USD', '0.006', 'KWD')).toThrow();\n  });\n\n  it('formats signed values', () => {
    expect(formatMoney(-1234n, 'KWD')).toBe('-1.234 KWD');
  });
});
