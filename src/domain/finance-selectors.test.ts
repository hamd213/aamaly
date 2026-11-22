import { describe, it, expect } from 'vitest';
import {
  computeAccountBalances,
  computeCurrencyTotals,
  computeMonthlyCashFlow,
  computeCreditCardSummary,
  computePropertyFinancials,
  computeSalaryMonthKpis,
  allocateKfhCardPayment,
  reverseCreditCardMove,
  salaryMonthForDueDate,
  computeSmartGoalPlans,
  buildFinancialContextForAI,
  type FinanceRecord,
  type CreditCardStore,
  type CreditCardMoveLite,
} from './finance-selectors';

describe('finance-selectors', () => {
  it('computes accurate bank/cash balances with openingBalance, income, expenses, Arabic numerals, and transfers', () => {
    const moneyRows: FinanceRecord[] = [
      {
        id: 'acc-1',
        title: 'حساب بيتك',
        kind: 'bank',
        openingBalance: '1000',
        amount: '500',
        currency: 'KWD',
        date: '2026-01-01',
      },
      {
        id: 'acc-2',
        title: 'نقدي كويتي',
        kind: 'cash',
        amount: '٢٠٠',
        currency: 'KWD',
        date: '2026-01-01',
      },
      {
        id: 'acc-egp',
        title: 'بنك مصر',
        kind: 'bank',
        openingBalance: '10000',
        amount: '10000',
        currency: 'EGP',
        date: '2026-01-01',
      },
      {
        id: 'inc-1',
        title: 'راتب',
        kind: 'income',
        amount: '1290',
        currency: 'KWD',
        date: '2026-11-01',
        accountId: 'acc-1',
      },
      {
        id: 'exp-1',
        title: 'إيجار',
        kind: 'expense',
        amount: '350.5',
        currency: 'KWD',
        date: '2026-11-02',
        related: 'حساب بيتك',
      },
      {
        id: 'trf-1',
        title: 'سحب نقدي',
        kind: 'transfer',
        amount: '150',
        currency: 'KWD',
        date: '2026-11-03',
        fromAccountId: 'acc-1',
        toAccountId: 'acc-2',
      },
      {
        id: 'demo-row',
        title: 'تجريبي',
        kind: 'income',
        amount: '99999',
        currency: 'KWD',
        date: '2026-11-04',
        accountId: 'acc-1',
        isDemo: true,
      },
      {
        id: 'wrong-cur-exp',
        title: 'مصروف بعملة أخرى',
        kind: 'expense',
        amount: '5000',
        currency: 'EGP',
        date: '2026-11-05',
        accountId: 'acc-1',
      },
    ];

    const balances = computeAccountBalances(moneyRows);
    expect(balances['acc-1']).toBeCloseTo(1789.5, 3);
    expect(balances['acc-2']).toBeCloseTo(350, 3);
    expect(balances['acc-egp']).toBeCloseTo(10000, 2);

    const totals = computeCurrencyTotals(moneyRows);
    expect(totals.KWD).toBeCloseTo(2139.5, 3);
    expect(totals.EGP).toBeCloseTo(10000, 2);
  });

  it('computes monthly cash flow and expense categories by currency', () => {
    const moneyRows: FinanceRecord[] = [
      { id: '1', title: 'راتب', kind: 'income', amount: '1290', currency: 'KWD', date: '2026-11-01' },
      { id: '2', title: 'سوبرماركت', kind: 'expense', amount: '120', currency: 'KWD', date: '2026-11-04', category: 'طعام' },
      { id: '3', title: 'مطعم', kind: 'expense', amount: '30', currency: 'KWD', date: '2026-11-08', category: 'طعام' },
      { id: '4', title: 'بنزين', kind: 'expense', amount: '20', currency: 'KWD', date: '2026-11-10', category: 'مواصلات' },
      { id: '5', title: 'تحويل', kind: 'transfer', amount: '100', currency: 'KWD', date: '2026-11-12' },
      { id: '6', title: 'شهر سابق', kind: 'expense', amount: '500', currency: 'KWD', date: '2026-10-15', category: 'سكن' },
    ];

    const cf = computeMonthlyCashFlow(moneyRows, '2026-11');
    expect(cf.byCurrency.KWD.income).toBeCloseTo(1290, 3);
    expect(cf.byCurrency.KWD.expense).toBeCloseTo(170, 3);
    expect(cf.byCurrency.KWD.net).toBeCloseTo(1120, 3);
    expect(cf.expenseByCategory.KWD['طعام']).toBeCloseTo(150, 3);
    expect(cf.expenseByCategory.KWD['مواصلات']).toBeCloseTo(20, 3);
    expect(cf.expenseByCategory.KWD['سكن']).toBeUndefined();
  });

  it('maps salary cycle months consistently (due day <= 25 shifts to previous month)', () => {
    expect(salaryMonthForDueDate('2026-12-01')).toBe('2026-11');
    expect(salaryMonthForDueDate('2026-12-25')).toBe('2026-11');
    expect(salaryMonthForDueDate('2026-12-26')).toBe('2026-12');
    expect(salaryMonthForDueDate('2027-01-10')).toBe('2026-12');
  });

  it('prevents double counting of received salary and paid commitments in Salary KPIs', () => {
    // Bank balance ALREADY reflects received 1000 KWD salary and paid 200 KWD rent -> openingBalance = 1800 KWD
    const items: FinanceRecord[] = [
      { id: 's1', title: 'راتب أساسي', plannerType: 'income', amount: '1000', actualAmount: '1000', currency: 'KWD', date: '2026-11-28', status: 'received', accountId: 'bank-1' },
      { id: 's2', title: 'مكافأة متوقعة', plannerType: 'income', amount: '200', currency: 'KWD', date: '2026-11-29', status: 'expected' },
      { id: 'c1', title: 'إيجار مدفوع', plannerType: 'commitment', amount: '200', actualAmount: '200', currency: 'KWD', date: '2026-11-01', status: 'paid', accountId: 'bank-1' },
      { id: 'c2', title: 'قسط قادم', plannerType: 'commitment', amount: '350', currency: 'KWD', date: '2026-11-15', status: 'expected' },
    ];

    const kpis = computeSalaryMonthKpis(1800, items, 'KWD');
    // Total expected available = 1800 (current bank) + 200 (unreceived bonus) = 2000 (NOT 1800 + 1200!)
    expect(kpis.totalExpectedAvailable).toBeCloseTo(2000, 3);
    // Expected remaining = 2000 - 350 = 1650 (NOT double deducting paid rent!)
    expect(kpis.expectedRemaining).toBeCloseTo(1650, 3);
    // Actual remaining = 1800 (NOT 1800 + 1000 - 200 = 2600!)
    expect(kpis.actualRemaining).toBeCloseTo(1800, 3);
    expect(kpis.receivedIncome).toBeCloseTo(1000, 3);
    expect(kpis.paidCommitments).toBeCloseTo(200, 3);
  });

  it('allocates KFH credit card payments chronologically and atomically reverses ledger & commitments on delete', () => {
    const commitments: FinanceRecord[] = [
      { id: 'kfh-2', title: 'بيت التمويل - أصل 2/3', amount: '100.000', currency: 'KWD', date: '2026-12-15', status: 'active', related: 'credit-card-obligation:kfh-credit:plan1' },
      { id: 'kfh-1', title: 'بيت التمويل - أصل 1/3', amount: '100.000', currency: 'KWD', date: '2026-11-15', status: 'active', related: 'credit-card-obligation:kfh-credit:plan1' },
      { id: 'other-1', title: 'إيجار', amount: '300.000', currency: 'KWD', date: '2026-11-01', status: 'active', related: '' },
    ];

    const { nextCommitments, allocations } = allocateKfhCardPayment(
      commitments,
      'credit-card-obligation:kfh-credit:',
      140,
      '2026-11-10',
      'bank-1'
    );

    // kfh-1 (earlier date 2026-11-15) must be paid first, then 40 applied to kfh-2 leaving 60.000
    const row1 = nextCommitments.find(r => r.id === 'kfh-1')!;
    const row2 = nextCommitments.find(r => r.id === 'kfh-2')!;
    expect(row1.status).toBe('paid');
    expect(row2.status).toBe('active');
    expect(row2.amount).toBe('60.000');
    expect(allocations).toHaveLength(2);

    const moves: CreditCardMoveLite[] = [
      { id: 'cc-pay-1', cardId: 'kfh-credit', kind: 'payment', amount: 140, date: '2026-11-10', accountId: 'bank-1', kfhAllocations: allocations },
    ];
    const workspace: Record<string, FinanceRecord[]> = {
      money: [
        { id: 'bank-1', title: 'بيتك', kind: 'bank', openingBalance: '500', amount: '500', currency: 'KWD', date: '2026-01-01' },
        { id: 'card-payment-cc-pay-1', sourceCardMoveId: 'cc-pay-1', sourceCardId: 'kfh-credit', title: 'سداد بيت التمويل', kind: 'expense', amount: '140.000', currency: 'KWD', date: '2026-11-10', accountId: 'bank-1' },
      ],
      commitments: nextCommitments,
    };

    // Before reversal: bank balance is 500 - 140 = 360
    expect(computeAccountBalances(workspace.money)['bank-1']).toBeCloseTo(360, 3);

    // Reverse move
    const reversed = reverseCreditCardMove(moves, workspace, 'cc-pay-1');
    expect(reversed.nextMoves).toHaveLength(0);
    expect(reversed.reversedLedger).toBe(true);
    expect(reversed.restoredCommitments).toBe(2);
    // Bank balance restored to 500
    expect(computeAccountBalances(reversed.nextWorkspaceData.money)['bank-1']).toBeCloseTo(500, 3);
    // Commitments restored to original amounts & statuses
    const restored1 = reversed.nextWorkspaceData.commitments.find(r => r.id === 'kfh-1')!;
    const restored2 = reversed.nextWorkspaceData.commitments.find(r => r.id === 'kfh-2')!;
    expect(restored1.status).toBe('active');
    expect(restored1.amount).toBe('100.000');
    expect(restored2.status).toBe('active');
    expect(restored2.amount).toBe('100.000');
  });

  it('reconciles shared property ownership, maintenance deposit, down payment, and partial owner/partner payments consistently', () => {
    const asset: FinanceRecord = {
      id: 'prop-1',
      title: 'شقة الأندلس',
      amount: '1000000',
      currency: 'EGP',
      date: '2025-01-01',
      ownershipSharePercent: '50',
      area: '100',
      pricePerMeter: '10000',
      downPayment: '200000',
      downPaymentStatus: 'paid',
      maintenanceDeposit: '100000',
      maintenanceDepositStatus: 'upcoming',
    };
    const installments: FinanceRecord[] = [
      {
        id: 'inst-1',
        title: 'قسط 1',
        amount: '100000',
        currency: 'EGP',
        date: '2026-01-01',
        status: 'upcoming',
        scheduleType: 'property',
        assetId: 'prop-1',
        payments: [
          { id: 'p1', amount: '50000', payer: 'owner', date: '2026-01-01', accountId: 'acc-egp' },
          { id: 'p2', amount: '20000', payer: 'partner', date: '2026-01-02' },
        ],
      },
      {
        id: 'inst-2',
        title: 'قسط 2',
        amount: '100000',
        currency: 'EGP',
        date: '2026-06-01',
        status: 'upcoming',
        scheduleType: 'property',
        assetId: 'prop-1',
      },
    ];

    const summary = computePropertyFinancials(asset, installments);
    // Total property cost = 1,000,000 + 100,000 maintenance = 1,100,000
    expect(summary.totalCost).toBeCloseTo(1100000, 2);
    // Total paid = 200,000 DP + 70,000 partial installments = 270,000
    expect(summary.totalPaid).toBeCloseTo(270000, 2);
    expect(summary.totalRemaining).toBeCloseTo(830000, 2);
    // Owner 50% share: totalCost = 550,000; owner paid = 100,000 DP + 50,000 owner payment = 150,000
    expect(summary.ownerTotalCost).toBeCloseTo(550000, 2);
    expect(summary.ownerTotalPaid).toBeCloseTo(150000, 2);
    expect(summary.ownerLiability).toBeCloseTo(400000, 2);
  });

  it('computes smart financial goal plans with Comfortable, Balanced, and Cash-Boosted tiers', () => {
    const workspace: Record<string, FinanceRecord[]> = {
      money: [
        { id: 'b1', title: 'بيتك', kind: 'bank', openingBalance: '2000', amount: '2000', currency: 'KWD', date: '2026-01-01' },
      ],
      salary: [
        { id: 's1', title: 'راتب', plannerType: 'income', recurrence: 'monthly', amount: '1200', currency: 'KWD', date: '2026-01-28', startDate: '2026-01-28' },
      ],
      commitments: [
        { id: 'c1', title: 'إيجار', plannerType: 'commitment', recurrence: 'monthly', amount: '400', currency: 'KWD', date: '2026-01-01', startDate: '2026-01-01', status: 'due' },
      ],
      installments: [],
      goals: [
        { id: 'g1', title: 'سيارة جديدة', amount: '3000', goalSavedAmount: '600', currency: 'KWD', date: '2026-11-01', status: 'active', priority: 'essential' },
      ],
    };
    const balances = computeAccountBalances(workspace.money);
    const result = computeSmartGoalPlans(workspace, balances, { cards: [], moves: [] }, '2026-11-22');

    expect(result.surplus.KWD).toBeCloseTo(800, 3);
    // Cash = 2000, buffer = max(25% of 2000 = 500, monthly obligations = 400) = 500 -> deployable = 1500
    expect(result.deployableCash.KWD).toBeCloseTo(1500, 3);
    expect(result.plans).toHaveLength(1);
    const plan = result.plans[0];
    expect(plan.remaining).toBeCloseTo(2400, 3);
    expect(plan.options).toHaveLength(3);
    const [comfortable, balanced, boosted] = plan.options;
    expect(balanced.monthlyContribution).toBeCloseTo(800, 3);
    expect(balanced.months).toBe(3);
    expect(comfortable.monthlyContribution).toBeCloseTo(520, 3);
    expect(boosted.upfrontFromCash).toBeCloseTo(1200, 3); // capped at 50% of remaining 2400
    expect(boosted.months).toBeLessThan(balanced.months!);
  });

  it('computes credit card summary accurately', () => {
    const store: CreditCardStore = {
      cards: [
        { id: 'warba', bank: 'بنك وربة', limit: 1500, repayment: 'capped', monthlyCap: 50, active: true },
        { id: 'kfh', bank: 'بيت التمويل الكويتي', limit: 400, repayment: 'full', monthlyCap: 0, active: true },
        { id: 'closed-card', bank: 'بطاقة مغلقة', limit: 300, repayment: 'full', monthlyCap: 0, active: false },
      ],
      moves: [
        { id: 'm1', cardId: 'warba', kind: 'purchase', amount: 420, date: '2026-11-01' },
        { id: 'm2', cardId: 'warba', kind: 'payment', amount: 50, date: '2026-11-05' },
        { id: 'm3', cardId: 'kfh', kind: 'purchase', amount: 180, date: '2026-11-06' },
        { id: 'm4', cardId: 'closed-card', kind: 'purchase', amount: 90, date: '2026-10-01' },
      ],
    };

    const summary = computeCreditCardSummary(store);
    const warba = summary.cards.find(c => c.id === 'warba')!;
    const kfh = summary.cards.find(c => c.id === 'kfh')!;

    expect(warba.outstanding).toBeCloseTo(370, 3);
    expect(warba.available).toBeCloseTo(1130, 3);
    expect(warba.due).toBeCloseTo(50, 3);

    expect(kfh.outstanding).toBeCloseTo(180, 3);
    expect(kfh.available).toBeCloseTo(220, 3);
    expect(kfh.due).toBeCloseTo(180, 3);

    expect(summary.totalOutstanding).toBeCloseTo(640, 3);
    expect(summary.totalDue).toBeCloseTo(230, 3);
  });

  it('builds a grounded AI financial snapshot including previous-month comparison and 3-month projection', () => {
    const workspaceData: Record<string, FinanceRecord[]> = {
      money: [
        { id: 'a1', title: 'بيتك', kind: 'bank', openingBalance: '2500', amount: '2500', currency: 'KWD', date: '2026-01-01' },
        { id: 'm1', title: 'راتب نوفمبر', kind: 'income', amount: '1290', currency: 'KWD', date: '2026-11-01', accountId: 'a1' },
        { id: 'm2', title: 'مصروف نوفمبر', kind: 'expense', amount: '300', currency: 'KWD', date: '2026-11-10', accountId: 'a1', category: 'طعام' },
        { id: 'm3', title: 'مصروف أكتوبر', kind: 'expense', amount: '200', currency: 'KWD', date: '2026-10-10', accountId: 'a1', category: 'طعام' },
      ],
      commitments: [
        { id: 'c1', title: 'قسط السيارة', amount: '140', currency: 'KWD', date: '2020-01-01', status: 'upcoming' },
      ],
      installments: [
        {
          id: 'i1',
          title: 'قسط شقة',
          amount: '50000',
          currency: 'EGP',
          date: '2026-12-01',
          status: 'upcoming',
          scheduleType: 'property',
          assetId: 'w1',
          area: '100',
          pricePerMeter: '10000',
          maintenanceDeposit: '50000',
          downPayment: '100000',
          downPaymentStatus: 'paid',
        },
      ],
      salary: [
        { id: 's1', title: 'الراتب الأساسي', plannerType: 'income', recurrence: 'monthly', amount: '1290', currency: 'KWD', date: '2026-11-01' },
      ],
      wealth: [
        { id: 'w1', title: 'شقة سكنية', amount: '1000000', currency: 'EGP', date: '2025-01-01', status: 'active' },
      ],
      goals: [
        { id: 'g1', title: 'صندوق طوارئ', amount: '5000', goalSavedAmount: '1200', currency: 'KWD', date: '2027-01-01' },
      ],
    };

    const cardStore: CreditCardStore = {
      cards: [{ id: 'kfh', bank: 'بيت التمويل الكويتي', limit: 400, repayment: 'full', monthlyCap: 0, active: true }],
      moves: [{ id: 'cm1', cardId: 'kfh', kind: 'purchase', amount: 120, date: '2026-11-10' }],
    };

    const snapshot = buildFinancialContextForAI(workspaceData, cardStore, 'ar', '2026-11-22');
    expect(snapshot.length).toBeLessThanOrEqual(5500);
    // Balance: 2500 + 1290 - 300 - 200 = 3290 KWD
    expect(snapshot).toContain('3290.000 KWD');
    // Previous month comparison included (+100.000 KWD, +50.0%)
    expect(snapshot).toContain('2026-10');
    expect(snapshot).toContain('+100.000 KWD');
    // 3-month projection included (2026-11, 2026-12, 2027-01)
    expect(snapshot).toContain('2026-12:');
    expect(snapshot).toContain('2027-01:');
    // Property liability: 1,000,000 + 50,000 - 100,000 = 950,000 EGP
    expect(snapshot).toContain('950000.00 EGP');
    expect(snapshot).toContain('صندوق طوارئ');
  });
});
