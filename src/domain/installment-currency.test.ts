import { describe, expect, it } from 'vitest';
import {
  convertInstallmentAmountForAccount,
  extractEgyptTransferFromSalaryPlan,
  extractHouseholdBudgetFromSalaryPlan,
  isCompatibleInstallmentAccount,
  normalizeParsedReceipt,
  normalizeReceiptCategory,
} from './installment-currency';
import { isZeroDebtCardRepaymentPlanRow } from './finance-selectors';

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

  it('extracts monthly household and car operating budget automatically from the Salary Plan while excluding rent and car loan installments', () => {
    const result = extractHouseholdBudgetFromSalaryPlan({
      month: '2026-11',
      salaryDay: 25,
      salaryRecords: [
        { id: 'sal-1', title: 'الراتب الشهري', amount: '1500', currency: 'KWD', plannerType: 'income', recurrence: 'monthly', startDate: '2026-01-25', dueDay: 25 },
        { id: 'home-1', title: 'مصروفات البيت', amount: '300', currency: 'KWD', plannerType: 'commitment', plannerCategory: 'أسرة', recurrence: 'monthly', startDate: '2026-01-01', dueDay: 1, occurrences: { '2026-11': { status: 'paid', actualAmount: '340' } } },
        { id: 'car-fuel', title: 'بنزين ومصاريف السيارة', amount: '45', currency: 'KWD', plannerType: 'commitment', recurrence: 'monthly', startDate: '2026-01-01', dueDay: 1 },
        { id: 'car-loan', title: 'قسط سيارة', amount: '180', currency: 'KWD', plannerType: 'commitment', plannerCategory: 'قسط سيارة', recurrence: 'monthly', startDate: '2026-01-01', dueDay: 1 },
        { id: 'rent-1', title: 'إيجار الشقة', amount: '420', currency: 'KWD', plannerType: 'commitment', plannerCategory: 'سكن', recurrence: 'monthly', startDate: '2026-01-01', dueDay: 1 },
      ],
      commitmentRecords: [],
    });

    expect(result.totalBudget).toBe(385);
    expect(result.carBudget).toBe(45);
    expect(result.matchedTitles).toEqual(['مصروفات البيت', 'بنزين ومصاريف السيارة']);
  });

  it('never counts credit-card fees ("مصروفات بطاقة") or household rows as Egypt transfer and only sums active-month Egypt transfers', () => {
    const cardFees12Months = Array.from({ length: 12 }, (_, idx) => ({
      id: `card-fee:warba:2026-${String(idx + 1).padStart(2, '0')}`,
      title: 'مصروفات بطاقة وربة',
      amount: '8.333',
      currency: 'KWD',
      recurrence: 'once',
      date: `2026-${String(idx + 1).padStart(2, '0')}-28`,
      sourceCardFeeType: 'monthly',
    }));

    const withoutTransfer = extractEgyptTransferFromSalaryPlan({
      month: '2026-11',
      salaryDay: 25,
      fxRateEgpPerKwd: 175.63,
      salaryRecords: [
        { id: 'home-1', title: 'مصروفات البيت', amount: '300', currency: 'KWD', plannerType: 'commitment', recurrence: 'monthly', startDate: '2026-01-01', dueDay: 1 },
      ],
      commitmentRecords: [
        ...cardFees12Months,
        { id: 'card-fee:kfh:2026-11', title: 'مصروفات بطاقة بيت التمويل', amount: '25', currency: 'KWD', recurrence: 'once', date: '2026-11-28', sourceCardFeeType: 'annual' },
      ],
    });

    expect(withoutTransfer.totalKwd).toBe(0);
    expect(withoutTransfer.totalEgp).toBe(0);
    expect(withoutTransfer.matchedTitles).toEqual([]);

    const withTransfer = extractEgyptTransferFromSalaryPlan({
      month: '2026-11',
      salaryDay: 25,
      fxRateEgpPerKwd: 175.63,
      salaryRecords: [
        {
          id: 'egy-1',
          title: 'تحويل مصر الشهري',
          amount: '350',
          currency: 'KWD',
          plannerType: 'commitment',
          recurrence: 'monthly',
          startDate: '2026-01-01',
          dueDay: 1,
          occurrences: { '2026-11': { status: 'paid', actualAmount: '400' } },
        },
      ],
      commitmentRecords: cardFees12Months,
    });

    expect(withTransfer.totalKwd).toBe(400);
    expect(withTransfer.expectedTotalKwd).toBe(350);
    expect(withTransfer.usingActual).toBe(true);
    expect(withTransfer.totalEgp).toBe(Math.round(400 * 175.63));
    expect(withTransfer.matchedTitles).toEqual(['تحويل مصر الشهري']);
  });

  it('uses Expected amount by default and automatically switches to Actual when posted (via occurrence or money ledger) for both Egypt Transfer and Household', () => {
    const baseSalaryRows = [
      {
        id: 'egy-row',
        title: 'تحويل مصر',
        amount: '350',
        currency: 'KWD',
        plannerType: 'commitment',
        recurrence: 'monthly',
        startDate: '2026-01-01',
        dueDay: 1,
        // Stale actualAmount while status is still expected must be ignored
        occurrences: { '2026-11': { status: 'expected', actualAmount: '999' } },
      },
      {
        id: 'home-row',
        title: 'مصروفات البيت',
        amount: '300',
        currency: 'KWD',
        plannerType: 'commitment',
        recurrence: 'monthly',
        startDate: '2026-01-01',
        dueDay: 1,
      },
    ];

    // 1. Expected-only state
    const egyptExpected = extractEgyptTransferFromSalaryPlan({
      month: '2026-11',
      salaryDay: 25,
      fxRateEgpPerKwd: 170,
      salaryRecords: baseSalaryRows,
      commitmentRecords: [],
    });
    const homeExpected = extractHouseholdBudgetFromSalaryPlan({
      month: '2026-11',
      salaryDay: 25,
      salaryRecords: baseSalaryRows,
      commitmentRecords: [],
    });

    expect(egyptExpected.totalKwd).toBe(350);
    expect(egyptExpected.expectedTotalKwd).toBe(350);
    expect(egyptExpected.usingActual).toBe(false);

    expect(homeExpected.totalBudget).toBe(300);
    expect(homeExpected.expectedTotalBudget).toBe(300);
    expect(homeExpected.usingActual).toBe(false);

    // 2. Actual entered via occurrence (Egypt) and via money ledger (Household)
    const updatedSalaryRows = [
      {
        ...baseSalaryRows[0],
        occurrences: { '2026-11': { status: 'paid', actualAmount: '410' } },
      },
      baseSalaryRows[1],
    ];
    const moneyLedger = [
      {
        id: 'salary-income-home-row-2026-11',
        sourceSalaryId: 'home-row',
        sourceSalaryMonth: '2026-11',
        amount: '275',
        currency: 'KWD',
        date: '2026-11-26',
      },
    ];

    const egyptActual = extractEgyptTransferFromSalaryPlan({
      month: '2026-11',
      salaryDay: 25,
      fxRateEgpPerKwd: 170,
      salaryRecords: updatedSalaryRows,
      commitmentRecords: [],
      moneyRecords: moneyLedger,
    });
    const homeActual = extractHouseholdBudgetFromSalaryPlan({
      month: '2026-11',
      salaryDay: 25,
      salaryRecords: updatedSalaryRows,
      commitmentRecords: [],
      moneyRecords: moneyLedger,
    });

    expect(egyptActual.totalKwd).toBe(410);
    expect(egyptActual.expectedTotalKwd).toBe(350);
    expect(egyptActual.usingActual).toBe(true);

    expect(homeActual.totalBudget).toBe(275);
    expect(homeActual.expectedTotalBudget).toBe(300);
    expect(homeActual.usingActual).toBe(true);
  });

  it('excludes unpaid credit-card repayment plan rows when the card has zero used balance, while keeping card fees and active-debt plans', () => {
    const zeroBalanceStore = {
      cards: [{ id: 'warba-credit', bank: 'بنك وربة', limit: 2000, repayment: 'full' as const, monthlyCap: 0, active: true }],
      moves: [],
    };
    const activeDebtStore = {
      cards: [{ id: 'warba-credit', bank: 'بنك وربة', limit: 2000, repayment: 'full' as const, monthlyCap: 0, active: true }],
      moves: [{ id: 'm1', cardId: 'warba-credit', kind: 'purchase' as const, amount: 600, date: '2026-11-05' }],
    };

    const planRow = {
      id: 'card-repayment-plan:warba-credit:1:0',
      scheduleId: 'card-repayment-plan:warba-credit:1',
      title: 'أصل قسط فيزا بنك وربة',
      status: 'expected',
      related: 'credit-card-obligation:warba-credit:card-repayment-plan:warba-credit:1',
      category: 'سداد أصل بطاقات ائتمانية',
      plannerCategory: 'أصل سداد بطاقة ائتمانية',
      sourceCardId: 'warba-credit',
    };
    const monthlyFeeRow = {
      id: 'card-fee:warba-credit:2026-11',
      title: 'مصروفات بطاقة بنك وربة',
      status: 'expected',
      related: 'credit-card-obligation:warba-credit:fees',
      sourceCardId: 'warba-credit',
      sourceCardFeeType: 'monthly+annual' as const,
    };

    expect(isZeroDebtCardRepaymentPlanRow(planRow, zeroBalanceStore)).toBe(true);
    expect(isZeroDebtCardRepaymentPlanRow(monthlyFeeRow, zeroBalanceStore)).toBe(false);
    expect(isZeroDebtCardRepaymentPlanRow(planRow, activeDebtStore)).toBe(false);
  });
});
