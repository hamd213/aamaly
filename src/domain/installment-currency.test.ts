import { describe, expect, it } from 'vitest';
import {
  convertInstallmentAmountForAccount,
  isCompatibleInstallmentAccount,
  normalizeParsedReceipt,
  normalizeReceiptCategory,
} from './installment-currency';

describe('installment-currency helpers', () => {
  it('allows any EGP or KWD account for EGP or KWD schedules', () => {
    expect(isCompatibleInstallmentAccount('KWD', 'EGP')).toBe(true);
    expect(isCompatibleInstallmentAccount('EGP', 'KWD')).toBe(true);
    expect(isCompatibleInstallmentAccount('EGP', 'EGP')).toBe(true);
    expect(isCompatibleInstallmentAccount('KWD', 'KWD')).toBe(true);
    expect(isCompatibleInstallmentAccount('USD', 'EGP')).toBe(false);
    expect(isCompatibleInstallmentAccount('USD', 'USD')).toBe(true);
  });

  it('converts EGP installments into KWD account deductions accurately', () => {
    // 1 EGP = 0.00625 KWD (160 EGP = 1 KWD)
    expect(convertInstallmentAmountForAccount(16000, 'EGP', 'KWD', 0.00625)).toBe(100);
    expect(convertInstallmentAmountForAccount(100, 'KWD', 'EGP', 0.00625)).toBe(16000);
    expect(convertInstallmentAmountForAccount(500, 'KWD', 'KWD', 0.00625)).toBe(500);
  });

  it('normalizes Arabic/English receipt categories and items cleanly', () => {
    expect(normalizeReceiptCategory('بنزين خصوصي')).toBe('car');
    expect(normalizeReceiptCategory('زيت طعام')).toBe('groceries');
    expect(normalizeReceiptCategory('خضار وفواكه')).toBe('produce');

    const result = normalizeParsedReceipt(
      {
        merchant: 'جمعية السالمية',
        date: '2026-11-26',
        currency: 'KWD',
        total: 12.75,
        items: [
          { name: 'زيت ذرة 1.5 لتر', category: 'groceries', quantity: 2, unitPrice: 1.5, totalPrice: 3 },
          { name: 'سكر أبيض 2 كجم', category: 'تموين', quantity: 1, totalPrice: 0.75 },
          { name: 'بنزين سيارة', category: 'وقود', quantity: 1, totalPrice: 9 },
        ],
      },
      'KWD',
    );

    expect(result.merchant).toBe('جمعية السالمية');
    expect(result.currency).toBe('KWD');
    expect(result.items).toHaveLength(3);
    expect(result.items[0].category).toBe('groceries');
    expect(result.items[1].category).toBe('groceries');
    expect(result.items[2].category).toBe('car');
    expect(result.total).toBe(12.75);
  });
});
