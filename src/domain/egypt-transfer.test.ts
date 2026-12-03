import { describe, expect, it } from 'vitest';
import {
  buildEgyptProjectionMonths,
  createCustomEgyptCategory,
  DEFAULT_EGYPT_CATEGORIES,
  egyptItemOccursInMonth,
  egyptCycleMonthForDate,
  normalizeStartMonth,
  resolveEgyptItemForMonth,
  type EgyptTransferItem,
} from './egypt-transfer';

describe('egypt-transfer domain helpers', () => {
  it('evaluates recurring monthly, yearly, and one-time Egypt transfer commitments accurately across months', () => {
    const monthlyItem: EgyptTransferItem = {
      id: 'egy-m1',
      month: '2026-11',
      startMonth: '2026-11',
      endMonth: '2027-02',
      title: 'مصروف الأهل الشهري',
      recipient: 'الأسرة',
      category: 'family',
      amountEgp: 20000,
      date: '2026-11-01',
      recurrence: 'monthly',
      status: 'planned',
    };

    expect(egyptItemOccursInMonth(monthlyItem, '2026-10')).toBe(false);
    expect(egyptItemOccursInMonth(monthlyItem, '2026-11')).toBe(true);
    expect(egyptItemOccursInMonth(monthlyItem, '2027-01')).toBe(true);
    expect(egyptItemOccursInMonth(monthlyItem, '2027-02')).toBe(true);
    expect(egyptItemOccursInMonth(monthlyItem, '2027-03')).toBe(false);

    const yearlyItem: EgyptTransferItem = {
      ...monthlyItem,
      id: 'egy-y1',
      endMonth: undefined,
      recurrence: 'yearly',
    };
    expect(egyptItemOccursInMonth(yearlyItem, '2026-11')).toBe(true);
    expect(egyptItemOccursInMonth(yearlyItem, '2026-12')).toBe(false);
    expect(egyptItemOccursInMonth(yearlyItem, '2027-11')).toBe(true);

    const legacyOnceItem: EgyptTransferItem = {
      id: 'egy-once',
      month: '2026-11',
      title: 'صيانة سريعة',
      recipient: '',
      category: 'maintenance',
      amountEgp: 3500,
      date: '2026-11-10',
      status: 'paid',
    };
    expect(egyptItemOccursInMonth(legacyOnceItem, '2026-11')).toBe(true);
    expect(egyptItemOccursInMonth(legacyOnceItem, '2026-12')).toBe(false);
  });

  it('resolves per-month planned, actual, and variance amounts independently per occurrence', () => {
    const item: EgyptTransferItem = {
      id: 'egy-m2',
      month: '2026-11',
      startMonth: '2026-11',
      title: 'كهرباء ومياه وغاز',
      recipient: '',
      category: 'bills',
      amountEgp: 2500,
      date: '2026-11-05',
      recurrence: 'monthly',
      status: 'planned',
      occurrences: {
        '2026-11': { status: 'paid', actualAmountEgp: 2200, paidDate: '2026-11-10' },
        '2026-12': { status: 'paid', actualAmountEgp: 2900, paidDate: '2026-12-08' },
      },
    };

    const nov = resolveEgyptItemForMonth(item, '2026-11');
    expect(nov?.isPaid).toBe(true);
    expect(nov?.plannedEgp).toBe(2500);
    expect(nov?.actualEgp).toBe(2200);
    expect(nov?.varianceEgp).toBe(300); // saved 300 EGP

    const dec = resolveEgyptItemForMonth(item, '2026-12');
    expect(dec?.isPaid).toBe(true);
    expect(dec?.actualEgp).toBe(2900);
    expect(dec?.varianceEgp).toBe(-400); // overspent 400 EGP

    const jan = resolveEgyptItemForMonth(item, '2027-01');
    expect(jan?.isPaid).toBe(false);
    expect(jan?.plannedEgp).toBe(2500);
    expect(jan?.actualEgp).toBe(0);
    expect(jan?.varianceEgp).toBe(0);
  });

  it('assigns Egypt expenses to the same 28th-to-27th cycle as Household Expenses', () => {
    expect(egyptCycleMonthForDate('2026-12-01')).toBe('2026-11');
    expect(egyptCycleMonthForDate('2026-12-27')).toBe('2026-11');
    expect(egyptCycleMonthForDate('2026-12-28')).toBe('2026-12');

    const legacyDecemberExpense: EgyptTransferItem = {
      id: 'egy-dec-legacy',
      month: '2026-12',
      title: 'مصروف يوم 1 ديسمبر',
      recipient: '',
      category: 'other',
      amountEgp: 1000,
      date: '2026-12-01',
      recurrence: 'once',
      status: 'planned',
    };
    expect(normalizeStartMonth(legacyDecemberExpense)).toBe('2026-11');
    expect(egyptItemOccursInMonth(legacyDecemberExpense, '2026-11')).toBe(true);
    expect(egyptItemOccursInMonth(legacyDecemberExpense, '2026-12')).toBe(false);

    // The explicit budget-month choice wins when the user intentionally assigns another cycle.
    expect(normalizeStartMonth({ ...legacyDecemberExpense, budgetMonth: '2026-12' })).toBe('2026-12');
  });

  it('creates unique custom expense categories and builds 12-month forecast windows', () => {
    const months = buildEgyptProjectionMonths('2026-11', 12);
    expect(months).toHaveLength(12);
    expect(months[0]).toBe('2026-11');
    expect(months[11]).toBe('2027-10');

    const added = createCustomEgyptCategory('مصروف الوالدة', DEFAULT_EGYPT_CATEGORIES);
    expect(added).not.toBeNull();
    expect(added?.isCustom).toBe(true);
    expect(added?.ar).toBe('مصروف الوالدة');

    // Duplicate check (case/whitespace insensitive)
    const duplicate = createCustomEgyptCategory('  مصروف الوالدة ', [...DEFAULT_EGYPT_CATEGORIES, added!]);
    expect(duplicate).toBeNull();
  });
});
