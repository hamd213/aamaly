import { describe, expect, it } from 'vitest';
import { parseWarbaSms } from './warba-sms';

describe('Warba SMS parser', () => {
  it('parses Arabic debit with amount, masked account and available balance', () => {
    const result = parseWarbaSms('خصم حساب xx010 مبلغ 159.000 KD دفع قسط الرصيد المتوفر 199.693 KD');
    expect(result).toMatchObject({
      direction: 'debit', amount: 159, currency: 'KWD',
      availableBalance: 199.693, accountSuffix: '010',
    });
    expect(result?.description).toContain('دفع قسط');
  });

  it('parses merchant debit in the alternate message layout', () => {
    const result = parseWarbaSms('خصم 303.000 KD xx010 Al Mulla InternationalKW الرصيد 358.693');
    expect(result).toMatchObject({
      direction: 'debit', amount: 303, availableBalance: 358.693, accountSuffix: '010',
    });
    expect(result?.description).toContain('Al Mulla InternationalKW');
  });

  it('parses Arabic Wamd deposit', () => {
    const result = parseWarbaSms('إيداع ومض 250.000 د.ك حساب xx010 الرصيد 449.693');
    expect(result).toMatchObject({
      direction: 'credit', amount: 250, currency: 'KWD',
      availableBalance: 449.693, accountSuffix: '010',
    });
    expect(result?.description).toContain('ومض');
  });

  it('generates stable but distinct fingerprints for different messages', () => {
    const message = 'خصم حساب xx010 مبلغ 159.000 KD دفع قسط الرصيد المتوفر 199.693 KD';
    expect(parseWarbaSms(message)?.fingerprint).toBe(parseWarbaSms(message)?.fingerprint);\n    expect(parseWarbaSms(message)?.fingerprint).not.toBe(parseWarbaSms('إيداع ومض 250.000 د.ك حساب xx010 الرصيد 449.693')?.fingerprint);
  });

  it('does not parse unrelated or ambiguous messages', () => {
    expect(parseWarbaSms('تم استلام رسالتك')).toBeNull();
    expect(parseWarbaSms('xx010 100.000 KD')).toBeNull();
  });
});
