import { describe, expect, it } from 'vitest';
import { buildInstallments, salaryCycleStart, uniqueInstallments } from './commitments';

describe('salary-cycle planning', () => {
  it('assigns a November 1 obligation to the October 28 salary cycle', () => {
    expect(salaryCycleStart('2026-11-01', 28)).toBe('2026-10-28');
  });

  it('assigns an obligation after payday to the current salary cycle', () => {
    expect(salaryCycleStart('2026-11-30', 28)).toBe('2026-11-28');
  });

  it('assigns an obligation due exactly on payday to the previous salary cycle', () => {
    expect(salaryCycleStart('2026-11-28', 28)).toBe('2026-10-28');
  });
});

describe('installment schedules', () => {
  it('keeps a distinct final installment amount', () => {
    const rows = buildInstallments({
      totalMinor: 10000n, regularMinor: 3000n, count: 3,
      firstDueDate: '2026-01-31', frequencyMonths: 1,
      currency: 'KWD', idPrefix: 'apt-1', propertyId: 'apt-1',
    });
    expect(rows.map(row => row.amountMinor)).toEqual([3000n, 3000n, 4000n]);
    expect(rows.map(row => row.dueDate)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
  });

  it('does not count a property installment twice when shown in commitments', () => {
    const propertyRow = {
      id: 'p-1', canonicalId: 'unit-7-installment-1', dueDate: '2026-11-01',
      amountMinor: 1000n, currency: 'KWD' as const, status: 'upcoming' as const,
    };
    const commitmentMirror = { ...propertyRow, id: 'mirror-1' };
    const unique = uniqueInstallments([
      { id: 'property-schedule', ownerType: 'property', ownerId: 'unit-7', installments: [propertyRow] },
      { id: 'general-commitments', ownerType: 'commitment', ownerId: 'commitments', installments: [commitmentMirror] },
    ]);
    expect(unique).toHaveLength(1);
  });

  it('rejects conflicting mirrored installment data', () => {
    const row = {
      id: 'p-1', canonicalId: 'same', dueDate: '2026-11-01',
      amountMinor: 1000n, currency: 'KWD' as const, status: 'upcoming' as const,
    };
    expect(() => uniqueInstallments([
      { id: 'a', ownerType: 'property', ownerId: 'p', installments: [row] },
      { id: 'b', ownerType: 'commitment', ownerId: 'c', installments: [{ ...row, amountMinor: 1500n }] },
    ])).toThrow();
  });
});
